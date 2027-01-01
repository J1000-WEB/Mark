// MARK 2026-11-27 소천님: 매출 리뷰를 카카오톡으로 — 매일 8:00 전일 리뷰, 월요일 8:00엔 전주 리뷰도(회의 탭 "지난주" 칸과 같은 내용).
// 데이터: 매출탭 매출_일별_스냅샷(화이트리스트 점포, 새벽 4:00 갱신분), 품번 TOP = PIP 보관 판매_일별(3:00 저장), 기온 = Weather_History 서울,
// 스오크 = 세부일정. ⚠ 8:00엔 무신사(근무일 아침 수동 업로드)가 아직 안 들어와 있을 수 있음 — 메시지에 표시.
// 보낸 기록: MARK_DB "카톡리뷰_로그"(같은 날 같은 종류는 한 번만, force면 다시).
import { readSalesSummaryRowsForReports, normalizeStoreKey } from "@/lib/dataBuilder";
import { readWeatherHistory } from "@/lib/openWeather";
import { readSpecialOfferSheet, parseDate as parseOfferDate } from "@/lib/specialOfferWeek";
import { readOfflineSalesRows } from "@/lib/salesSource";
import { isPromoExcludedStore } from "@/lib/promoReport";
import { buildMeetingAuto, addDays, mondayOf } from "@/lib/meetingReport";
import { chunk } from "@/lib/dailyDigest";
import { getDbSheetId, ensureSheetExistsById, getSheetValuesById, appendValuesById, updateValuesById } from "@/lib/googleSheets";

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const kstStamp = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
const dw = (d: string) => DOW[new Date(`${d}T00:00:00Z`).getUTCDay()];
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const man = (n: number) => `${Math.round(n / 10000).toLocaleString("ko-KR")}만`;
const eok = (n: number) => (Math.abs(n) >= 1e8 ? `${(n / 1e8).toFixed(2)}억` : man(n));
const pct = (v: number | null) => (v == null || !isFinite(v) ? "-" : `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`);
const rate = (a: number, b: number) => (b ? a / b - 1 : null);
const short = (n: string) => n.replace(/^오프라인_/, "").replace(/^(롯데|현대|신세계|스타필드)\s*(백화점|아울렛)?\s*/, "").replace(/점$/, "") || n;
const LOG_TAB = "카톡리뷰_로그";

// 2026-11-28 소천님: 구글 시트 1분 읽기 한도(429) 등으로 데이터가 비어 오면 매출 0인 리뷰가 저장됐음(11/19) →
// 읽은 결과가 비면 20·40·60초 뒤 다시 읽고, 그래도 비면 리뷰를 만들지 않고 오류로 돌려보냄(0원 리뷰 저장 안 함).
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function withRetry<T>(label: string, fn: () => Promise<T>, ok: (v: T) => boolean, waits = [20000, 40000, 60000]): Promise<T> {
  let last: any = null;
  for (let i = 0; i <= waits.length; i++) {
    try {
      const v = await fn();
      if (ok(v)) return v;
      last = new Error(`${label}: 데이터가 비어 있음`);
    } catch (e: any) {
      last = e;
    }
    if (i < waits.length) await sleep(waits[i]);
  }
  throw new Error(`${label} 못 읽음(몇 번 다시 시도함) — ${String(last?.message || last).slice(0, 120)}`);
}

