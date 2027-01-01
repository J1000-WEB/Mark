// MARK 2027-01-01 소천님: 월간 리뷰(key YYYY-MM)·연간 리뷰(key YYYY) 한 장 — 텔레그램으로 팀원들에게.
// 매출·매장별 = 매출탭 매출_일별_스냅샷(화이트리스트 점포, ERP 실제 금액). 전년 = 달력 기준 같은 달/같은 해.
// 이월 비율·카테고리·TOP 품번 = PIP 보관 판매_일별 오프라인팀(isPromoExcludedStore 제외) 월별 품번 합(판매누계_월별 저장본).
//  상품 구분(판매한 달 기준): 러닝(재런칭 포함) / 당시즌(isCarryover 아님) / 올해 지난 시즌(올해 상품이지만 시즌 지남) / 이월(작년 이전 상품).
//  카테고리 = 보관 상품정보 품목·복종. 잘 팔린/부진 = 전년 같은 기간 대비 "구성비 변화(%p)" 순 — 새 매장 효과(전체가 같이 오름)를 빼려고.
import { readSalesSummaryRowsForReports } from "@/lib/dataBuilder";
import { readMonthStyleAgg } from "@/lib/salesCumulative";
import { readStyleInfo } from "@/lib/weeklyTrend";
import { readProductRefs, buildRefMaps } from "@/lib/productRefs";
import { parseStyleCode, isCarryover, SEASON_LABEL } from "@/lib/productCode";

const up = (v: any) => String(v ?? "").trim().toUpperCase();
const man = (n: number) => `${Math.round(n / 10000).toLocaleString("ko-KR")}만`;
const eok = (n: number) => (Math.abs(n) >= 1e8 ? `${(n / 1e8).toFixed(2)}억` : man(n));
const pct = (v: number | null) => (v == null || !isFinite(v) ? "-" : `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`);
const rate = (a: number, b: number) => (b ? a / b - 1 : null);
const prevMonth = (m: string) => { const y = +m.slice(0, 4), mo = +m.slice(5, 7); return mo === 1 ? `${y - 1}-12` : `${y}-${String(mo - 1).padStart(2, "0")}`; };
const lyMonth = (m: string) => `${+m.slice(0, 4) - 1}${m.slice(4)}`;
const GROUP_ORDER = ["로드샵", "백화점", "쇼핑몰", "아울렛", "위탁(오프)"];
const short = (n: string) => n.replace(/^오프라인_/, "").replace(/\s*플래그십\s*스토어?/, "").replace(/점$/, "").trim() || n;

type Tier = "러닝" | "당시즌" | "올해 지난 시즌" | "이월" | "기타";
const TIERS: Tier[] = ["당시즌", "올해 지난 시즌", "러닝", "이월", "기타"];

