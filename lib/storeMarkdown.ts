// MARK 2026-12-08 소천님: RT로 옮기기 비효율적인 매장 잔여상품 → 그 매장에서 자체 소화하도록 점포별 가격조정 제안 + 기록 + 성과.
//  대상(출고·RT 계산과 같은 데이터로):
//   · 이월(품번체계 isCarryover) + 지금 계절에 맞는 시즌(isSeasonAppropriateNow — 겨울엔 가을·겨울) · 러닝 묶음(상품_기준표 재런칭·보관 통합품번)·사은품 제외
//   · 그 매장 그 품번+컬러 재고 1~maxLeft장(사이즈 합)
//   · 그 매장 최근 noSaleDays일 판매 0
//   · RT로 보낼 데가 없음 = 오늘 출고·RT 계산에서 그 품번+컬러가 부족한(RT 필요·부족) 매장이 하나도 없고, 이 매장이 RT로 내보내지도 않음
//  가격 = 이월 연차(당해 이월·1년·2년↑)별 할인율을 최초 소비자가(PIP 19열)에 적용해 가격 단계(SOW_PRICE_TIERS)로 맞춤.
//   현재가(PIP 판매가 20열)가 이미 그 값 이하면 현재가에서 한 단계 더 내림("추가 인하", 소천님).
//  확정하면 MARK_DB "점포가격조정_이력"에 남김(ERP 점포별 가격 변경은 화면 엑셀로) → 성과 = 조정 뒤 14일 그 매장 판매(PIP 보관).
import { ensureSheetExistsById, getDbSheetId, getSheetValuesById, appendValuesById } from "./googleSheets";
import { parseStyleCode, isCarryover, isSeasonAppropriateNow, getCurrentSeason, SEASON_LABEL } from "./productCode";
import { SOW_PRICE_TIERS, readPipInfo } from "./sow";
import { readStyleInfo } from "./weeklyTrend";
import { buildRefMaps } from "./productRefs";
import { readOfflineSalesRows } from "./salesSource";

export type MarkdownRules = { maxLeft: number; noSaleDays: number; rateY0: number; rateY1: number; rateY2: number; evalDays: number };
export const DEFAULT_MARKDOWN_RULES: MarkdownRules = { maxLeft: 3, noSaleDays: 28, rateY0: 30, rateY1: 40, rateY2: 50, evalDays: 14 };

const up = (v: any) => String(v ?? "").trim().toUpperCase();
const n = (v: any) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const kstDate = (off = 0) => new Date(Date.now() + 9 * 3600 * 1000 + off * 86400000).toISOString().slice(0, 10);
const addDays = (d: string, k: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };

/** 가격 단계로: target에 가장 가까운 단계, 단 cur보다 낮아야 함. 더 내릴 단계 없으면 null */
function toTier(target: number, cur: number): number | null {
  const below = SOW_PRICE_TIERS.filter((x) => x < cur);
  if (!below.length) return null;
  let best = below[0];
  for (const x of below) if (Math.abs(x - target) < Math.abs(best - target)) best = x;
  return best;
}
function nextTierBelow(cur: number): number | null {
  const below = SOW_PRICE_TIERS.filter((x) => x < cur);
  return below.length ? below[below.length - 1] : null;
}