export async function buildDailyReview(day?: string) {
  const d = day || addDays(kstToday(), -1);
  const lw = addDays(d, -7), ly = addDays(d, -364);
  const lines: string[] = [];
  lines.push(`[MARK] 전일 리뷰 ${md(d)}(${dw(d)})`);
  // 2026-12-07 소천님: 화면은 표로 보여주고(글은 읽어주기용으로 숨김) — 표에 쓸 숫자를 따로 모아 같이 저장
  const data: any = { v: 1, kind: "daily", day: d, dow: dw(d) };

  const rows = await withRetry("매출탭 매출", () => readSalesSummaryRowsForReports(), (r) => r.some((x) => x.date === d && x.amount));
  const byStore = (date: string) => {
    const m = new Map<string, { a: number; t: number; g: string }>();
    for (const r of rows) {
      if (r.date !== date) continue;
      const x = m.get(r.storeName) || { a: 0, t: 0, g: r.channelGroup };
      x.a += r.amount;
      x.t += r.target;
      m.set(r.storeName, x);
    }
    return m;
  };
  const cur = byStore(d), pw = byStore(lw), py = byStore(ly);
  const tot = (m: Map<string, { a: number; t: number }>) => [...m.values()].reduce((s, x) => s + x.a, 0);
  const a = tot(cur), aw = tot(pw), ay = tot(py);
  const tgt = [...cur.values()].reduce((s, x) => s + x.t, 0);
  // 동일매장(그날·전년 같은 요일 둘 다 매출>0)
  let lc = 0, ll = 0;
  for (const [n, x] of cur) {
    const y = py.get(n)?.a || 0;
    if (x.a > 0 && y > 0) { lc += x.a; ll += y; }
  }
  data.kpi = { a, aw, ay, tgt, likeCur: lc, likeLy: ll };
  lines.push(`💰 매출 ${eok(a)}${tgt ? ` · 목표 ${Math.round((a / tgt) * 100)}%` : ""}`);
  lines.push(`전주 동요일 ${pct(rate(a, aw))} · 전년 ${pct(rate(a, ay))} · 동일매장 ${pct(rate(lc, ll))}`);

  // 월 누계
  const ms = `${d.slice(0, 8)}01`;
  let ma = 0, mt = 0, mly = 0;
  const msLy = addDays(ms, -364), dLy = ly;
  for (const r of rows) {
    if (r.date >= ms && r.date <= d) { ma += r.amount; mt += r.target; }
    if (r.date >= msLy && r.date <= dLy) mly += r.amount;
  }
  data.month = { m: +d.slice(5, 7), a: ma, t: mt, ly: mly };
  lines.push(`📅 ${+d.slice(5, 7)}월 누계 ${eok(ma)}${mt ? ` · 목표 ${Math.round((ma / mt) * 100)}%` : ""} · 전년 ${pct(rate(ma, mly))}`);

  // 월 착지 예상(매출탭과 같은 방식): 매장마다 지금까지 + 남은 날 × 그 매장 최근 8주 같은 요일 평균(공휴일 제외, 남은 공휴일은 일요일 취급)
  try {
    const { isKoreanHoliday } = await import("@/lib/koreanHolidays");
    const y0 = +d.slice(0, 4), m0 = +d.slice(5, 7);
    const monthEnd = new Date(Date.UTC(y0, m0, 0)).toISOString().slice(0, 10);
    const refStart = addDays(d, -55);
    const per = new Map<string, { sum: number[]; cnt: number[] }>();
    let fullTarget = 0, lyMonth = 0;
    const lyMs = addDays(ms, -364), lyMe = addDays(monthEnd, -364);
    for (const r of rows) {
      if (r.date >= ms && r.date <= monthEnd) fullTarget += r.target || 0;
      if (r.date >= lyMs && r.date <= lyMe) lyMonth += r.amount || 0;
      if (r.date < refStart || r.date > d || !r.amount || isKoreanHoliday(r.date)) continue;
      const w = new Date(`${r.date}T00:00:00Z`).getUTCDay();
      const x = per.get(r.storeName) || { sum: [0, 0, 0, 0, 0, 0, 0], cnt: [0, 0, 0, 0, 0, 0, 0] };
      x.sum[w] += r.amount; x.cnt[w] += 1;
      per.set(r.storeName, x);
    }
    let remain = 0;
    for (let dd = addDays(d, 1); dd <= monthEnd; dd = addDays(dd, 1)) {
      const w = isKoreanHoliday(dd) ? 0 : new Date(`${dd}T00:00:00Z`).getUTCDay();
      for (const x of per.values()) if (x.cnt[w]) remain += x.sum[w] / x.cnt[w];
    }
    const landing = ma + remain;
    if (d < monthEnd) data.landing = { m: m0, a: landing, t: fullTarget, ly: lyMonth };
    if (d < monthEnd) lines.push(`🎯 ${m0}월 착지 예상 ${eok(landing)}${fullTarget ? ` · 월 목표 ${eok(fullTarget)}의 ${Math.round((landing / fullTarget) * 100)}%` : ""}${lyMonth ? ` · 전년 ${m0}월 ${pct(rate(landing, lyMonth))}` : ""}`);
  } catch {}

  // 형태별 전주비
  const grp = new Map<string, [number, number]>();
  for (const [n, x] of cur) { const g = grp.get(x.g) || [0, 0]; g[0] += x.a; grp.set(x.g, g); }
  for (const [n, x] of pw) { const g = grp.get(x.g) || [0, 0]; g[1] += x.a; grp.set(x.g, g); }
  const gl = [...grp.entries()].filter(([g, v]) => g && v[0] > 0).sort((p, q) => q[1][0] - p[1][0])
    .map(([g, v]) => `${g.replace(/\(오프\)/, "")} ${man(v[0])}(${pct(rate(v[0], v[1]))})`);
  data.groups = [...grp.entries()].filter(([g, v]) => g && (v[0] > 0 || v[1] > 0)).sort((p, q) => q[1][0] - p[1][0]).map(([g, v]) => ({ g: g.replace(/\(오프\)/, ""), a: v[0], w: v[1] }));
  if (gl.length) lines.push(`형태(전주비) ${gl.join(", ")}`);

  // 매장 신장/부진 — 전주 동요일 대비, 인샵 제외, 차액 큰 순
  const st = [...cur.entries()]
    .filter(([n, x]) => !/^오프라인_/.test(n) && (x.a > 0 || (pw.get(n)?.a || 0) > 0))
    .map(([n, x]) => ({ n, a: x.a, w: pw.get(n)?.a || 0, diff: x.a - (pw.get(n)?.a || 0) }))
    .filter((s) => s.w > 0);
  const good = [...st].sort((p, q) => q.diff - p.diff).filter((s) => s.diff > 0).slice(0, 3);
  const bad = [...st].sort((p, q) => p.diff - q.diff).filter((s) => s.diff < 0).slice(0, 3);
  data.good = good.map((x) => ({ n: short(x.n), a: x.a, w: x.w }));
  data.bad = bad.map((x) => ({ n: short(x.n), a: x.a, w: x.w }));
  if (good.length) lines.push(`📈 ${good.map((s) => `${short(s.n)} ${man(s.a)}(${pct(rate(s.a, s.w))})`).join(", ")}`);
  if (bad.length) lines.push(`📉 ${bad.map((s) => `${short(s.n)} ${man(s.a)}(${pct(rate(s.a, s.w))})`).join(", ")}`);

  // 기온
  try {
    const wx = (await readWeatherHistory()) as any[];
    const one = (date: string) => wx.find((w) => w.date === date && w.source === "actual" && (!w.region || w.region === "서울"));
    const w0 = one(d), w1 = one(ly);
    if (w0) {
      const avg = (w: any) => (Number(w.maxTemp) + Number(w.minTemp)) / 2;
      const rain = Number(w0.rainMm) > 0.5 || /비|rain|눈|snow/i.test(String(w0.weather || ""));
      data.weather = { min: Number(w0.minTemp), max: Number(w0.maxTemp), rain, diff: w1 ? avg(w0) - avg(w1) : null };
      lines.push(`🌡 서울 ${Math.round(w0.minTemp)}~${Math.round(w0.maxTemp)}°C${rain ? " 비/눈" : ""}${w1 ? ` (전년 평균 대비 ${avg(w0) - avg(w1) >= 0 ? "+" : ""}${(avg(w0) - avg(w1)).toFixed(1)}°C)` : ""}`);
    }
  } catch {}

  // 품번 TOP5(수량, 오프라인)
  try {
    const { rows: sr } = await withRetry("PIP 보관 판매", () => readOfflineSalesRows([d]), (v) => v.rows.length > 0, [20000, 40000]).catch(() => ({ rows: [] as any[] }));
    const by = new Map<string, [number, number]>();
    for (const r of sr) {
      if (!r.styleCode || isPromoExcludedStore(r.storeName)) continue;
      const x = by.get(r.styleCode) || [0, 0];
      x[0] += r.qty; x[1] += r.amount;
      by.set(r.styleCode, x);
    }
    const top = [...by.entries()].sort((p, q) => q[1][0] - p[1][0]).slice(0, 5);
    // 읽어주기 때 품번은 어색해서 상품명(보관 상품정보 스타일명)을 앞에, 품번은 괄호로(읽을 땐 괄호 품번을 뺌)
    const info = await (await import("@/lib/weeklyTrend")).readStyleInfo().catch(() => ({} as Record<string, string[]>));
    const nm = (st: string) => String(info[st]?.[5] || "").trim();
    data.top = top.map(([s, v]) => ({ style: s, name: nm(s), qty: v[0], amt: v[1] }));
    if (top.length) lines.push(`👕 TOP5 ${top.map(([s, v]) => `${nm(s) ? `${nm(s)}(${s})` : s} ${v[0]}장`).join(", ")}`);
  } catch {}

  // 진행 중 스오크
  try {
    const sheet = await readSpecialOfferSheet();
    if (sheet && sheet.headerRowIdx >= 0) {
      const { rows: or, headerRowIdx, storeCol, startCol, endCol } = sheet as any;
      const head = (or[headerRowIdx] || []).map((v: any) => String(v ?? "").replace(/\s/g, ""));
      const tCol = head.findIndex((h: string) => /목표/.test(h));
      const names = [...new Set(rows.map((r) => r.storeName))];
      const match = (n: string) => {
        const k = normalizeStoreKey(n);
        return names.find((s) => normalizeStoreKey(s) === k) || names.find((s) => { const sk = normalizeStoreKey(s); return sk.includes(k) || k.includes(sk); }) || null;
      };
      const out: string[] = [];
      for (let i = headerRowIdx + 1; i < or.length; i++) {
        const r = or[i] || [];
        const store = String(r[storeCol] ?? "").trim();
        const end = parseOfferDate(r[endCol]) || "";
        const start = parseOfferDate(r[startCol]) || end;
        if (!store || !start || !(start <= d && (end || start) >= d)) continue;
        const m = match(store);
        const act = m ? rows.filter((x) => x.storeName === m && x.date >= start && x.date <= d).reduce((s, x) => s + x.amount, 0) : 0;
        const tv = tCol >= 0 ? Number(String(r[tCol] ?? "").replace(/[^\d.-]/g, "")) : NaN;
        const tw = isFinite(tv) && tv > 0 ? (tv < 100000 ? tv * 1e6 : tv) : 0;
        (data.offers ||= []).push({ store: short(store), start, end, act, target: tw });
        out.push(`${short(store)} ${man(act)}${tw ? ` (목표 ${man(tw)}의 ${Math.round((act / tw) * 100)}%)` : ""}`);
      }
      if (out.length) lines.push(`🏷 스오크 진행 ${out.join(", ")}`);
    }
  } catch {}

  const mus = [...cur.entries()].filter(([n, x]) => /무신사/.test(n) && x.a > 0).length;
  data.musinsaMissing = !mus;
  if (!mus) lines.push("※ 무신사 매출은 아직 미반영(아침 업로드 후 매출탭에서)");
  const summary = [
    `[MARK] 전일 리뷰 ${md(d)}(${dw(d)})`,
    `매출 ${eok(a)}${tgt ? `(목표 ${Math.round((a / tgt) * 100)}%)` : ""} · 전주 ${pct(rate(a, aw))} · 전년 ${pct(rate(a, ay))} · 동일매장 ${pct(rate(lc, ll))}`,
    `${+d.slice(5, 7)}월 누계 ${eok(ma)}${mt ? `(목표 ${Math.round((ma / mt) * 100)}%)` : ""} · 전년 ${pct(rate(ma, mly))}`,
    ...(good[0] ? [`📈 ${short(good[0].n)} ${pct(rate(good[0].a, good[0].w))} · 📉 ${bad[0] ? `${short(bad[0].n)} ${pct(rate(bad[0].a, bad[0].w))}` : "-"}`] : []),
  ];
  return { day: d, lines, summary, data, sales: { a, aw, ay, tgt, like: rate(lc, ll) } };
}

