// MARK 2026-12-22 소천님: 재고CTRL "온라인결품" — 온·오프 물류가 합쳐진 뒤 창고 가용이 떨어지면 매장에 재고가 묶여 온라인이 못 팖 → 매출 로스.
//  ① 결품 위험 = 온라인 판매 추이(최근 7·14·28일 하루 평균 중 가장 높은 값)로 2주 안에 창고 가용이 바닥나는 SKU(지금 0이면 "결품").
//     결품 중엔 온라인 판매가 0으로 찍혀 수요가 작아 보이므로, 짧은 기간이 꺾였어도 28일 평균이 받쳐 줌.
//  ② 물류반품(매장 → 창고) 후보, 위험 SKU가 있는 품번·컬러만:
//     A 분할 반품 = 매장 재고 − (그 매장 SKU 주판매 × 2주 + 1장) 남는 것, 모자란 수량(2주 수요 − 창고 가용)까지만, 여유 큰 매장부터.
//     B 부진 회수 = 그 매장 그 컬러 4주 판매 2장 이하 → 컬러 전 사이즈, 스타일 전체(모든 컬러) 4주 2장 이하 → 스타일째(소천님 기준).
//  ③ 빼는 것: 최근 14일 그 품번+컬러를 RT로 받은 매장(핑퐁 방지), 이번 주 VMD 착장 상품은 부진 회수에서 제외,
//     다른 매장이 그 SKU가 0인데 그 컬러가 팔리는 중이면 분할 반품 대신 "RT 먼저 검토"로 따로 보여줌.
//  반품지시는 월·목(크론이 계산·저장·텔레그램 PDF), 화면에서 "확정 기록"한 것만 성과(반품 뒤 14일 온라인 판매)로 셈.
import zlib from "zlib";
import { readOfflineSalesRows } from "@/lib/salesSource";
import { readStoreStockSnapshot, readWarehouseStockSnapshot, readSalesSummarySnapshot, normalizeStoreKey } from "@/lib/dataBuilder";
import { loadChannelMaster } from "@/lib/channelMaster";
import { isPromoExcludedStore } from "@/lib/promoReport";
import { WEEKLY_STORES } from "@/lib/weeklyProductReport";
import { readRtOrders } from "@/lib/rtOrders";
import { readOutfit, mondayOf } from "@/lib/vmdOutfit";
import { readPipInfo } from "@/lib/sow";
import { sizeSort } from "@/lib/weeklySizeReport";
import { getDbSheetId, ensureSheetExistsById, getSheetValuesById, safeReplaceSheetValuesById } from "@/lib/googleSheets";

const t = (v: any) => String(v ?? "").trim();
const up = (v: any) => t(v).toUpperCase();
const n = (v: any) => { const x = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
const addDays = (d: string, k: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };
export const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const stamp = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 16);
const normSize = (s: any) => up(s).replace(/^0+(?=[A-Z0-9])/, "");

export type StockoutRules = { horizon: number; keepWeeks: number; keepMin: number; slowMax: number; minNeed: number; pingPongDays: number };
export const DEFAULT_RULES: StockoutRules = { horizon: 14, keepWeeks: 2, keepMin: 1, slowMax: 2, minNeed: 2, pingPongDays: 14 };

export type ReturnLine = {
  storeCode: string; storeName: string; short: string; style: string; color: string; size: string; qty: number;
  kind: "분할" | "부진컬러" | "부진스타일"; reason: string; stock: number; sales4w: number; keep: number; price: number;
  risk: boolean; // 이 SKU가 결품 위험 SKU인지(부진 스타일 회수로 같이 빠지는 다른 컬러는 false)
};

