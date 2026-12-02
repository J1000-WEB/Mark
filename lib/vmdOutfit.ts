// MARK 2026-12-01 소천님: VMD 탭 — 주차별 VMD 착장 지시(메인1·메인2·서브1·서브2, 슬롯마다 코디 한 벌 = 여러 품번+컬러)
//  ① 품번 조회: 상품 이미지 + 매장별 사이즈 재고(PIP 매장별_재고_스냅샷) + 창고 가용(오프)(물류가용재고_스냅샷)
//     착장은 S·M으로 하니 S 또는 M이 0인 매장을 위로, 창고에 그 사이즈가 있으면 "투입가능"
//  ② 주차를 골라 저장(MARK_DB "VMD_착장지시": A 주차(월요일) · B 저장시각 · C JSON)
//  ③ 저장한 착장 품번·컬러의 주별 오프라인 판매 추이(지시 주 −2주 ~ +3주, PIP 보관 시트 1순위)
import { readStoreStockSnapshot, readWarehouseStockSnapshot } from "@/lib/dataBuilder";
import { getDbSheetId, ensureSheetExistsById, getSheetValuesById, getSheetsClient } from "@/lib/googleSheets";
import { readOfflineSalesRows } from "@/lib/salesSource";
import { isPromoExcludedStore } from "@/lib/promoReport";
import { loadChannelMaster } from "@/lib/channelMaster";
import { normStoreKey, readShipRtConfig } from "@/lib/shipRtCompute";

const TAB = "VMD_착장지시";
// 2026-12-02 소천님: 칸 = M1·M2·S1 + 여MQ1~3·남MQ1~3(마네킹), 칸은 더 늘릴 수 있음(메인·서브 = 예전 이름, 읽기만)
export const SLOTS = ["M1", "M2", "S1", "여MQ1", "여MQ2", "여MQ3", "남MQ1", "남MQ2", "남MQ3"] as const;
const SLOT_RE = /^(M|S|여MQ|남MQ|메인|서브)\d{1,2}$/;
export function slotOrder(keys: string[]) {
  const n = (k: string) => ({ M: 0, 메인: 0, S: 100, 서브: 100, 여MQ: 200, 남MQ: 300 } as Record<string, number>)[k.replace(/\d+$/, "")] + (parseInt(k.replace(/\D/g, ""), 10) || 0);
  return [...new Set(keys)].filter((k) => SLOT_RE.test(k)).sort((a, b) => n(a) - n(b));
}
export type SlotName = (typeof SLOTS)[number];
// 2026-12-02 소천님: VMD 가이드 PPT 자동 작성용 — 상품 태그(필수/코디/예시, 마네킹은 TOP/IN), 칸 소제목·컬러칩·하단 문구, 매장·적용기간
export type OutfitItem = { style: string; color: string; colorName?: string; name?: string; tag?: string; pic?: string }; // pic = PPT에 넣을 사진(직접 고른 것, 없으면 자동)
export type SlotInfo = { title?: string; chips?: string[]; note?: string };
export type OutfitMeta = { store?: string; period?: string };
export type OutfitDoc = { week: string; slots: Record<string, OutfitItem[]>; slotInfo?: Record<string, SlotInfo>; meta?: OutfitMeta; memo?: string; savedAt?: string };
export const ITEM_TAGS = ["필수", "코디", "예시", "TOP", "IN"];

const t = (v: any) => String(v ?? "").trim();
const up = (v: any) => t(v).toUpperCase();
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
function addDays(d: string, n: number) {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
export function mondayOf(d: string) {
  return addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
}

const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "F", "FR", "FREE", "OS"];
export function sortSizes(sizes: string[]) {
  return [...new Set(sizes)].sort((a, b) => {
    const ia = SIZE_ORDER.indexOf(a.toUpperCase());
    const ib = SIZE_ORDER.indexOf(b.toUpperCase());
    if (ia >= 0 && ib >= 0) return ia - ib;
    if (ia >= 0) return -1;
    if (ib >= 0) return 1;
    const na = Number(a), nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return a.localeCompare(b);
  });
}
/** 착장 사이즈 — S·M이 있으면 S·M, 없으면(FREE·숫자 사이즈) 가장 작은 두 사이즈 */
export function outfitSizes(sizes: string[]) {
  const s = sortSizes(sizes);
  const sm = s.filter((x) => ["S", "M"].includes(x.toUpperCase()));
  return sm.length ? sm : s.slice(0, 2);
}