export async function proposeMarkdowns(input: {
  rules: MarkdownRules;
  stores: { code: string; name: string }[];
  storeRaw: { storeCode: string; storeName: string; style: string; color: string; size: string; stock: number }[];
  sales: { date: string; storeCode: string; style: string; color: string; qty: number }[]; // 최근 noSaleDays일 이상
  demandStyleColors: Set<string>; // 오늘 계산에서 부족·RT 필요가 있는 품번|컬러
  rtOutStoreStyleColors: Set<string>; // 이 매장이 RT로 내보내는 매장|품번|컬러
  refs: any[];
}) {
  const r = input.rules;
  const now = new Date(Date.now() + 9 * 3600 * 1000);
  const cur = getCurrentSeason(now);
  const [pip, info] = await Promise.all([readPipInfo().catch(() => new Map<string, any>()), readStyleInfo().catch(() => ({} as Record<string, string[]>))]);
  const running = new Set<string>(buildRefMaps(input.refs as any).relaunch);
  for (const [st, v] of Object.entries(info)) {
    const main = up((v as any)[7]);
    if (main && main !== st) { running.add(st); running.add(main); }
  }
  const from = kstDate(-r.noSaleDays);
  const storeSold = new Map<string, number>(); // 매장|품번|컬러
  const allSold = new Map<string, number>(); // 품번|컬러
  for (const s of input.sales) {
    if (s.date < from) continue;
    const k = `${s.style}|${s.color}`;
    allSold.set(k, (allSold.get(k) || 0) + s.qty);
    if (s.storeCode) storeSold.set(`${s.storeCode}|${k}`, (storeSold.get(`${s.storeCode}|${k}`) || 0) + s.qty);
  }
  const byKey = new Map<string, { storeCode: string; storeName: string; style: string; color: string; sizes: Map<string, number>; stock: number }>();
  for (const x of input.storeRaw) {
    if (!(x.stock > 0)) continue;
    const k = `${x.storeCode}|${x.style}|${x.color}`;
    const e = byKey.get(k) || { storeCode: x.storeCode, storeName: x.storeName, style: x.style, color: x.color, sizes: new Map(), stock: 0 };
    e.sizes.set(x.size, (e.sizes.get(x.size) || 0) + x.stock);
    e.stock += x.stock;
    byKey.set(k, e);
  }
  const rows: any[] = [];
  let skipped: Record<string, number> = { notCarry: 0, offSeason: 0, running: 0, tooMany: 0, sold: 0, demand: 0, noPrice: 0 };
  for (const e of byKey.values()) {
    if (e.stock > r.maxLeft) { skipped.tooMany++; continue; }
    const p = parseStyleCode(e.style, cur.year);
    if (!p || !isCarryover(p, now)) { skipped.notCarry++; continue; }
    // 지금 계절에 팔 수 있는 이월만(겨울엔 가을·겨울) — 12/8 첫 실행 3,475건 중 2,500건이 봄·여름이라 지금 내려도 안 팔림
    if (!isSeasonAppropriateNow(p.season, now)) { skipped.offSeason = (skipped.offSeason || 0) + 1; continue; }
    if (p.isRunning || running.has(e.style) || p.categoryCode === "FG") { skipped.running++; continue; }
    const sc = `${e.style}|${e.color}`;
    if ((storeSold.get(`${e.storeCode}|${sc}`) || 0) > 0) { skipped.sold++; continue; }
    if (input.demandStyleColors.has(sc) || input.rtOutStoreStyleColors.has(`${e.storeCode}|${sc}`)) { skipped.demand++; continue; }
    const pi = pip.get(`${e.style}|${e.color}|`) || pip.get(`${e.style}||`);
    const tag = n(pi?.consumer), now0 = n(pi?.price) || tag;
    if (!tag || !now0) { skipped.noPrice++; continue; }
    const age = cur.year - p.year;
    const rate = age <= 0 ? r.rateY0 : age === 1 ? r.rateY1 : r.rateY2;
    const ageLabel = age <= 0 ? "당해 이월" : age === 1 ? "1년 이월" : `${age}년 이월`;
    let price = toTier(tag * (1 - rate / 100), now0);
    let kind = "기본";
    if (price == null || price >= now0) { price = nextTierBelow(now0); kind = "추가 인하"; }
    else if (now0 <= tag * (1 - rate / 100) + 1) { price = nextTierBelow(now0); kind = "추가 인하"; }
    if (price == null) { skipped.noPrice++; continue; }
    rows.push({
      storeCode: e.storeCode, storeName: e.storeName, style: e.style, name: pi?.name || "", color: e.color, colorName: pi?.colorName || "",
      sizes: [...e.sizes.entries()].map(([z, q]) => `${z}${q}`).join(" "), stock: e.stock,
      storeSold: 0, allSold: allSold.get(sc) || 0,
      age: `${String(p.year).slice(2)} ${SEASON_LABEL[p.season]} · ${ageLabel}`, rate,
      tagPrice: tag, curPrice: now0, newPrice: price, offTag: Math.round((1 - price / tag) * 100), offCur: Math.round((1 - price / now0) * 100), kind,
    });
  }
  // 2026-12-08: ERP 점포별 가격 변경은 "스타일" 단위(컬러 없음) → 그 매장에 있는 그 스타일의 모든 컬러가 대상일 때만 제안
  //  (한 컬러만 대상인데 내리면 잘 팔리는 다른 컬러까지 같이 내려감). 가격도 스타일 하나로 — 컬러별로 다르면 가장 낮은 값.
  const colorsInStore = new Map<string, Set<string>>();
  for (const e of byKey.values()) {
    const k = `${e.storeCode}|${e.style}`;
    (colorsInStore.get(k) || colorsInStore.set(k, new Set()).get(k)!).add(e.color);
  }
  const propColors = new Map<string, any[]>();
  for (const x of rows) { const k = `${x.storeCode}|${x.style}`; (propColors.get(k) || propColors.set(k, []).get(k)!).push(x); }
  const kept: any[] = [];
  for (const [k, xs] of propColors) {
    const all = colorsInStore.get(k) || new Set();
    if (xs.length < all.size) { skipped.otherColor = (skipped.otherColor || 0) + xs.length; continue; }
    const price = Math.min(...xs.map((x) => x.newPrice));
    for (const x of xs) kept.push({ ...x, newPrice: price, offTag: Math.round((1 - price / x.tagPrice) * 100), offCur: Math.round((1 - price / x.curPrice) * 100) });
  }
  kept.sort((a, b) => a.storeCode.localeCompare(b.storeCode) || a.style.localeCompare(b.style) || a.color.localeCompare(b.color));
  return { rows: kept, skipped, rules: r };
}