export async function computeOnlineStockout(opts: Partial<StockoutRules> = {}) {
  const R: StockoutRules = { ...DEFAULT_RULES, ...Object.fromEntries(Object.entries(opts).filter(([, v]) => Number.isFinite(v as number))) } as StockoutRules;
  const t0 = Date.now();
  const today = kstToday();
  const dates = Array.from({ length: 28 }, (_, i) => addDays(today, -28 + i)); // 어제까지 28일
  const d7 = new Set(dates.slice(-7)), d14 = new Set(dates.slice(-14));

  const readWh = async () => {
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, 8000 * i));
      const w = await readWarehouseStockSnapshot().catch(() => ({ rows: [] as any[], meta: null as any }));
      if (w.rows.length) return w;
    }
    throw new Error("창고 가용재고를 읽지 못했어요(시트 읽기 한도) — 잠시 뒤 다시 계산해 주세요.");
  };
  const [snap, wh, sales, summary, master, rt, vmd, pip] = await Promise.all([
    readStoreStockSnapshot({ strict: true }),
    readWh(),
    readOfflineSalesRows(dates, { online: true, maxGap: 40 }),
    readSalesSummarySnapshot().catch(() => ({ rows: [] as any[] })),
    loadChannelMaster().catch(() => new Map()),
    readRtOrders(addDays(today, -R.pingPongDays), today).catch(() => ({ rows: [] as any[] })),
    readOutfit(mondayOf(today)).catch(() => null),
    readPipInfo().catch(() => new Map<string, any>()),
  ]);
  if (!sales.archiveDates.length && !sales.historyDates.length) throw new Error("최근 28일 판매를 읽지 못했어요 — 잠시 뒤 다시 계산해 주세요.");

  const codeName = new Map<string, string>();
  for (const r of summary.rows as any[]) if (t(r.channelCode) && r.storeName && !codeName.has(t(r.channelCode))) codeName.set(t(r.channelCode), String(r.storeName));
  const stores = WEEKLY_STORES.map((s) => ({ ...s, name: codeName.get(s.code) || s.short, key: normalizeStoreKey(codeName.get(s.code) || s.short) }));
  const idxByKey = new Map(stores.map((s, i) => [s.key, i]));
  const idxByCode = new Map(stores.map((s, i) => [s.code, i]));
  const S = stores.length;

  type Sku = { style: string; color: string; size: string; on7: number; on14: number; on28: number; onAmt: number; wh: number; stock: number[]; sales: number[] };
  const skus = new Map<string, Sku>();
  const names = new Map<string, { name: string; colorName: string }>();
  const sku = (st: string, co: string, sz: string) => {
    const k = `${st}|${co}|${sz}`;
    let s = skus.get(k);
    if (!s) skus.set(k, (s = { style: st, color: co, size: sz, on7: 0, on14: 0, on28: 0, onAmt: 0, wh: 0, stock: new Array(S).fill(0), sales: new Array(S).fill(0) }));
    return s;
  };

  let snapMatched = 0;
  for (const r of snap.rows) {
    const si = idxByKey.get(normalizeStoreKey(r.storeName));
    if (si === undefined) continue;
    const st = up(r.styleCode), co = up(r.color);
    const s = sku(st, co, normSize(r.size));
    s.stock[si] += Number(r.stock) || 0;
    snapMatched++;
    if (!names.has(`${st}|${co}`) && r.productName) names.set(`${st}|${co}`, { name: r.productName, colorName: r.colorName || "" });
  }
  if (!snapMatched) throw new Error("매장 재고를 읽지 못했어요 — 잠시 뒤 다시 계산해 주세요.");
  for (const r of wh.rows) sku(up(r.styleCode), up(r.color), normSize(r.size)).wh += Number(r.offlineStock) || 0;
  for (const r of sales.onlineRows || []) {
    const s = sku(up(r.styleCode), up(r.colorCode), normSize(r.size));
    const q = Number(r.qty) || 0;
    s.on28 += q;
    s.onAmt += Number(r.amount) || 0;
    if (d14.has(r.date)) s.on14 += q;
    if (d7.has(r.date)) s.on7 += q;
  }
  const ex = new Map<string, boolean>();
  for (const r of sales.rows) {
    let e = ex.get(r.storeName);
    if (e === undefined) ex.set(r.storeName, (e = isPromoExcludedStore(r.storeName, master as any)));
    if (e) continue;
    const si = (r.channelCode ? idxByCode.get(String(r.channelCode)) : undefined) ?? idxByKey.get(normalizeStoreKey(r.storeName));
    if (si === undefined) continue;
    sku(up(r.styleCode), up(r.colorCode), normSize(r.size)).sales[si] += Number(r.qty) || 0;
  }

  // 품번·컬러·스타일별 매장 4주 판매
  const colorSales = new Map<string, number[]>(), styleSales = new Map<string, number[]>();
  const colorSkus = new Map<string, Sku[]>(), styleColors = new Map<string, Set<string>>();
  for (const s of skus.values()) {
    const ck = `${s.style}|${s.color}`;
    (colorSkus.get(ck) || colorSkus.set(ck, []).get(ck)!).push(s);
    (styleColors.get(s.style) || styleColors.set(s.style, new Set()).get(s.style)!).add(s.color);
    const cs = colorSales.get(ck) || colorSales.set(ck, new Array(S).fill(0)).get(ck)!;
    const ss = styleSales.get(s.style) || styleSales.set(s.style, new Array(S).fill(0)).get(s.style)!;
    for (let i = 0; i < S; i++) { cs[i] += s.sales[i]; ss[i] += s.sales[i]; }
  }
  // 최근 14일 RT로 받은 매장(품번+컬러) — 보내는 쪽에서 뺌
  const received = new Set<string>();
  for (const o of (rt as any).rows || []) if (o.toCode && o.style) received.add(`${t(o.toCode)}|${up(o.style)}|${up(o.color)}`);
  // 이번 주 VMD 착장(부진 회수에서 제외)
  const vmdSet = new Set<string>();
  for (const items of Object.values((vmd as any)?.slots || {})) for (const i of items as any[]) vmdSet.add(`${up(i.style)}|${up(i.color)}`);

  const priceOf = (s: Sku) => {
    const p = pip.get(`${s.style}|${s.color}|${s.size}`) || pip.get(`${s.style}|${s.color}|`) || pip.get(`${s.style}||`);
    return s.on28 > 0 && s.onAmt > 0 ? Math.round(s.onAmt / s.on28) : n(p?.price);
  };

  // ① 결품 위험 SKU
  type Risk = Sku & { rate: number; need: number; deficit: number; cover: number | null; status: "결품" | "2주 안 결품"; price: number; storeStock: number };
  const risks: Risk[] = [];
  for (const s of skus.values()) {
    const rate = Math.max(s.on7 / 7, s.on14 / 14, s.on28 / 28);
    if (rate <= 0) continue;
    const need = rate * R.horizon;
    if (need < R.minNeed) continue;
    const w = Math.max(0, s.wh);
    if (w >= need) continue;
    const storeStock = s.stock.reduce((a, x) => a + Math.max(0, x), 0);
    risks.push({ ...s, rate, need, deficit: Math.ceil(need - w), cover: w > 0 ? w / rate : 0, status: w <= 0 ? "결품" : "2주 안 결품", price: priceOf(s), storeStock });
  }
  const riskByColor = new Map<string, Risk[]>();
  for (const r of risks) { const k = `${r.style}|${r.color}`; (riskByColor.get(k) || riskByColor.set(k, []).get(k)!).push(r); }

  // ② 반품 후보
  const lines: ReturnLine[] = [];
  const rtFirst: { style: string; color: string; size: string; short: string[]; excess: { short: string; qty: number }[] }[] = [];
  const taken = new Set<string>(); // 이미 넣은 매장·SKU(부진 스타일과 컬러가 겹치지 않게)
  const push = (si: number, s: Sku, qty: number, kind: ReturnLine["kind"], reason: string, keep: number, risk: boolean) => {
    const k = `${si}|${s.style}|${s.color}|${s.size}`;
    if (qty <= 0 || taken.has(k)) return;
    taken.add(k);
    const st = stores[si];
    lines.push({ storeCode: st.code, storeName: st.name, short: st.short, style: s.style, color: s.color, size: s.size, qty, kind, reason, stock: s.stock[si], sales4w: s.sales[si], keep, price: priceOf(s), risk });
  };
  const recv = (si: number, st: string, co: string) => received.has(`${stores[si].code}|${st}|${co}`);
  // 위험 SKU마다 남은 모자람 — 반품 줄이 들어갈 때마다 줄어듦(부진 회수도 모자람을 채운 만큼만 매장을 늘림)
  const left = new Map<string, number>();
  for (const r of risks) left.set(`${r.style}|${r.color}|${r.size}`, r.deficit);
  const leftOf = (st: string, co: string) => [...(colorSkus.get(`${st}|${co}`) || [])].reduce((a, x) => a + Math.max(0, left.get(`${st}|${co}|${x.size}`) || 0), 0);
  const push2 = (si: number, x: Sku, qty: number, kind: ReturnLine["kind"], reason: string, keep: number) => {
    const k = `${x.style}|${x.color}|${x.size}`;
    const isRisk = left.has(k);
    const before = lines.length;
    push(si, x, qty, kind, reason, keep, isRisk);
    if (lines.length > before && isRisk) left.set(k, (left.get(k) || 0) - qty);
  };
  const doneStyleStore = new Set<string>();
  for (const [ck, rs] of riskByColor) {
    const [st, co] = ck.split("|");
    const cs = colorSales.get(ck) || new Array(S).fill(0);
    const ss = styleSales.get(st) || new Array(S).fill(0);
    const all = colorSkus.get(ck) || [];
    const riskSizes = new Set(rs.map((r) => r.size));
    // B 부진 회수 후보 매장: 그 컬러 4주 ≤ slowMax(스타일 전체도 그러면 스타일째), 위험 사이즈 재고 많은 매장부터 — 모자람이 남아 있는 동안만
    const slowStores = stores
      .map((_, si) => ({ si, styleSlow: ss[si] <= R.slowMax, riskStock: all.filter((x) => riskSizes.has(x.size)).reduce((a, x) => a + Math.max(0, x.stock[si]), 0) }))
      .filter((c) => cs[c.si] <= R.slowMax && c.riskStock > 0 && !recv(c.si, st, co) && !vmdSet.has(ck))
      .sort((a, b) => b.riskStock - a.riskStock);
    const slowColor = new Set<number>();
    for (const c of slowStores) {
      if (leftOf(st, co) <= 0) break;
      slowColor.add(c.si);
      const styleCols = [...(styleColors.get(st) || [])];
      const styleOk = c.styleSlow && !doneStyleStore.has(`${c.si}|${st}`) && styleCols.every((x) => !vmdSet.has(`${st}|${x}`) && !recv(c.si, st, x));
      if (styleOk) {
        doneStyleStore.add(`${c.si}|${st}`);
        for (const x2 of styleCols) for (const x of colorSkus.get(`${st}|${x2}`) || []) if (x.stock[c.si] > 0) push2(c.si, x, x.stock[c.si], "부진스타일", `스타일 4주 ${ss[c.si]}장`, 0);
      } else {
        for (const x of all) if (x.stock[c.si] > 0) push2(c.si, x, x.stock[c.si], "부진컬러", `컬러 4주 ${cs[c.si]}장`, 0);
      }
    }
    // A 분할 반품(위험 SKU만, 남은 모자람만큼)
    for (const r of rs) {
      let rem = left.get(`${st}|${co}|${r.size}`) || 0;
      if (rem <= 0) continue;
      // 다른 매장이 0인데 그 컬러가 팔리는 중 → RT 먼저 검토에도 올림
      const short = stores.map((_, si) => si).filter((si) => r.stock[si] <= 0 && cs[si] >= 2 && !slowColor.has(si));
      const cand = stores
        .map((_, si) => {
          const keep = Math.ceil((r.sales[si] / 4) * R.keepWeeks) + R.keepMin;
          return { si, keep, excess: r.stock[si] - keep };
        })
        .filter((c) => c.excess > 0 && !slowColor.has(c.si) && !doneStyleStore.has(`${c.si}|${st}`) && !recv(c.si, st, co))
        .sort((a, b) => b.excess - a.excess);
      // 온라인 로스가 먼저라 반품은 그대로 내고, 다른 매장이 0인 SKU는 "RT 먼저 검토"에도 올려 둠(반품 대신 RT로 돌릴지 판단)
      if (short.length && cand.length) rtFirst.push({ style: st, color: co, size: r.size, short: short.map((si) => stores[si].short), excess: cand.slice(0, 5).map((c) => ({ short: stores[c.si].short, qty: c.excess })) });
      for (const c of cand) {
        if (rem <= 0) break;
        const q = Math.min(c.excess, rem);
        push2(c.si, r, q, "분할", `주판매 ${(r.sales[c.si] / 4).toFixed(1)} · ${R.keepWeeks}주+${R.keepMin}장 남김${short.length ? ` · ⚠ ${short.length}개 매장 0장` : ""}`, c.keep);
        rem -= q;
      }
    }
  }

  // ③ 정리(품번·컬러 묶음)
  const retBySku = new Map<string, number>();
  for (const l of lines) retBySku.set(`${l.style}|${l.color}|${l.size}`, (retBySku.get(`${l.style}|${l.color}|${l.size}`) || 0) + l.qty);
  const groups = [...riskByColor.entries()].map(([ck, rs]) => {
    const [style, color] = ck.split("|");
    const sizes = rs.sort((a, b) => sizeSort(a.size, b.size)).map((r) => ({
      size: r.size, status: r.status, rate: +r.rate.toFixed(2), on7: r.on7, on14: r.on14, on28: r.on28, wh: r.wh, cover: r.cover == null ? null : +r.cover.toFixed(1),
      deficit: r.deficit, storeStock: r.storeStock, ret: retBySku.get(`${ck}|${r.size}`) || 0, price: r.price,
    }));
    const deficit = sizes.reduce((a, x) => a + x.deficit, 0);
    const ret = sizes.reduce((a, x) => a + Math.min(x.ret, x.deficit), 0);
    const lossDay = rs.reduce((a, r) => a + (r.wh <= 0 ? r.rate * r.price : 0), 0);
    const loss14 = rs.reduce((a, r) => a + Math.max(0, r.need - Math.max(0, r.wh)) * r.price, 0);
    const nm = names.get(ck) || { name: "", colorName: "" };
    const lineStores = [...new Set(lines.filter((l) => l.style === style && l.color === color).map((l) => l.short))];
    return { style, color, name: nm.name, colorName: nm.colorName, sizes, deficit, ret, covered: ret >= deficit, lossDay: Math.round(lossDay), loss14: Math.round(loss14), stockout: sizes.filter((x) => x.status === "결품").length, stores: lineStores, vmd: vmdSet.has(ck) };
  }).sort((a, b) => b.loss14 - a.loss14);
  // 2026-12-22 소천님: 반품할 매장이 없는 품번·컬러(매장에도 없거나 다 팔리는 중)는 할 게 없으니 안 보여줌 — 숫자도 보이는 것만으로
  const allGroups = groups.length;
  const shown = groups.filter((g) => g.stores.length > 0);
  groups.length = 0;
  groups.push(...shown);

  const byStore = stores.map((s) => {
    const ls = lines.filter((l) => l.storeCode === s.code);
    return { code: s.code, short: s.short, name: s.name, lines: ls.length, qty: ls.reduce((a, l) => a + l.qty, 0), split: ls.filter((l) => l.kind === "분할").reduce((a, l) => a + l.qty, 0), slow: ls.filter((l) => l.kind !== "분할").reduce((a, l) => a + l.qty, 0) };
  }).filter((x) => x.qty > 0).sort((a, b) => b.qty - a.qty);

  const summary2 = {
    riskSkus: groups.reduce((a, g) => a + g.sizes.length, 0),
    stockoutSkus: groups.reduce((a, g) => a + g.stockout, 0),
    riskColors: groups.length,
    hiddenNoStore: allGroups - groups.length,
    lossDay: groups.reduce((a, g) => a + g.lossDay, 0),
    loss14: groups.reduce((a, g) => a + g.loss14, 0),
    deficit: groups.reduce((a, g) => a + g.deficit, 0),
    retQty: lines.reduce((a, l) => a + l.qty, 0),
    retRiskQty: groups.reduce((a, g) => a + g.ret, 0),
    retStores: byStore.length,
    splitQty: lines.filter((l) => l.kind === "분할").reduce((a, l) => a + l.qty, 0),
    slowQty: lines.filter((l) => l.kind !== "분할").reduce((a, l) => a + l.qty, 0),
    rtFirst: rtFirst.length,
  };
  return {
    ok: true,
    date: today,
    rules: R,
    computedAt: stamp(),
    ms: Date.now() - t0,
    asOf: { stock: snap.meta?.uploadedAt || "", wh: wh.meta?.uploadedAt || "", salesFrom: dates[0], salesTo: dates[dates.length - 1], salesDays: sales.archiveDates.length + sales.historyDates.length },
    summary: summary2,
    groups,
    lines: lines.sort((a, b) => a.storeCode.localeCompare(b.storeCode) || a.style.localeCompare(b.style) || a.color.localeCompare(b.color) || sizeSort(a.size, b.size)),
    byStore,
    rtFirst,
    vmdWeek: (vmd as any)?.week || "",
  };
}

