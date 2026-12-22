// MARK 2026-12-07 소천님: 리뷰 탭 "중간" — 15시 실시간 매출 갱신 뒤 15시 기점으로 오늘 마감 예측을 만들어 공유(카톡 요약 + 리뷰 화면 표).
// 지금까지 = Daily_Sales_History 오늘 줄(실시간 탭과 같은 값, PC sales-refresh가 10분마다 갱신).
// 예측 = 지금까지 + (아직 안 나온 비율) × 같은 요일 최근 8주 평균 × 최근 7일 흐름(실시간 탭 예상 마감과 같은 방식 — 매출탭 일별 × 보정계수)
//   + 인샵(위탁·용인) 같은 요일 8주 중앙값(2026-12-08).
// 전주비 = 지난주 같은 요일 "중간 리뷰" 저장본(같은 시각 기점, 오늘부터 쌓임) → 없으면 정시 기록(Realtime_Hourly_Snapshot) 같은 시각 줄로 대신.
import { getHistorySheetId, getSheetValuesById } from "@/lib/googleSheets";
import { readTodayDailyHistoryRows } from "@/lib/dailySales";
import { readSalesSummaryRowsForReports } from "@/lib/dataBuilder";
import { REALTIME_STORE_KEYS, normalizeWhitelistStoreKey } from "@/lib/salesStoreWhitelist";
import { getCumulativeShareAt } from "@/lib/hourlyPaceProfile";
import { isKoreanHoliday } from "@/lib/koreanHolidays";
import { recentMomentum, expectedInshopDay } from "@/lib/salesForecast";
import { HOURLY_SNAPSHOT_SHEET } from "@/lib/realtimeHourlySnapshot";

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const kstNow = () => new Date(Date.now() + 9 * 3600 * 1000);
const kstToday = () => kstNow().toISOString().slice(0, 10);
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const dw = (d: string) => DOW[new Date(`${d}T00:00:00Z`).getUTCDay()];
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const man = (n: number) => `${Math.round(n / 10000).toLocaleString("ko-KR")}만`;
const eok = (n: number) => (Math.abs(n) >= 1e8 ? `${(n / 1e8).toFixed(2)}억` : man(n));
const pct = (v: number | null) => (v == null || !isFinite(v) ? "-" : `${v >= 0 ? "+" : ""}${Math.round(v * 100)}%`);
const rate = (a: number, b: number) => (b ? a / b - 1 : null);
const num = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const short = (n: string) => n.replace(/^오프라인_/, "").replace(/^(롯데|현대|신세계|스타필드)\s*(백화점|아울렛)?\s*/, "").replace(/점$/, "") || n;
const isRealtime = (n: string) => REALTIME_STORE_KEYS.has(normalizeWhitelistStoreKey(n));

type StoreAmt = { n: string; a: number; q?: number };

async function readHourlyRows() {
  const raw = await getSheetValuesById(getHistorySheetId(), HOURLY_SNAPSHOT_SHEET, "A:E").catch(() => [] as any[][]);
  const by = new Map<string, Map<string, { a: number; stores: StoreAmt[] }>>();
  for (let i = 1; i < raw.length; i++) {
    const d = String(raw[i]?.[0] ?? "").trim();
    const h = String(raw[i]?.[1] ?? "").trim();
    if (!d || !h) continue;
    let stores: StoreAmt[] = [];
    try { stores = (JSON.parse(String(raw[i]?.[4] || "[]")) as any[]).map((s) => ({ n: String(s.storeName || ""), a: num(s.amount), q: num(s.qty) })); } catch {}
    if (!by.has(d)) by.set(d, new Map());
    by.get(d)!.set(h, { a: num(raw[i]?.[3]), stores });
  }
  return by;
}