// MARK 2026-12-01 소천님: 착장(디피)하면 팔아야 하니 재고가 넉넉한지도 — 최근 2주 오프라인 판매로 "디피 후 판매 여유" 판정
export const SALES_DAYS = 14;
/** 판정 기준(화면에도 그대로 보여줌) */
// 2026-12-02 소천님: 착장은 보통 2주 유지 → 3주치 있으면 넉넉, 2~3주 빠듯, 2주 미만 부족
export const STOCK_RULE = { goodWeeks: 3, okWeeks: 2, minPerStore: 2, goodPerStoreNoSale: 5 };

type SalesAgg = { byStore: Map<string, number>; bySize: Map<string, number>; total: number };

async function readRecentSales(styles: Set<string>, storeNames: string[]) {
  const yest = addDays(kstToday(), -1);
  const dates = Array.from({ length: SALES_DAYS }, (_, i) => addDays(yest, -i)).reverse();
  const [{ rows }, cfg, master] = await Promise.all([
    cachedSales(dates),
    readShipRtConfig().catch(() => null),
    loadChannelMaster().catch(() => new Map()),
  ]);
  // 판매 줄 매장 → 재고 스냅샷 매장 이름(채널코드 1순위 → 이름 정규화)
  const snapByKey = new Map(storeNames.map((n) => [normStoreKey(n), n]));
  const nameByCode = new Map<string, string>((cfg?.config.stores || []).map((s: any) => [String(s.code), String(s.name)]));
  const toSnap = (r: { channelCode?: string; storeName: string }) => {
    const n = r.channelCode ? nameByCode.get(String(r.channelCode)) : undefined;
    return (n && snapByKey.get(normStoreKey(n))) || snapByKey.get(normStoreKey(r.storeName)) || "";
  };
  const ex = new Map<string, boolean>();
  const out = new Map<string, SalesAgg>(); // 품번|컬러
  const days = new Set<string>();
  for (const r of rows) {
    days.add(r.date);
    const st = up(r.styleCode);
    if (!styles.has(st)) continue;
    let e = ex.get(r.storeName);
    if (e === undefined) ex.set(r.storeName, (e = isPromoExcludedStore(r.storeName, master as any) || isVmdExcluded(r.storeName)));
    if (e) continue;
    const k = `${st}|${up(r.colorCode)}`;
    let a = out.get(k);
    if (!a) out.set(k, (a = { byStore: new Map(), bySize: new Map(), total: 0 }));
    a.total += r.qty;
    const z = t(r.size);
    a.bySize.set(z, (a.bySize.get(z) || 0) + r.qty);
    const sn = toSnap(r);
    if (sn) a.byStore.set(sn, (a.byStore.get(sn) || 0) + r.qty);
  }
  return { sales: out, from: dates[0], to: yest, days: days.size };
}

export const isVmdExcluded = (storeName: string) => /용인/.test(storeName);

// 판매 읽기는 보관 시트라 30초 넘게 걸림 → 같은 날짜 묶음은 10분 동안 다시 안 읽음(서버 메모리)
const salesCache = new Map<string, { at: number; p: ReturnType<typeof readOfflineSalesRows> }>();
function cachedSales(dates: string[]) {
  const k = dates.join(",");
  const hit = salesCache.get(k);
  if (hit && Date.now() - hit.at < 10 * 60 * 1000) return hit.p;
  const p = readOfflineSalesRows(dates, { maxGap: 400 });
  p.catch(() => salesCache.delete(k));
  salesCache.set(k, { at: Date.now(), p });
  if (salesCache.size > 6) salesCache.delete(salesCache.keys().next().value as string);
  return p;
}