/** 회의 탭 "지난주" 칸 자동 초안을 카톡용 줄로 */
export async function buildWeeklyReview(weekMonday?: string) {
  const wk = weekMonday || addDays(mondayOf(kstToday()), -7);
  const auto = await withRetry("주간 매출", () => buildMeetingAuto(wk), (a: any) => (a?.facts?.sales?.cur || 0) > 0);
  const lines: string[] = [`[MARK] 주간 리뷰 ${md(wk)}~${md(addDays(wk, 6))}`];
  const src = String(auto.lastWeek || "").split("\n");
  for (let raw of src) {
    const l = raw.replace(/\*\*/g, "").replace(/\s+$/, "");
    if (!l.trim()) continue;
    if (/^1\. \[운영\]/.test(l)) continue;
    if (/^-\s*(이슈:)?\s*$/.test(l.trim()) || /^-\s*이슈:\s*$/.test(l.trim())) continue;
    if (/기타 업무/.test(l)) continue;
    if (/카테고리별 판매분석/.test(l)) continue;
    lines.push(l.replace(/^\s+·/, "·"));
  }
  // 이번주 스오크 일정
  const tw = String(auto.thisWeek || "").split("\n").map((l) => l.replace(/\*\*/g, "").trim()).filter((l) => /^- (금주|차주)/.test(l));
  if (tw.length) { lines.push("[이번주 스오크]"); lines.push(...tw); }
  const f: any = auto.facts?.sales || {};
  const offers: any[] = auto.facts?.offers || [];
  const promoLine = lines.find((l) => /^- 실적: 판매/.test(l));
  const summary = [
    lines[0],
    `매출 ${eok(f.cur || 0)}${f.target ? `(목표 ${Math.round(((f.cur || 0) / f.target) * 100)}%)` : ""} · 전주 ${pct(rate(f.cur, f.lw))} · 전년 ${pct(rate(f.cur, f.ly))} · 동일매장 ${pct(f.likeYoy ?? null)}`,
    ...(promoLine ? [`프로모션 ${promoLine.replace(/^- 실적: 판매\s*/, "").split(" / ")[0]}`] : []),
    ...(offers.length ? [`스오크 ${offers.length}개소 매출 ${eok(offers.reduce((x, o) => x + (o.actual || 0), 0))} (${offers.map((o) => `${short(String(o.store)).replace(/\s*(아울렛|백화점|점)$/,"")} ${man(o.actual || 0)}`).join(", ")})`] : []),
  ];
  const fx: any = auto.facts || {};
  const data = {
    v: 1, kind: "weekly", week: wk, end: addDays(wk, 6),
    kpi: { cur: f.cur || 0, lw: f.lw || 0, ly: f.ly || 0, target: f.target || 0, like: f.likeYoy ?? null, days: fx.nDays || 7 },
    temp: fx.tempAvg ?? null, tempLy: fx.tempLy ?? null, rainDays: fx.rainDays || [],
    good: fx.good || [], bad: fx.bad || [], promo: fx.promo || null,
    offers: (fx.offers || []).map((o: any) => ({ store: short(String(o.store)), start: o.start, end: o.end, act: o.actual || 0, target: o.target || 0, ongoing: o.end > addDays(wk, 6) })),
    upcoming: fx.upcoming || null,
  };
  return { week: wk, lines, summary, data };
}