export async function buildPeriodReview(kind: "monthly" | "yearly", key: string) {
  const months = kind === "monthly" ? [key] : Array.from({ length: 12 }, (_, i) => `${key}-${String(i + 1).padStart(2, "0")}`);
  const lyMonths = months.map(lyMonth);
  const prevMonths = kind === "monthly" ? [prevMonth(key)] : [];
  const inM = (d: string, ms: string[]) => ms.includes(d.slice(0, 7));
  const rows = await readSalesSummaryRowsForReports();
  if (!rows.some((r) => inM(r.date, months) && r.amount)) throw new Error("매출탭에 그 기간 매출이 없어요");
  const lastDay = rows.filter((r) => inM(r.date, months) && r.amount).reduce((m, r) => (r.date > m ? r.date : m), "");

  // ── 매장별
  type S = { n: string; g: string; code: string; a: number; t: number; ly: number; pm: number; mA: number[]; mL: number[] };
  const st = new Map<string, S>();
  const get = (r: any) => st.get(r.storeName) || st.set(r.storeName, { n: r.storeName, g: r.channelGroup, code: r.channelCode, a: 0, t: 0, ly: 0, pm: 0, mA: Array(12).fill(0), mL: Array(12).fill(0) }).get(r.storeName)!;
  for (const r of rows) {
    const m = r.date.slice(0, 7);
    if (months.includes(m)) { const s = get(r); s.a += r.amount || 0; s.t += r.target || 0; s.mA[months.indexOf(m)] += r.amount || 0; }
    else if (lyMonths.includes(m)) { const s = get(r); s.ly += r.amount || 0; s.mL[lyMonths.indexOf(m)] += r.amount || 0; }
    else if (prevMonths.includes(m)) get(r).pm += r.amount || 0;
  }
  const stores = [...st.values()].filter((s) => s.a || s.ly || s.t);
  const sum = (f: (s: S) => number, xs = stores) => xs.reduce((a, s) => a + f(s), 0);
  const A = sum((s) => s.a), T = sum((s) => s.t), LY = sum((s) => s.ly), PM = sum((s) => s.pm);
  // 동일매장: 월간 = 두 기간 다 매출>0, 연간 = 두 해 12달 모두 매출>0
  const like = stores.filter((s) => (kind === "monthly" ? s.a > 0 && s.ly > 0 : s.mA.every((x) => x > 0) && s.mL.every((x) => x > 0)));
  const kpi = { a: A, t: T, ly: LY, pm: PM, likeA: sum((s) => s.a, like), likeLy: sum((s) => s.ly, like), likeN: like.length, storeN: stores.filter((s) => s.a > 0).length, lyStoreN: stores.filter((s) => s.ly > 0).length };

  const groups = GROUP_ORDER.map((g) => {
    const xs = stores.filter((s) => s.g === g);
    return { g: g.replace(/\(오프\)/, ""), a: sum((s) => s.a, xs), t: sum((s) => s.t, xs), ly: sum((s) => s.ly, xs), n: xs.filter((s) => s.a > 0).length };
  }).filter((x) => x.a || x.ly);
  for (const s of stores) if (!GROUP_ORDER.includes(s.g)) { /* 그 밖 구분은 위탁에 합치지 않고 따로 */ }
  const storeList = stores
    .filter((s) => s.a > 0)
    .sort((p, q) => (GROUP_ORDER.indexOf(p.g) - GROUP_ORDER.indexOf(q.g)) || q.a - p.a)
    .map((s) => ({ n: short(s.n), g: s.g.replace(/\(오프\)/, ""), a: s.a, t: s.t, ly: s.ly, like: like.includes(s) }));

  // 월별 추이(연간) / 일별(월간)
  let trend: any[] = [];
  if (kind === "yearly") trend = months.map((m, i) => ({ m: i + 1, a: sum((s) => s.mA[i]), t: rows.filter((r) => r.date.startsWith(m)).reduce((x, r) => x + (r.target || 0), 0), ly: sum((s) => s.mL[i]) }));
  else {
    const byD = new Map<string, { a: number; t: number }>();
    for (const r of rows) if (r.date.startsWith(key)) { const x = byD.get(r.date) || { a: 0, t: 0 }; x.a += r.amount || 0; x.t += r.target || 0; byD.set(r.date, x); }
    const lyD = new Map<string, number>();
    for (const r of rows) if (r.date.startsWith(lyMonth(key))) lyD.set(r.date.slice(8), (lyD.get(r.date.slice(8)) || 0) + (r.amount || 0));
    trend = [...byD.entries()].sort().map(([d, x]) => ({ d: +d.slice(8), dow: new Date(`${d}T00:00:00Z`).getUTCDay(), a: x.a, t: x.t, ly: lyD.get(d.slice(8)) || 0 }));
  }

  // ── 상품(PIP 보관)
  const [agg, info, refs] = await Promise.all([
    readMonthStyleAgg([...months, ...lyMonths]),
    readStyleInfo().catch(() => ({} as Record<string, string[]>)),
    readProductRefs().catch(() => [] as any[]),
  ]);
  const refMaps = buildRefMaps(refs as any);
  const running = new Set<string>(refMaps.relaunch);
  for (const [s, v] of Object.entries(info)) { const main = up(v[7]); if (main && main !== s) { running.add(s); running.add(main); } }
  const tierOf = (style: string, m: string): { tier: Tier; season: string } => {
    const ref = new Date(`${m}-15T12:00:00+09:00`);
    const p = parseStyleCode(style, ref.getFullYear());
    if (!p) return { tier: "기타", season: "기타" };
    const season = `${String(p.year).slice(2)} ${SEASON_LABEL[p.season]}`;
    if (p.isRunning || running.has(style)) return { tier: "러닝", season: "러닝" };
    if (!isCarryover(p, ref)) return { tier: "당시즌", season };
    if (p.year >= +m.slice(0, 4) || (+m.slice(5, 7) <= 2 && p.year === +m.slice(0, 4) - 1)) return { tier: "올해 지난 시즌", season }; // 1~2월은 작년 FW가 시즌
    return { tier: "이월", season };
  };
  const catOf = (s: string) => {
    const v = info[s];
    const it = (v?.[0] || "").trim(), gb = (v?.[1] || "").trim();
    if (it || gb) return { it: it || "기타", key: `${it || "기타"}${gb ? ` · ${gb}` : ""}` };
    const p = parseStyleCode(s);
    return { it: "기타", key: p?.categoryName || "기타" };
  };
  type Acc = { a: number; q: number };
  const mk = () => ({ a: 0, q: 0 });
  const tierCur: Record<string, Acc> = {}, tierLy: Record<string, Acc> = {};
  const seasonCur: Record<string, Acc> = {};
  const tierByMonth: Record<string, number>[] = months.map(() => ({}));
  const catCur: Record<string, Acc> = {}, catLy: Record<string, Acc> = {}, itCur: Record<string, Acc> = {}, itLy: Record<string, Acc> = {};
  const styleCur: Record<string, Acc> = {}, styleLy: Record<string, Acc> = {};
  let pipA = 0, pipLy = 0, pipDays = 0;
  const add = (o: Record<string, Acc>, k: string, q: number, a: number) => { const x = o[k] || (o[k] = mk()); x.q += q; x.a += a; };
  for (const [mi, m] of months.entries()) {
    pipDays += agg[m]?.days || 0;
    for (const [s, [q, a]] of Object.entries(agg[m]?.s || {})) {
      const { tier, season } = tierOf(s, m);
      const c = catOf(s);
      pipA += a;
      add(tierCur, tier, q, a); add(seasonCur, season, q, a); add(catCur, c.key, q, a); add(itCur, c.it, q, a); add(styleCur, s, q, a);
      tierByMonth[mi][tier] = (tierByMonth[mi][tier] || 0) + a;
    }
  }
  for (const m of lyMonths) for (const [s, [q, a]] of Object.entries(agg[m]?.s || {})) {
    const { tier } = tierOf(s, m);
    const c = catOf(s);
    pipLy += a;
    add(tierLy, tier, q, a); add(catLy, c.key, q, a); add(itLy, c.it, q, a); add(styleLy, s, q, a);
  }
  const mix = TIERS.map((t) => ({ t, a: tierCur[t]?.a || 0, q: tierCur[t]?.q || 0, ly: tierLy[t]?.a || 0 })).filter((x) => x.a || x.ly);
  const seasons = Object.entries(seasonCur).filter(([, v]) => v.a > 0).sort((p, q) => q[1].a - p[1].a).slice(0, 8).map(([s, v]) => ({ s, a: v.a, q: v.q }));
  const mixByMonth = kind === "yearly" ? tierByMonth.map((o, i) => ({ m: i + 1, ...o })) : [];

  const catRows = (cur: Record<string, Acc>, ly: Record<string, Acc>) =>
    [...new Set([...Object.keys(cur), ...Object.keys(ly)])].map((k) => {
      const a = cur[k]?.a || 0, l = ly[k]?.a || 0;
      return { k, a, q: cur[k]?.q || 0, ly: l, sh: pipA ? a / pipA : 0, shLy: pipLy ? l / pipLy : 0 };
    }).map((x) => ({ ...x, pp: (x.sh - x.shLy) * 100 }));
  const cats = catRows(catCur, catLy).filter((x) => x.sh >= 0.005 || x.shLy >= 0.005);
  const good = [...cats].filter((x) => x.pp > 0).sort((p, q) => q.pp - p.pp).slice(0, 5);
  const bad = [...cats].filter((x) => x.pp < 0).sort((p, q) => p.pp - q.pp).slice(0, 5);
  const items = catRows(itCur, itLy).filter((x) => x.a > 0 || x.ly > 0).sort((p, q) => q.a - p.a).slice(0, 7);
  // TOP5 = 러닝(재런칭 신·구품번)은 통합품번으로 묶어서
  const mainKey = (st: string) => (() => { const m = refMaps.mainOf(st); return up(m !== st ? m : info[st]?.[7] || st); })();
  const grp = new Map<string, { a: number; q: number; members: [string, number][] }>();
  for (const [st, v] of Object.entries(styleCur)) {
    const k = mainKey(st);
    const g = grp.get(k) || grp.set(k, { a: 0, q: 0, members: [] }).get(k)!;
    g.a += v.a; g.q += v.q; g.members.push([st, v.a]);
  }
  const top = [...grp.values()].sort((p, q) => q.a - p.a).slice(0, 5).map((g) => {
    const ms = g.members.sort((p, q) => q[1] - p[1]).map((x) => x[0]);
    const s0 = ms.find((x) => /^G/.test(x)) || ms[0];
    return { style: s0, also: ms.filter((x) => x !== s0), name: info[s0]?.[5] || info[ms[0]]?.[5] || "", a: g.a, q: g.q, tier: tierOf(s0, months[months.length - 1]).tier, cat: catOf(s0).key };
  });

  const label = kind === "monthly" ? `${+key.slice(5, 7)}월` : `${key}년`;
  const carry = mix.find((x) => x.t === "이월");
  const lines: string[] = [];
  lines.push(`[MARK] ${kind === "monthly" ? `${key.slice(0, 4)}년 ${+key.slice(5, 7)}월 월간` : `${key}년 연간`} 리뷰 (오프라인)`);
  lines.push(`💰 매출 ${eok(A)}${T ? ` · 목표 ${eok(T)}의 ${Math.round((A / T) * 100)}%` : ""} · 전년 ${pct(rate(A, LY))} · 동일매장 ${pct(rate(kpi.likeA, kpi.likeLy))}${kind === "monthly" ? ` · 전월 ${pct(rate(A, PM))}` : ""}`);
  lines.push(`🏬 매장 ${kpi.storeN}곳(전년 ${kpi.lyStoreN}곳)`);
  lines.push(`형태 ${groups.map((g) => `${g.g} ${eok(g.a)}(${pct(rate(g.a, g.ly))})`).join(", ")}`);
  if (pipA) lines.push(`🏷 상품 구분 ${mix.map((x) => `${x.t} ${Math.round((x.a / pipA) * 100)}%`).join(" · ")}${carry && pipLy ? ` (이월 전년 ${Math.round((carry.ly / pipLy) * 100)}%)` : ""}`);
  if (good.length) lines.push(`📈 잘 팔린 카테고리(구성비↑) ${good.slice(0, 3).map((x) => `${x.k} ${x.pp >= 0 ? "+" : ""}${x.pp.toFixed(1)}%p`).join(", ")}`);
  if (bad.length) lines.push(`📉 부진 카테고리(구성비↓) ${bad.slice(0, 3).map((x) => `${x.k} ${x.pp.toFixed(1)}%p`).join(", ")}`);
  if (top.length) lines.push(`🏆 TOP ${top.slice(0, 3).map((t) => `${t.name || t.style} ${man(t.a)}`).join(", ")}`);
  const summary = lines.slice(0, 3).concat(lines.filter((l) => /^🏷|^📈|^📉/.test(l)));
  const data = { v: 1, kind, key, label, lastDay, kpi, groups, stores: storeList, trend, mix, seasons, mixByMonth, pip: { a: pipA, ly: pipLy, days: pipDays }, items, good, bad, top };
  return { key, summary, lines, data };
}