// ───────── 기록(MARK_DB 점포가격조정_이력) ─────────
export const MARKDOWN_SHEET = "점포가격조정_이력";
const HEADER = ["조정일", "채널코드", "매장명", "스타일", "칼라", "최초가", "조정전가", "조정가", "재고(조정시)", "구분", "메모", "저장시각"];

export async function saveMarkdowns(rows: any[], date?: string) {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, MARKDOWN_SHEET, HEADER);
  const d = date || kstDate(0);
  const stamp = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
  const vals = rows
    .filter((x) => x.storeCode && x.style && n(x.newPrice) > 0)
    .map((x) => [d, String(x.storeCode), x.storeName || "", up(x.style), up(x.color), n(x.tagPrice), n(x.curPrice), n(x.newPrice), n(x.stock), x.kind || "", x.note || "", stamp]);
  if (vals.length) await appendValuesById(id, `${MARKDOWN_SHEET}!A:L`, vals);
  return { saved: vals.length, date: d };
}

export async function readMarkdowns() {
  const id = getDbSheetId();
  const v = await getSheetValuesById(id, MARKDOWN_SHEET, "A:L").catch(() => [] as any[][]);
  return v.slice(1).filter((r) => r?.[0] && r?.[3]).map((r) => ({
    date: String(r[0]).slice(0, 10), storeCode: String(r[1] || ""), storeName: String(r[2] || ""), style: up(r[3]), color: up(r[4]),
    tagPrice: n(r[5]), curPrice: n(r[6]), newPrice: n(r[7]), stock: n(r[8]), kind: String(r[9] || ""), note: String(r[10] || ""),
  }));
}

/** 가격조정 성과: 조정일 다음 날부터 evalDays일 그 매장 그 품번+컬러 판매(PIP 보관) */
export async function markdownPerformance(opts: { from?: string; to?: string; evalDays?: number } = {}) {
  const evalDays = opts.evalDays ?? DEFAULT_MARKDOWN_RULES.evalDays;
  const yesterday = kstDate(-1);
  const all = (await readMarkdowns()).filter((m) => (!opts.from || m.date >= opts.from) && (!opts.to || m.date <= opts.to));
  if (!all.length) return { rows: [], summary: null, evalDays };
  const minD = all.reduce((a, m) => (m.date < a ? m.date : a), all[0].date);
  const maxEnd = all.reduce((a, m) => { const e = addDays(m.date, evalDays); return e > a ? e : a; }, minD);
  const end = maxEnd < yesterday ? maxEnd : yesterday;
  const dates: string[] = [];
  for (let d = addDays(minD, 1); d <= end; d = addDays(d, 1)) dates.push(d);
  const sales = dates.length ? (await readOfflineSalesRows(dates)).rows : [];
  const idx = new Map<string, { date: string; qty: number; amount: number }[]>();
  for (const s of sales) {
    const code = String(s.channelCode || "");
    if (!code) continue;
    const k = `${code}|${up(s.styleCode)}|${up(s.colorCode)}`;
    (idx.get(k) || idx.set(k, []).get(k)!).push({ date: s.date, qty: n(s.qty), amount: n(s.amount) });
  }
  const rows = all.map((m) => {
    const fromD = addDays(m.date, 1), toD = addDays(m.date, evalDays);
    const xs = (idx.get(`${m.storeCode}|${m.style}|${m.color}`) || []).filter((x) => x.date >= fromD && x.date <= toD);
    const qty = xs.reduce((a, x) => a + x.qty, 0), amount = xs.reduce((a, x) => a + x.amount, 0);
    const done = toD <= yesterday;
    const avg = qty > 0 ? amount / qty : 0;
    return {
      ...m, evalTo: toD, done, soldQty: qty, soldAmt: Math.round(amount),
      sellThrough: m.stock > 0 ? Math.min(1, qty / m.stock) : null,
      discountCost: qty > 0 ? Math.round(Math.max(0, m.curPrice - avg) * qty) : 0, // 조정 전 가격으로 팔았다면 대비 깎인 금액
    };
  });
  const sum = (f: (r: any) => number) => rows.reduce((a, r) => a + f(r), 0);
  const summary = {
    lines: rows.length, stock: sum((r) => r.stock), soldQty: sum((r) => r.soldQty), soldAmt: sum((r) => r.soldAmt), discountCost: sum((r) => r.discountCost),
    sellThrough: sum((r) => r.stock) > 0 ? sum((r) => Math.min(r.soldQty, r.stock)) / sum((r) => r.stock) : null,
    stockValueBefore: sum((r) => r.stock * r.curPrice), inProgress: rows.filter((r) => !r.done).length,
  };
  return { rows, summary, evalDays };
}