const STORE_TAB = "카톡리뷰_기록";
const STORE_HEADER = ["종류", "기준", "저장시각", "요약", "본문", "표데이터"];
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || process.env.MARK_BASE_URL || "https://mark-khaki.vercel.app").replace(/\/$/, "");

export type ReviewKind = "daily" | "weekly" | "midday" | "monthly" | "yearly";
export type SavedReview = { kind: ReviewKind; key: string; savedAt: string; summary: string; text: string; data?: any };

async function readStoreRows() {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, STORE_TAB, STORE_HEADER);
  return ((await getSheetValuesById(id, STORE_TAB, "A:F").catch(() => [] as any[][])) || []) as any[][];
}
export async function listSavedReviews(): Promise<Omit<SavedReview, "text">[]> {
  const v = await readStoreRows();
  return v.slice(1).filter((r) => r?.[0] && r?.[1]).map((r) => ({ kind: r[0], key: String(r[1]), savedAt: String(r[2] || ""), summary: String(r[3] || "") }))
    .sort((a, b) => (a.key < b.key ? 1 : -1));
}
export async function readSavedReview(kind: string, key: string): Promise<SavedReview | null> {
  const v = await readStoreRows();
  const r = v.find((x, i) => i > 0 && x?.[0] === kind && String(x?.[1]) === key);
  let data: any = null;
  try { data = r?.[5] ? JSON.parse(String(r[5])) : null; } catch {}
  return r ? { kind: r[0], key, savedAt: String(r[2] || ""), summary: String(r[3] || ""), text: String(r[4] || ""), data } : null;
}
export async function saveReview(kind: ReviewKind, key: string, summary: string, text: string, data: any = null) {
  const id = getDbSheetId();
  const v = await readStoreRows();
  const idx = v.findIndex((x, i) => i > 0 && x?.[0] === kind && String(x?.[1]) === key);
  const dj = data ? JSON.stringify(data) : "";
  const row = [kind, key, kstStamp(), summary, text.slice(0, 45000), dj.length < 45000 ? dj : ""];
  if (idx > 0) await updateValuesById(id, `'${STORE_TAB}'!A${idx + 1}:F${idx + 1}`, [row]);
  else await appendValuesById(id, `'${STORE_TAB}'!A:F`, [row]);
  return { kind, key, savedAt: row[2], summary, text, data };
}
/** 저장된 게 없으면 만들어서 저장(과거 날짜·주도 열어보면 생김) */
export async function getOrBuildReview(kind: ReviewKind, key: string, rebuild = false): Promise<SavedReview> {
  if (!rebuild) {
    const saved = await readSavedReview(kind, key);
    if (saved) return saved;
  }
  // 2027-01-01: 월간(YYYY-MM)·연간(YYYY) 리뷰
  if (kind === "monthly" || kind === "yearly") {
    const r = await (await import("@/lib/periodReview")).buildPeriodReview(kind, key);
    return saveReview(kind, r.key, r.summary.join("\n"), r.lines.join("\n"), r.data);
  }
  if (kind === "midday") {
    const r = await buildMidday(key);
    return saveReview("midday", r.day, r.summary.join("\n"), r.lines.join("\n"), r.data);
  }
  if (kind === "daily") {
    const r = await buildDailyReview(key);
    return saveReview("daily", r.day, r.summary.join("\n"), r.lines.join("\n"), r.data);
  }
  const r = await buildWeeklyReview(key);
  return saveReview("weekly", r.week, r.summary.join("\n"), r.lines.join("\n"), r.data);
}