// ============================== 저장(스냅샷·확정 지시) ==============================
const SNAP_TAB = "온라인결품_스냅샷";
const SNAP_HEAD = ["기준일", "저장시각", "조각수"];
const ORDER_TAB = "온라인반품_지시";
const ORDER_HEAD = ["지시일", "채널코드", "매장", "스타일", "칼라", "사이즈", "수량", "구분", "사유", "매장재고", "매장4주판매", "온라인일평균", "창고가용", "단가", "저장시각"];
const CH = 45000;

export async function saveStockoutSnapshot(res: any) {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, SNAP_TAB, SNAP_HEAD);
  const cur = ((await getSheetValuesById(id, SNAP_TAB, "A2:Z400").catch(() => [])) || []) as any[][];
  const b64 = zlib.gzipSync(Buffer.from(JSON.stringify(res))).toString("base64");
  const parts: string[] = [];
  for (let i = 0; i < b64.length; i += CH) parts.push(b64.slice(i, i + CH));
  // 최근 30개만 남김(같은 날짜는 바꿈)
  const keep = cur.filter((r) => t(r?.[0]) && t(r?.[0]) !== res.date).sort((a, b) => t(b[0]).localeCompare(t(a[0]))).slice(0, 29);
  await safeReplaceSheetValuesById(id, SNAP_TAB, [SNAP_HEAD, [res.date, stamp(), parts.length, ...parts], ...keep]);
}
export async function readStockoutSnapshot(date?: string) {
  const id = getDbSheetId();
  const cur = ((await getSheetValuesById(id, SNAP_TAB, "A2:Z400").catch(() => [])) || []) as any[][];
  const rows = cur.filter((r) => t(r?.[0])).sort((a, b) => t(b[0]).localeCompare(t(a[0])));
  const r = date ? rows.find((x) => t(x[0]) === date) : rows[0];
  if (!r) return null;
  const k = n(r[2]);
  const json = zlib.gunzipSync(Buffer.from(r.slice(3, 3 + k).join(""), "base64")).toString();
  return { ...JSON.parse(json), savedAt: t(r[1]), list: rows.map((x) => t(x[0])) };
}