/** day = 오늘이면 지금 실시간 값으로, 지난 날이면 그날 정시 기록(hour 줄)으로 만듦. prevMidday = 지난주 같은 요일 중간 리뷰 저장본(data) */
export async function buildMiddayReview(day?: string, opts: { hour?: number; prevMidday?: any } = {}) {
  const today = kstToday();
  const d = day || today;
  const now = kstNow();
  const live = d === today;
  const hourly = await readHourlyRows();

  // ---- 지금까지(기점)
  let asOfH = live ? now.getUTCHours() : opts.hour ?? 15;
  let asOfM = live ? now.getUTCMinutes() : 55; // 지난 날은 정시 줄 = 그 시간대 마지막 갱신값(2026-12-07부터 10분마다 갱신) → HH:55로 봄
  let stores: StoreAmt[] = [];
  let tops: { style: string; name: string; qty: number; amt: number }[] = [];
  let basis: "live" | "hourly" = "live";
  if (live) {
    const { rows } = await readTodayDailyHistoryRows();
    const by = new Map<string, StoreAmt>();
    const st = new Map<string, { name: string; qty: number; amt: number }>();
    for (const r of rows) {
      const x = by.get(r.storeName) || { n: r.storeName, a: 0, q: 0 };
      x.a += num(r.amount); x.q = (x.q || 0) + num(r.qty);
      by.set(r.storeName, x);
      if (r.styleCode && num(r.qty)) {
        const y = st.get(r.styleCode) || { name: String(r.productName || ""), qty: 0, amt: 0 };
        y.qty += num(r.qty); y.amt += num(r.amount);
        st.set(r.styleCode, y);
      }
    }
    stores = [...by.values()];
    tops = [...st.entries()].sort((p, q) => q[1].qty - p[1].qty).slice(0, 5).map(([style, v]) => ({ style, ...v }));
  } else {
    basis = "hourly";
    const row = hourly.get(d)?.get(`${String(asOfH).padStart(2, "0")}:00`);
    if (!row) throw new Error(`${d} ${asOfH}시 정시 기록이 없어요.`);
    stores = row.stores;
  }
  const soFar = stores.reduce((s, x) => s + x.a, 0);
  const qty = stores.reduce((s, x) => s + (x.q || 0), 0);
  if (!soFar) throw new Error("오늘 실시간 매출이 아직 없어요.");
  const asOf = `${String(asOfH).padStart(2, "0")}:${String(asOfM).padStart(2, "0")}`;

  // ---- 지난주 같은 요일 같은 시각
  const lw = addDays(d, -7);
  let lwStores: StoreAmt[] | null = null;
  let lwSrc = "";
  const pm = opts.prevMidday;
  if (pm?.raw?.length && Number(String(pm.asOf || "").slice(0, 2)) === asOfH) {
    lwStores = pm.raw.map((s: any) => ({ n: s.n, a: s.a }));
    lwSrc = `지난주 15시 리뷰(${pm.asOf})`;
  } else {
    // 정시 기록은 빠진 시간이 많았고(GitHub Actions 호출 누락, 12/7부터 PC 매출 갱신 때마다 기록), "HH:00" 줄은 그 시간대 마지막 갱신값 → HH:55 값으로 보고
    // 기점 시각 앞뒤 기록 사이를 직선으로 이어 지난주 같은 시각 값을 추정(매장별도 같은 방식). 10:30 = 0원.
    const m = hourly.get(lw);
    if (m) {
      const pts = [...m.entries()].map(([h, v]) => ({ t: Number(h.slice(0, 2)) * 60 + 55, v })).filter((p) => isFinite(p.t)).sort((p, q) => p.t - q.t);
      const t = asOfH * 60 + asOfM;
      const after = pts.find((p) => p.t >= t);
      const before = [...pts].reverse().find((p) => p.t <= t) || { t: 10 * 60 + 30, v: { a: 0, stores: [] as StoreAmt[] } };
      if (after) {
        const w = after.t === before.t ? 1 : (t - before.t) / (after.t - before.t);
        const bs = new Map(before.v.stores.map((s) => [s.n, s.a]));
        const names = new Set([...bs.keys(), ...after.v.stores.map((s) => s.n)]);
        const as = new Map(after.v.stores.map((s) => [s.n, s.a]));
        lwStores = [...names].map((n) => ({ n, a: Math.round((bs.get(n) || 0) + ((as.get(n) || 0) - (bs.get(n) || 0)) * w) }));
        const hh = (x: number) => `${Math.floor(x / 60)}시`;
        lwSrc = before.t === after.t ? `지난주 ${hh(after.t)} 정시 기록` : `지난주 정시 기록(${before.v.a ? hh(before.t) : "오픈"}~${hh(after.t)} 사이 추정)`;
      }
    }
  }
  const lwSoFar = lwStores ? lwStores.reduce((s, x) => s + x.a, 0) : null;
  let lwFinal: number | null = hourly.get(lw)?.get("22:00")?.a || null;
  let lwFinalSrc = lwFinal ? "정시 22시 기록" : "";

  // ---- 예측
  const sales = await readSalesSummaryRowsForReports();
  const dailyTot = new Map<string, number>();
  const perStore = new Map<string, Map<string, number>>(); // 정규화 이름 → 날짜 → 금액
  let target = 0;
  const inshopTot = new Map<string, number>(); // 2026-12-08: 인샵(위탁·용인) 날짜별 합계 — 예상 마감에 더함
  let inshopTarget = 0;
  for (const r of sales) {
    if (!isRealtime(r.storeName)) {
      if (r.date === d) inshopTarget += r.target || 0;
      if (r.amount) inshopTot.set(r.date, (inshopTot.get(r.date) || 0) + r.amount);
      continue;
    }
    const k = normalizeWhitelistStoreKey(r.storeName);
    if (r.date === d) target += r.target || 0;
    if (!r.amount) continue;
    dailyTot.set(r.date, (dailyTot.get(r.date) || 0) + r.amount);
    if (!perStore.has(k)) perStore.set(k, new Map());
    perStore.get(k)!.set(r.date, (perStore.get(k)!.get(r.date) || 0) + r.amount);
  }
  // 보정계수(실시간 집계 ÷ 매출탭) = 정시 22:00 기록 ÷ 매출탭 같은 날, 중앙값
  let calib = 0.93;
  const ratios: number[] = [];
  for (const [dd, m] of hourly) {
    const fin = m.get("22:00")?.a, tot = dailyTot.get(dd);
    if (fin && tot) ratios.push(fin / tot);
  }
  if (ratios.length >= 5) { ratios.sort((a, b) => a - b); calib = Math.min(1.1, Math.max(0.7, ratios[Math.floor(ratios.length / 2)])); }
  if (!lwFinal && dailyTot.get(lw)) { lwFinal = Math.round((dailyTot.get(lw) || 0) * calib); lwFinalSrc = "매출탭 × 보정"; }
  const hol = isKoreanHoliday(d);
  const refDays: string[] = [];
  if (!hol) for (let k = 1; k <= 8; k++) refDays.push(addDays(d, -7 * k));
  else for (let k = 1; k <= 56; k++) { const x = addDays(d, -k); if (new Date(`${x}T00:00:00Z`).getUTCDay() === 0) refDays.push(x); }
  const avgOf = (get: (x: string) => number | undefined) => {
    const xs = refDays.filter((x) => !isKoreanHoliday(x)).map(get).filter((v): v is number => !!v && v > 0);
    return xs.length ? (calib * xs.reduce((a, b) => a + b, 0)) / xs.length : null;
  };
  const wd = new Date(`${d}T00:00:00Z`).getUTCDay();
  const share = getCumulativeShareAt(asOfH, asOfM, wd === 0 || wd === 6 || hol);
  // 2026-12-08: 같은 요일 8주 평균 × 최근 7일 흐름(lib/salesForecast.ts 검증 — 15시 평균 오차 9.2%→7.4%)
  const momentum = recentMomentum(dailyTot, d);
  const avg0 = avgOf((x) => dailyTot.get(x));
  const avg = avg0 ? avg0 * momentum : null;
  const predRt = avg ? Math.round(Math.max(soFar, soFar + (1 - share) * avg)) : share > 0.15 ? Math.round(soFar / share) : null;
  const inshopPred = expectedInshopDay(inshopTot, d);
  const pred = predRt != null ? predRt + (inshopPred || 0) : null;
  const lwInshop = inshopTot.get(lw) || 0;
  const lwFinalRt = lwFinal;
  if (lwFinal && lwInshop) lwFinal += lwInshop;

  // ---- 매장별(실시간 대상 매장만)
  const lwBy = new Map((lwStores || []).map((s) => [normalizeWhitelistStoreKey(s.n), s.a]));
  const storeRows = stores
    .filter((s) => isRealtime(s.n))
    .map((s) => {
      const k = normalizeWhitelistStoreKey(s.n);
      const m = perStore.get(k);
      const sa0 = m ? avgOf((x) => m.get(x)) : null;
      const sa = sa0 != null ? sa0 * momentum : null;
      const sp = sa != null ? Math.round(Math.max(s.a, s.a + (1 - share) * sa)) : null;
      const st = sales.filter((r) => r.date === d && normalizeWhitelistStoreKey(r.storeName) === k).reduce((x, r) => x + (r.target || 0), 0);
      return { n: short(s.n), a: s.a, lw: lwStores ? lwBy.get(k) || 0 : null, pred: sp, tgt: st || null };
    })
    .sort((p, q) => q.a - p.a);

  const totalTarget = target + inshopTarget;

  // ---- 2026-12-22 소천님: 이번 달 누계·착지 예상(일간 리뷰와 같은 방식)
  // 누계 = 1일~어제 매출탭(인샵 포함) + 오늘 지금까지 / 착지 = 1일~어제 + 오늘 예상 마감 + 내일~말일 × 매장별 최근 8주 같은 요일 평균
  let month: { m: number; a: number; prev: number; today: number; t: number; ly: number } | null = null;
  let landing: { m: number; a: number; t: number; ly: number } | null = null;
  try {
    const y0 = +d.slice(0, 4), m0 = +d.slice(5, 7);
    const ms = `${d.slice(0, 8)}01`;
    const monthEnd = new Date(Date.UTC(y0, m0, 0)).toISOString().slice(0, 10);
    const yd = addDays(d, -1);
    const refStart = addDays(d, -56);
    let prev = 0, tToDay = 0, tFull = 0, lyToDay = 0, lyMonth = 0;
    const lyMs = addDays(ms, -364), lyD = addDays(d, -364), lyMe = addDays(monthEnd, -364);
    const per = new Map<string, { sum: number[]; cnt: number[] }>();
    for (const r of sales) {
      const amt = r.amount || 0;
      if (r.date >= ms && r.date <= yd) prev += amt;
      if (r.date >= ms && r.date <= d) tToDay += r.target || 0;
      if (r.date >= ms && r.date <= monthEnd) tFull += r.target || 0;
      if (r.date >= lyMs && r.date <= lyD) lyToDay += amt;
      if (r.date >= lyMs && r.date <= lyMe) lyMonth += amt;
      if (r.date < refStart || r.date > yd || !amt || isKoreanHoliday(r.date)) continue;
      const w = new Date(`${r.date}T00:00:00Z`).getUTCDay();
      const x = per.get(r.storeName) || { sum: [0, 0, 0, 0, 0, 0, 0], cnt: [0, 0, 0, 0, 0, 0, 0] };
      x.sum[w] += amt; x.cnt[w] += 1;
      per.set(r.storeName, x);
    }
    let remain = 0;
    for (let dd = addDays(d, 1); dd <= monthEnd; dd = addDays(dd, 1)) {
      const w = isKoreanHoliday(dd) ? 0 : new Date(`${dd}T00:00:00Z`).getUTCDay();
      for (const x of per.values()) if (x.cnt[w]) remain += x.sum[w] / x.cnt[w];
    }
    month = { m: m0, a: prev + soFar, prev, today: soFar, t: tToDay, ly: lyToDay };
    landing = { m: m0, a: Math.round(prev + (pred || soFar) + remain), t: tFull, ly: lyMonth };
  } catch {}

  const data = {
    v: 1, kind: "midday", day: d, dow: dw(d), asOf, basis,
    now: { a: soFar, q: qty },
    lw: { date: lw, a: lwSoFar, final: lwFinal, finalRt: lwFinalRt, inshop: lwInshop || null, src: lwSrc, finalSrc: lwFinalSrc },
    pred, predRt, inshopPred, momentum: Math.round(momentum * 1000) / 1000,
    share, avg: avg ? Math.round(avg) : null, target: totalTarget || null, targetRt: target || null,
    month, landing,
    stores: storeRows,
    // 다음 주 같은 요일 비교용 원본(정규화 전 이름)
    raw: stores.map((s) => ({ n: s.n, a: s.a })),
    top: tops,
  };

  // ---- 읽어주기용 글
  const lines: string[] = [];
  lines.push(`[MARK] 15시 리뷰 ${md(d)}(${dw(d)}) ${asOfH}시 ${asOfM ? `${asOfM}분 ` : ""}기준`);
  lines.push(`💰 지금까지 ${eok(soFar)}${lwSoFar ? ` · 지난주 같은 시각 ${eok(lwSoFar)} 대비 ${pct(rate(soFar, lwSoFar))}` : ""}`);
  if (pred) lines.push(`🎯 오늘 예상 마감 ${eok(pred)}${inshopPred ? `(실시간 매장 ${eok(predRt || 0)} + 위탁·용인 ${man(inshopPred)})` : ""}${lwFinal ? ` · 지난주 마감 ${eok(lwFinal)} 대비 ${pct(rate(pred, lwFinal))}` : ""}${totalTarget ? ` · 목표 ${eok(totalTarget)}의 ${Math.round((pred / totalTarget) * 100)}%` : ""}`);
  if (month) lines.push(`📅 ${month.m}월 누계 ${eok(month.a)}(어제까지 ${eok(month.prev)} + 오늘 지금까지)${month.t ? ` · 목표 ${Math.round((month.a / month.t) * 100)}%` : ""}${month.ly ? ` · 전년 ${pct(rate(month.a, month.ly))}` : ""}`);
  if (landing) lines.push(`🗓 ${landing.m}월 착지 예상 ${eok(landing.a)}${landing.t ? ` · 월 목표 ${eok(landing.t)}의 ${Math.round((landing.a / landing.t) * 100)}%` : ""}${landing.ly ? ` · 전년 ${landing.m}월 ${pct(rate(landing.a, landing.ly))}` : ""}`);
  const withLw = storeRows.filter((s) => s.lw != null && s.lw > 0);
  const good = [...withLw].sort((p, q) => (q.a - (q.lw || 0)) - (p.a - (p.lw || 0))).filter((s) => s.a > (s.lw || 0)).slice(0, 3);
  const bad = [...withLw].sort((p, q) => (p.a - (p.lw || 0)) - (q.a - (q.lw || 0))).filter((s) => s.a < (s.lw || 0)).slice(0, 3);
  if (good.length) lines.push(`📈 지난주보다 좋은 매장 ${good.map((s) => `${s.n} ${man(s.a)}(${pct(rate(s.a, s.lw || 0))})`).join(", ")}`);
  if (bad.length) lines.push(`📉 지난주보다 부진한 매장 ${bad.map((s) => `${s.n} ${man(s.a)}(${pct(rate(s.a, s.lw || 0))})`).join(", ")}`);
  if (tops.length) lines.push(`👕 오늘 TOP5 ${tops.map((t) => `${t.name ? `${t.name}(${t.style})` : t.style} ${t.qty}장`).join(", ")}`);
  const summary = [
    `[MARK] 15시 리뷰 ${md(d)}(${dw(d)}) ${asOf} 기준`,
    `지금까지 ${eok(soFar)}${lwSoFar ? ` (지난주 같은 시각 ${pct(rate(soFar, lwSoFar))})` : ""}`,
    ...(pred ? [`예상 마감 ${eok(pred)}${lwFinal ? ` (지난주 ${pct(rate(pred, lwFinal))})` : ""}${totalTarget ? ` · 목표 ${Math.round((pred / totalTarget) * 100)}%` : ""}`] : []),
    ...(landing ? [`${landing.m}월 누계 ${eok(month?.a || 0)} · 착지 예상 ${eok(landing.a)}${landing.t ? ` (목표 ${Math.round((landing.a / landing.t) * 100)}%)` : ""}`] : []),
    ...(good[0] || bad[0] ? [`📈 ${good[0] ? `${good[0].n} ${pct(rate(good[0].a, good[0].lw || 0))}` : "-"} · 📉 ${bad[0] ? `${bad[0].n} ${pct(rate(bad[0].a, bad[0].lw || 0))}` : "-"}`] : []),
  ];
  return { day: d, lines, summary, data };
}