/** 중간 리뷰 — 지난주 같은 요일 중간 리뷰 저장본이 있으면 같은 시각 기점 전주비로 씀 */
async function buildMidday(day?: string) {
  const { buildMiddayReview } = await import("@/lib/middayReview");
  const d = day || kstToday();
  const prev = await readSavedReview("midday", addDays(d, -7)).catch(() => null);
  return buildMiddayReview(d, { prevMidday: prev?.data || null });
}

export async function alreadySent(kind: string, key: string) {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, LOG_TAB, ["보낸시각", "종류", "기준", "결과"]);
  const v = await getSheetValuesById(id, LOG_TAB, "A:D").catch(() => [] as any[][]);
  return (v || []).some((r) => r?.[1] === kind && r?.[2] === key && r?.[3] === "ok");
}
export async function logSent(kind: string, key: string, ok: boolean, note = "") {
  await appendValuesById(getDbSheetId(), `'${LOG_TAB}'!A:E`, [[kstStamp(), kind, key, ok ? "ok" : "fail", note.slice(0, 300)]]).catch(() => {});
}

/** 2026-12-16 소천님: 한선아님 결혼(12/19 토 12:00)까지 8시·15시 카톡 요약 밑에 남은 시간, 12/19 아침엔 축하 한 줄. 결혼 시각 지나면 자동으로 안 붙음. */
const SUNA_WEDDING = Date.parse("2026-12-19T12:00:00+09:00");
function weddingFooter(kind: string): string[] {
  if (kind !== "daily" && kind !== "midday") return [];
  const left = SUNA_WEDDING - Date.now();
  if (left <= 0) return [];
  const s = Math.floor(left / 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  const out = [`선아 결혼 - ${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)} 🎆`];
  if (kstToday() === "2026-12-19") out.push("💍 선아님 결혼 진심으로 축하해요! 오래오래 행복하세요 🎉");
  return out;
}
/** 2026-12-18 소천님: 결혼 당일(12/19) 8:01에 한선아님께만 덕담 한 통(크론 UTC 23:01, 8:11 재시도 — 한 번만). */
export const WEDDING_MSG = [
  "선아님, 결혼을 진심으로 축하드립니다 💐",
  "늘 밝은 모습으로 팀에 큰 힘이 되어 주셔서 감사했습니다.",
  "오늘 세상에서 가장 아름다운 신부로 행복한 하루 보내시고,",
  "두 분이 서로를 아끼며 웃음 가득한 가정 이루시길 바랍니다.",
  "다시 한번 결혼 축하드립니다! 🎉",
  "— 소장군 드림",
].join("\n");
export async function sendWeddingWish(opts: { dryRun?: boolean; force?: boolean } = {}) {
  const day = "2026-12-19";
  if (opts.dryRun) return { ok: true, dryRun: true, length: WEDDING_MSG.length, text: WEDDING_MSG };
  if (!opts.force && kstToday() !== day) return { ok: true, skipped: `보내는 날 아님(${day})` };
  if (!opts.force && (await alreadySent("wedding", day))) return { ok: true, skipped: "이미 보냄" };
  const r = await (await import("@/lib/kakaoRecipients")).sendToRecipients("wedding", WEDDING_MSG, SITE, { only: "한선아", button: false });
  const ok = r.length > 0 && r.every((x) => x.ok);
  await logSent("wedding", day, ok, r.map((x) => `${x.name} ${x.ok ? "ok" : x.error}`).join(" | ") || "받는 분(한선아) 없음");
  return { ok, sent: r };
}

/** 요약(200자 안) + 결혼 카운트다운 줄 */
function withFooter(kind: string, summary: string[]): string {
  const foot = weddingFooter(kind);
  const room = 200 - (foot.length ? foot.join("\n").length + 1 : 0);
  let text = summary.join("\n");
  if (text.length > room) text = chunk(summary, room)[0];
  return foot.length ? `${text}\n${foot.join("\n")}` : text;
}

/** 요약 한 통(200자) + "자세히 보기" → /review 화면 */
// 받는 분 발송 결과 → 로그 메모용 한 줄
const othersNote = (o: any) => { const bad = (o || []).filter((x: any) => !x.ok); return bad.length ? ` / 받는분 실패: ${bad.map((x: any) => `${x.name} ${String(x.error || "").slice(0, 60)}`).join(", ")}` : ""; };
/** 2026-12-15: 재시도 크론(이미 보냄으로 건너뛸 때) — 받는 분 중 오늘 이 리뷰를 못 받은 분에게 저장본 요약을 다시 보냄 */
async function resendMissingOthers(kind: string, key: string) {
  const sv = await readSavedReview(kind as any, key).catch(() => null);
  if (!sv?.summary) return [];
  const text = withFooter(kind, sv.summary.split("\n"));
  const link = `${SITE}/review?kind=${kind}&key=${key}`;
  const r = await (await import("@/lib/kakaoRecipients")).sendToRecipients(kind, text, link, { onlyMissing: true }).catch((e: any) => [{ name: "?", ok: false, error: String(e?.message || e) }]);
  if (r.length) await logSent(`${kind}-받는분`, key, r.every((x: any) => x.ok), r.map((x: any) => `${x.name} ${x.ok ? "ok" : x.error}`).join(" | "));
  await sendTelegramReview(kind, key, text, link).catch(() => null); // 텔레그램도 못 갔으면 이때
  return r;
}

/** 2026-12-21 소천님: 텔레그램(팀 채널 등) — 리뷰 화면 PNG + 요약 글. 같은 리뷰는 한 번만(카톡 실패로 재시도돼도 안 겹치게). */
async function sendTelegramReview(kind: string, key: string, text: string, link: string, force = false) {
  const { telegramReady, sendTgAll } = await import("@/lib/telegram");
  if (!telegramReady()) return null;
  const tk = `${kind}-telegram`;
  if (!force && (await alreadySent(tk, key).catch(() => false))) return { skipped: "이미 보냄" };
  const png = await (await import("@/lib/reviewPngFetch")).fetchReviewPng(kind, key);
  const r = await sendTgAll(kind, text, link, png);
  if (r.length) await logSent(tk, key, r.every((x) => x.ok), `${png ? "이미지" : "글만(이미지 실패)"} ${r.map((x) => `${x.name} ${x.ok ? "ok" : x.error}`).join(" | ")}`);
  // 2026-12-24 소천님: 15시·전일 리뷰엔 배민 한 장 더(배민 매출 없으면 안 보냄)
  let baemin: any = null;
  if ((kind === "midday" || kind === "daily") && r.some((x) => x.ok)) {
    const bpng = await (await import("@/lib/reviewPngFetch")).fetchReviewPng(kind, key, true);
    if (bpng) {
      const md = `${+key.slice(5, 7)}/${+key.slice(8, 10)}`;
      const cap = kind === "midday" ? `🛵 배민 · ${md} 15시 기준` : `🛵 배민 · ${md} 전일`;
      const link2 = `${SITE}${kind === "midday" ? "/realtime" : "/store-sales"}`;
      baemin = await sendTgAll(kind, cap, link2, bpng);
      await logSent(`${kind}-telegram-baemin`, key, baemin.every((x: any) => x.ok), baemin.map((x: any) => `${x.name} ${x.ok ? "ok" : x.error}`).join(" | "));
    } else baemin = { skipped: "배민 이미지 없음(매출 없음/실패)" };
  }
  return { png: !!png, out: r, baemin };
}

async function sendSummary(kind: string, key: string, summary: string[], opt: { force?: boolean; note?: string } = {}) {
  const { sendKakaoMemo } = await import("@/lib/kakao");
  const link = `${SITE}/review?kind=${kind}&key=${key}`;
  // 2026-12-29 소천님: 다시 보낼 때 맨 위에 사유 한 줄(예: "새벽 자동업로드 미진행으로 인한 재발송")
  const text = (opt.note ? `🔁 ${opt.note}\n` : "") + withFooter(kind, summary);
  const r = await sendKakaoMemo(text, link, { button: "자세히 보기" });
  // 2026-12-07: 연결한 다른 사람(팀장님 등)에게도 — 각자 받을 알림 종류(카카오_수신자 D열)에 이 종류가 있으면
  const others = await (await import("@/lib/kakaoRecipients")).sendToRecipients(kind, text, link).catch((e: any) => [{ name: "?", ok: false, error: String(e?.message || e) }]);
  const telegram = await sendTelegramReview(kind, key, text, link, !!opt.force).catch((e: any) => ({ error: String(e?.message || e) }));
  return { ...r, text, link, others, telegram };
}

/** kind: auto(매일 전일 + 월요일이면 전주도) | daily | weekly. dryRun이면 안 보내고 안 저장, 글만. */
export async function runSalesReview(opts: { kind?: "auto" | "daily" | "weekly" | "midday"; day?: string; week?: string; dryRun?: boolean; force?: boolean; resend?: boolean; note?: string } = {}) {
  const kind = opts.kind || "auto";
  const out: any = { ok: true };
  if (!opts.dryRun) await (await import("@/lib/kakao")).kakaoAccess().catch(() => "");
  const today = kstToday();
  const doDaily = kind === "auto" || kind === "daily";
  const doWeekly = kind === "weekly" || (kind === "auto" && dw(today) === "월");
  const jobs: { k: "daily" | "weekly" | "midday"; build: () => Promise<{ key: string; lines: string[]; summary: string[]; data: any }> }[] = [];
  if (doDaily) jobs.push({ k: "daily", build: async () => { const r = await buildDailyReview(opts.day); return { key: r.day, lines: r.lines, summary: r.summary, data: r.data }; } });
  if (kind === "midday") jobs.push({ k: "midday", build: async () => { const r = await buildMidday(opts.day); return { key: r.day, lines: r.lines, summary: r.summary, data: r.data }; } });
  if (doWeekly) jobs.push({ k: "weekly", build: async () => { const r = await buildWeeklyReview(opts.week); return { key: r.week, lines: r.lines, summary: r.summary, data: r.data }; } });
  // 2026-12-08: 발송만 실패했을 때 저장된 요약을 그대로 다시 보냄(다시 만들면 지금 시각 기준 숫자로 바뀌니까)
  if (opts.resend) {
    for (const j of jobs) {
      const key = j.k === "weekly" ? opts.week || "" : opts.day || today;
      const sv = key ? await readSavedReview(j.k, key) : null;
      if (!sv?.summary) { out[j.k] = { error: "저장본 없음", key }; out.ok = false; continue; }
      const s = await sendSummary(j.k, key, sv.summary.split("\n"));
      await logSent(j.k, key, s.ok, s.ok ? `저장본 재발송${s.retried ? ` ${s.retried.join(" | ")}` : ""}` : `저장본 재발송 실패 ${s.error || ""}`);
      out[j.k] = { key, resent: true, sent: s };
      out.ok = out.ok && s.ok;
    }
    return out;
  }
  for (const j of jobs) {
    // 중간 리뷰는 보낸 뒤 다시 만들면(15:25 재시도 크론) 보낸 숫자와 저장본이 달라지므로 이미 보냈으면 아예 안 만듦
    if (j.k === "midday" && !opts.force && !opts.dryRun && (await alreadySent("midday", opts.day || today))) { out.midday = { skipped: "이미 보냄", others: await resendMissingOthers("midday", opts.day || today) }; continue; }
    const r = await j.build();
    const o: any = (out[j.k] = { key: r.key, summary: r.summary.join("\n"), text: r.lines.join("\n") });
    if (opts.dryRun) continue;
    await saveReview(j.k, r.key, o.summary, o.text, r.data).catch((e) => (o.saveError = String(e?.message || e)));
    // 리뷰 화면 "읽어주기"가 바로 나오게 소리도 미리 만들어 둠(Google 음성이 꺼져 있으면 그냥 넘어감)
    o.tts = await (await import("@/lib/reviewTts")).synthReview(o.text).then((t) => (t.ok ? (t.cached ? "저장본 있음" : "만듦") : `안 됨: ${String(t.error || "").slice(0, 60)}`)).catch(() => "안 됨");
    if (!opts.force && (await alreadySent(j.k, r.key))) { o.skipped = "이미 보냄"; o.others = await resendMissingOthers(j.k, r.key); continue; }
    const s = await sendSummary(j.k, r.key, r.summary, { force: opts.force, note: opts.note });
    o.sent = s;
    await logSent(j.k, r.key, s.ok, (s.ok ? (s.retried ? `재시도 후 성공 ${s.retried.join(" | ")}` : "") : `${s.error || ""} ${(s.tries || []).join(" | ")}`) + othersNote(s.others));
    out.ok = out.ok && s.ok;
  }
  return out;
}