/** 확정 기록 — 그 지시일 줄을 통째로 바꿈 */
export async function saveStockoutOrders(date: string, lines: ReturnLine[], meta: Record<string, { rate: number; wh: number }>) {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, ORDER_TAB, ORDER_HEAD);
  const cur = ((await getSheetValuesById(id, ORDER_TAB, "A2:O100000").catch(() => [])) || []) as any[][];
  const keep = cur.filter((r) => t(r?.[0]) && t(r?.[0]) !== date);
  const s = stamp();
  const fresh = lines.filter((l) => l.qty > 0).map((l) => {
    const m = meta[`${l.style}|${l.color}|${l.size}`] || { rate: 0, wh: 0 };
    return [date, l.storeCode, l.storeName, l.style, l.color, l.size, l.qty, l.kind, l.reason, l.stock, l.sales4w, m.rate, m.wh, l.price, s];
  });
  const all = [...keep, ...fresh].sort((a, b) => t(a[0]).localeCompare(t(b[0])));
  await safeReplaceSheetValuesById(id, ORDER_TAB, [ORDER_HEAD, ...all]);
  return { saved: fresh.length, qty: fresh.reduce((a, r) => a + n(r[6]), 0) };
}
export async function readStockoutOrders() {
  const id = getDbSheetId();
  const cur = ((await getSheetValuesById(id, ORDER_TAB, "A2:O100000").catch(() => [])) || []) as any[][];
  return cur.filter((r) => t(r?.[0])).map((r) => ({
    date: t(r[0]), storeCode: t(r[1]), storeName: t(r[2]), style: up(r[3]), color: up(r[4]), size: normSize(r[5]), qty: n(r[6]), kind: t(r[7]), reason: t(r[8]),
    stock: n(r[9]), sales4w: n(r[10]), rate: n(r[11]), wh: n(r[12]), price: n(r[13]),
  }));
}