/** 품번 여러 개 한 번에 조회(시트는 한 번만 읽음) */
export async function lookupStyles(styleInputs: string[]) {
  const styles = [...new Set(styleInputs.map(up).filter(Boolean))];
  const [snap, wh] = await Promise.all([readStoreStockSnapshot(), readWarehouseStockSnapshot()]);
  const storeNames = [...new Set(snap.rows.map((r) => r.storeName))];
  const recent = await readRecentSales(new Set(styles), storeNames).catch(() => null);
  return {
    items: styles.map((st) => buildLookup(st, snap, wh, recent?.sales || new Map())),
    stockAsOf: snap.meta?.uploadedAt || "",
    whAsOf: wh.meta?.uploadedAt || "",
    sales: recent ? { from: recent.from, to: recent.to, days: recent.days } : null,
    rule: STOCK_RULE,
  };
}

/** 디피 후 판매 여유 판정: 매장마다 착장 사이즈 1장씩 디피로 빼고 남는 재고(매장+창고)로 몇 주 팔 수 있는지 */
function stockVerdict(sellable: number, weekly: number, storeCount: number) {
  const perStore = storeCount ? sellable / storeCount : 0;
  const weeks = weekly > 0 ? sellable / weekly : null;
  let level: "good" | "ok" | "low";
  if (perStore < STOCK_RULE.minPerStore) level = "low";
  else if (weeks == null) level = perStore >= STOCK_RULE.goodPerStoreNoSale ? "good" : "ok";
  else level = weeks >= STOCK_RULE.goodWeeks ? "good" : weeks >= STOCK_RULE.okWeeks ? "ok" : "low";
  return { level, weeks: weeks == null ? null : Math.round(weeks * 10) / 10, perStore: Math.round(perStore * 10) / 10 };
}

/** 품번 하나 → 컬러별 매장·사이즈 재고 + 창고 가용(오프) */
function buildLookup(style: string, snap: Awaited<ReturnType<typeof readStoreStockSnapshot>>, wh: Awaited<ReturnType<typeof readWarehouseStockSnapshot>>, sales: Map<string, SalesAgg>) {
  // 2026-12-02 소천님: 팩토리아울렛 용인점은 마네킹·디피 없는 이월 매장이라 VMD에서 뺌(재고·디피분·판매 모두)
  const allStores = [...new Set(snap.rows.map((r) => r.storeName))].filter((n) => !isVmdExcluded(n)).sort((a, b) => a.localeCompare(b, "ko"));
  const colors = new Map<string, { color: string; colorName: string; productName: string; sizes: Set<string>; stock: Map<string, Record<string, number>>; wh: Record<string, number> }>();
  const get = (c: string) => {
    let o = colors.get(c);
    if (!o) colors.set(c, (o = { color: c, colorName: "", productName: "", sizes: new Set(), stock: new Map(), wh: {} }));
    return o;
  };
  for (const r of snap.rows) {
    if (up(r.styleCode) !== style) continue;
    const o = get(up(r.color));
    if (r.colorName && !o.colorName) o.colorName = r.colorName;
    if (r.productName && !o.productName) o.productName = r.productName;
    o.sizes.add(t(r.size));
    const m = o.stock.get(r.storeName) || {};
    m[t(r.size)] = (m[t(r.size)] || 0) + (r.stock || 0);
    o.stock.set(r.storeName, m);
  }
  for (const r of wh.rows) {
    if (up(r.styleCode) !== style) continue;
    const o = get(up(r.color));
    o.sizes.add(t(r.size));
    o.wh[t(r.size)] = (o.wh[t(r.size)] || 0) + (r.offlineStock || 0);
  }
  const productName = [...colors.values()].find((c) => c.productName)?.productName || "";
  const out = [...colors.values()]
    .map((c) => {
      const sizes = sortSizes([...c.sizes]);
      const target = outfitSizes(sizes);
      const sa = sales.get(`${style}|${c.color}`);
      const stores = allStores.map((name) => {
        const m = c.stock.get(name) || {};
        const missing = target.filter((s) => !(m[s] > 0));
        const total = sizes.reduce((a, s) => a + (m[s] || 0), 0);
        const sold = sa?.byStore.get(name) || 0; // 최근 2주
        const sellable = Math.max(0, total - target.filter((s) => m[s] > 0).length); // 디피 1장씩 빼고
        return {
          name,
          sizes: Object.fromEntries(sizes.map((s) => [s, m[s] || 0])),
          total,
          missing, // 착장 사이즈 중 없는 것
          canFill: missing.filter((s) => (c.wh[s] || 0) > 0), // 그중 창고에서 넣을 수 있는 것
          sold,
          sellable,
          weeks: sold > 0 ? Math.round((sellable / (sold / (SALES_DAYS / 7))) * 10) / 10 : null,
          thin: sellable < 3, // 디피 빼면 팔 재고가 3장 미만
        };
      });
      // 착장 사이즈 빠진 매장 먼저, 그 안에선 빠진 사이즈 많은 순 → 매장 재고 적은 순
      stores.sort((a, b) => (b.missing.length ? 1 : 0) - (a.missing.length ? 1 : 0) || b.missing.length - a.missing.length || a.total - b.total || a.name.localeCompare(b.name, "ko"));
      const storeTotal = stores.reduce((a, s) => a + s.total, 0);
      const whTotal = sizes.reduce((a, s) => a + (c.wh[s] || 0), 0);
      const sold = sa?.total || 0;
      const weekly = sold / (SALES_DAYS / 7);
      const dpQty = allStores.length * target.length; // 매장마다 착장 사이즈 1장씩 디피
      const sellable = Math.max(0, storeTotal + whTotal - dpQty);
      const soldBySize = Object.fromEntries(sizes.map((s) => [s, sa?.bySize.get(s) || 0]));
      return {
        color: c.color,
        colorName: c.colorName,
        sizes,
        target,
        wh: Object.fromEntries(sizes.map((s) => [s, c.wh[s] || 0])),
        whTotal,
        sold, // 최근 2주 오프라인 판매
        soldBySize,
        weekly: Math.round(weekly * 10) / 10,
        dpQty,
        sellable,
        verdict: stockVerdict(sellable, weekly, allStores.length),
        // 착장 사이즈별 (매장+창고) ÷ 주판매
        targetWeeks: Object.fromEntries(target.map((s) => {
          const tot = stores.reduce((a, r) => a + (r.sizes[s] || 0), 0) + (c.wh[s] || 0);
          const w = (soldBySize[s] || 0) / (SALES_DAYS / 7);
          return [s, { stock: tot, weeks: w > 0 ? Math.round((tot / w) * 10) / 10 : null }];
        })),
        thinStores: stores.filter((s) => s.thin).length,
        storeTotal,
        missingStores: stores.filter((s) => s.missing.length).length,
        stores,
      };
    })
    .filter((c) => c.storeTotal > 0 || Object.values(c.wh).some((v) => v > 0))
    .sort((a, b) => b.storeTotal - a.storeTotal);
  return { style, productName, colors: out, storeCount: allStores.length };
}