// ============================== 성과 ==============================
/** 확정 지시일 D마다 D+1~D+14(어제까지):
 *  회수로 만든 온라인 매출 = clamp(온라인 판매 − 지시 때 창고 가용, 0, 그 SKU 반품 수량) × 단가  (창고에 있던 만큼은 반품 없이도 팔렸을 것)
 *  매장 포기 = clamp(매장 기대 판매(4주 판매/28 × 일수) − 남긴 재고, 0, 반품 수량) × 단가 */
// ============================== ERP 반품 실적 대조(2026-12-22) ==============================
// 반품지시 화면(FSSPRO0020)은 팀이 안 써서(90일 0건) — ERP 반품현황(매장 → 창고, PC fetch-ship-return.js)의 같은 매장·SKU 반품을
// 지시일부터 RETURN_WINDOW일 안에서 찾아 "실제로 들어온 수량"(지시 수량까지)으로 셈. 반품 기록이 없는 오래된 날은 null(모름).
export const RETURN_WINDOW = 10;
export async function attachActualReturns<T extends { storeCode: string; style: string; color: string; size: string; qty: number }>(date: string, lines: T[]) {
  const { readMoves } = await import("@/lib/shipReturn");
  const end = addDays(date, RETURN_WINDOW);
  const mv = await readMoves("반품", date, end).catch(() => ({ rows: [] as any[], dates: [] as string[], savedAt: "" }));
  if (!mv.dates.length) return { lines: lines.map((l) => ({ ...l, returned: null as number | null })), covered: false, savedAt: "" };
  const pool = new Map<string, number>();
  for (const m of mv.rows) { const k = `${m.shopCd}|${m.style}|${m.color}|${m.size}`; pool.set(k, (pool.get(k) || 0) + m.qty); }
  const out = lines.map((l) => {
    const k = `${l.storeCode}|${l.style}|${l.color}|${normSize(l.size)}`;
    const have = pool.get(k) || 0;
    const take = Math.min(have, l.qty);
    pool.set(k, have - take);
    return { ...l, returned: take };
  });
  return { lines: out, covered: true, savedAt: mv.savedAt, lastDate: mv.dates[mv.dates.length - 1] };
}

/** 성과에 셀 반품: 확정 기록한 날 + (확정 기록이 없는) 월·목 자동 계산일. 반품 실적이 있으면 실제 들어온 수량으로 바꿈. */
async function ordersWithActual(from?: string, to?: string) {
  const confirmed = (await readStockoutOrders()).filter((o) => (!from || o.date >= from) && (!to || o.date <= to));
  const byDate = new Map<string, any[]>();
  for (const o of confirmed) (byDate.get(o.date) || byDate.set(o.date, []).get(o.date)!).push({ ...o, source: "확정" });
  // 월·목 자동 계산 저장본(확정 기록 없는 날만)
  const id = getDbSheetId();
  const snapRows = ((await getSheetValuesById(id, SNAP_TAB, "A2:A400").catch(() => [])) || []) as any[][];
  for (const r of snapRows) {
    const d = t(r?.[0]);
    if (!d || byDate.has(d) || (from && d < from) || (to && d > to)) continue;
    const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
    if (dow !== 1 && dow !== 4) continue;
    const snap = await readStockoutSnapshot(d).catch(() => null);
    if (!snap) continue;
    const meta: Record<string, { rate: number; wh: number }> = {};
    for (const g of snap.groups || []) for (const z of g.sizes || []) meta[`${g.style}|${g.color}|${z.size}`] = { rate: z.rate, wh: z.wh };
    byDate.set(d, (snap.lines || []).map((l: any) => ({ date: d, storeCode: l.storeCode, storeName: l.storeName, style: l.style, color: l.color, size: l.size, qty: l.qty, kind: l.kind, reason: l.reason, stock: l.stock, sales4w: l.sales4w, rate: meta[`${l.style}|${l.color}|${l.size}`]?.rate || 0, wh: meta[`${l.style}|${l.color}|${l.size}`]?.wh || 0, price: l.price, source: "자동" })));
  }
  const all: any[] = [];
  const dateInfo: Record<string, { source: string; covered: boolean; instructed: number; returned: number | null }> = {};
  for (const [d, os] of byDate) {
    const a = await attachActualReturns(d, os);
    const instructed = os.reduce((x: number, o: any) => x + o.qty, 0);
    if (a.covered) {
      const ret = a.lines.reduce((x: number, o: any) => x + (o.returned || 0), 0);
      dateInfo[d] = { source: os[0].source, covered: true, instructed, returned: ret };
      // 자동 계산일은 실제로 반품이 하나도 없으면 "안 낸 지시"로 보고 뺌
      if (os[0].source === "자동" && ret === 0) continue;
      for (const o of a.lines) if ((o.returned || 0) > 0) all.push({ ...o, instructed: o.qty, qty: o.returned });
    } else {
      dateInfo[d] = { source: os[0].source, covered: false, instructed, returned: null };
      if (os[0].source === "확정") for (const o of os) all.push({ ...o, instructed: o.qty });
    }
  }
  return { orders: all, dateInfo, total: confirmed.length };
}