// ── 저장 ──
async function readAll(): Promise<any[][]> {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, TAB, ["주차(월요일)", "저장시각", "착장(JSON)"]);
  return (await getSheetValuesById(id, TAB, "A2:C2000").catch(() => [])) as any[][];
}
export async function listOutfits(): Promise<OutfitDoc[]> {
  const rows = await readAll();
  const out: OutfitDoc[] = [];
  for (const r of rows) {
    try {
      const j = JSON.parse(t(r?.[2]) || "{}");
      out.push({ week: t(r?.[0]), savedAt: t(r?.[1]), slots: j.slots || {}, slotInfo: j.slotInfo || {}, meta: j.meta || {}, memo: j.memo || "" });
    } catch {}
  }
  return out.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d.week)).sort((a, b) => b.week.localeCompare(a.week));
}
export async function readOutfit(week: string): Promise<OutfitDoc | null> {
  return (await listOutfits()).find((d) => d.week === week) || null;
}
export async function saveOutfit(doc: OutfitDoc) {
  const week = mondayOf(doc.week);
  const clean: Record<string, OutfitItem[]> = {};
  for (const s of slotOrder([...SLOTS, ...Object.keys(doc.slots || {})])) clean[s] = (doc.slots?.[s] || []).filter((i) => i?.style && i?.color).map((i) => ({ style: up(i.style), color: up(i.color), colorName: t(i.colorName), name: t(i.name), tag: ITEM_TAGS.includes(t(i.tag)) ? t(i.tag) : "", ...(/^https:\/\/[^\s]{10,400}$/.test(t(i.pic)) ? { pic: t(i.pic) } : {}) }));
  const slotInfo: Record<string, SlotInfo> = {};
  for (const s of Object.keys(clean)) {
    const si = doc.slotInfo?.[s];
    if (!si) continue;
    const chips = (si.chips || []).map((c) => up(c).replace(/^#/, "")).filter((c) => /^[0-9A-F]{6}$/.test(c)).slice(0, 8);
    if (t(si.title) || chips.length || t(si.note)) slotInfo[s] = { title: t(si.title), chips, note: t(si.note) };
  }
  const meta: OutfitMeta = { store: t(doc.meta?.store), period: t(doc.meta?.period) };
  const id = getDbSheetId();
  const rows = await readAll();
  const idx = rows.findIndex((r) => t(r?.[0]) === week);
  const stamp = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
  const values = [[week, stamp, JSON.stringify({ slots: clean, slotInfo, meta, memo: t(doc.memo) })]];
  const sheets = await getSheetsClient();
  const range = idx >= 0 ? `'${TAB}'!A${idx + 2}:C${idx + 2}` : `'${TAB}'!A${rows.length + 2}:C${rows.length + 2}`;
  await sheets.spreadsheets.values.update({ spreadsheetId: id, range, valueInputOption: "RAW", requestBody: { values } });
  return { week, savedAt: stamp };
}

/** 저장된 착장 품번·컬러의 주별 오프라인 판매(지시 주 −2 ~ +3주, 어제까지) */
/** offsets: 지시 주 기준 몇 주(0 = 지시 주). 성과 탭은 [0,1,2] — 지시하면 다음 주부터 반영(소천님 2026-12-02) */
export async function outfitTrend(weekInput: string, offsets: number[] = [-2, -1, 0, 1, 2, 3], keepFuture = false) {
  const week = mondayOf(weekInput);
  const doc = await readOutfit(week);
  if (!doc) return { week, weeks: [], items: [], memo: "", savedAt: "" };
  const yest = addDays(kstToday(), -1);
  const weeks = offsets.map((k) => addDays(week, k * 7)).filter((w) => keepFuture || w <= yest);
  const dates: string[] = [];
  for (const w of weeks) for (let i = 0; i < 7; i++) {
    const d = addDays(w, i);
    if (d <= yest) dates.push(d);
  }
  const keys = new Map<string, { slot: string; style: string; color: string; colorName?: string; name?: string }>();
  for (const s of slotOrder(Object.keys(doc.slots || {}))) for (const it of doc.slots[s] || []) keys.set(`${s}|${it.style}|${it.color}`, { slot: s, ...it });
  const want = new Set([...keys.values()].map((k) => `${k.style}|${k.color}`));
  const agg = new Map<string, { qty: number; amount: number }[]>();
  const daysPerWeek = weeks.map(() => new Set<string>());
  if (dates.length && want.size) {
    const master = await loadChannelMaster().catch(() => new Map());
    const { rows } = await cachedSales(dates);
    const ex = new Map<string, boolean>();
    for (const r of rows) {
      const wi = weeks.findIndex((w) => r.date >= w && r.date <= addDays(w, 6));
      if (wi < 0) continue;
      daysPerWeek[wi].add(r.date);
      const k = `${up(r.styleCode)}|${up(r.colorCode)}`;
      if (!want.has(k)) continue;
      let e = ex.get(r.storeName);
      if (e === undefined) ex.set(r.storeName, (e = isPromoExcludedStore(r.storeName, master as any) || isVmdExcluded(r.storeName)));
      if (e) continue;
      const arr = agg.get(k) || weeks.map(() => ({ qty: 0, amount: 0 }));
      arr[wi].qty += r.qty;
      arr[wi].amount += r.amount;
      agg.set(k, arr);
    }
  }
  const items = [...keys.values()].map((k) => ({ ...k, byWeek: agg.get(`${k.style}|${k.color}`) || weeks.map(() => ({ qty: 0, amount: 0 })) }));
  return { week, memo: doc.memo || "", savedAt: doc.savedAt || "", weeks: weeks.map((w, i) => ({ start: w, rel: Math.round((Date.parse(w) - Date.parse(week)) / (7 * 864e5)), days: daysPerWeek[i].size })), items };
}