export async function stockoutPerformance(from?: string, to?: string, evalDays = 14) {
  const ow = await ordersWithActual(from, to);
  const all = { length: ow.total };
  const orders = ow.orders;
  const yesterday = addDays(kstToday(), -1);
  if (!orders.length) return { ok: true, evalDays, orders: 0, rows: [], summary: null, totalOrders: all.length, dateInfo: ow.dateInfo };
  const dset = new Set<string>();
  for (const d of new Set(orders.map((o) => o.date))) for (let i = 1; i <= evalDays; i++) { const x = addDays(d, i); if (x <= yesterday) dset.add(x); }
  const dates = [...dset].sort();
  const sales = dates.length ? await readOfflineSalesRows(dates, { online: true, maxGap: 60 }) : { rows: [], onlineRows: [] as any[] };
  const onl = new Map<string, Map<string, { q: number; a: number }>>(); // sku → date → q
  for (const r of (sales as any).onlineRows || []) {
    const k = `${up(r.styleCode)}|${up(r.colorCode)}|${normSize(r.size)}`;
    const m = onl.get(k) || onl.set(k, new Map()).get(k)!;
    const c = m.get(r.date) || { q: 0, a: 0 };
    c.q += Number(r.qty) || 0; c.a += Number(r.amount) || 0;
    m.set(r.date, c);
  }
  const byDate = new Map<string, typeof orders>();
  for (const o of orders) (byDate.get(o.date) || byDate.set(o.date, []).get(o.date)!).push(o);
  const rows: any[] = [];
  let gain = 0, forgone = 0, retQty = 0, gainQty = 0, inProgress = 0;
  for (const [d, os] of [...byDate.entries()].sort()) {
    const win: string[] = [];
    for (let i = 1; i <= evalDays; i++) { const x = addDays(d, i); if (x <= yesterday) win.push(x); }
    const done = win.length >= evalDays;
    if (!done) inProgress++;
    const skuQty = new Map<string, { q: number; wh: number; price: number; style: string; color: string; size: string; stores: string[] }>();
    let dForgone = 0;
    for (const o of os) {
      const k = `${o.style}|${o.color}|${o.size}`;
      const e = skuQty.get(k) || { q: 0, wh: o.wh, price: o.price, style: o.style, color: o.color, size: o.size, stores: [] };
      e.q += o.qty; e.stores.push(o.storeName);
      skuQty.set(k, e);
      const left = Math.max(0, o.stock - o.qty);
      const exp = (o.sales4w / 28) * win.length;
      dForgone += Math.min(o.qty, Math.max(0, exp - left)) * o.price;
      retQty += o.qty;
    }
    let dGain = 0, dGainQty = 0, dOnline = 0;
    for (const [k, e] of skuQty) {
      const m = onl.get(k);
      let q = 0, a = 0;
      for (const x of win) { const c = m?.get(x); if (c) { q += c.q; a += c.a; } }
      dOnline += q;
      const g = Math.min(e.q, Math.max(0, q - Math.max(0, e.wh)));
      const price = q > 0 && a > 0 ? a / q : e.price;
      dGain += g * price; dGainQty += g;
    }
    gain += dGain; gainQty += dGainQty; forgone += dForgone;
    rows.push({ date: d, source: ow.dateInfo[d]?.source || "", instructed: ow.dateInfo[d]?.instructed ?? null, actualReturned: ow.dateInfo[d]?.returned ?? null, done, days: win.length, lines: os.length, skus: skuQty.size, retQty: os.reduce((a, o) => a + o.qty, 0), onlineQty: dOnline, gainQty: dGainQty, gainAmt: Math.round(dGain), forgoneAmt: Math.round(dForgone), net: Math.round(dGain - dForgone) });
  }
  return {
    ok: true, evalDays, orders: orders.length, totalOrders: all.length, rows, dateInfo: ow.dateInfo,
    summary: { dates: rows.length, inProgress, retQty, gainQty, gainAmt: Math.round(gain), forgoneAmt: Math.round(forgone), net: Math.round(gain - forgone), useRate: retQty ? gainQty / retQty : null },
  };
}
