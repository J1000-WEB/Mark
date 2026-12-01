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

const TAB = "VMD_착장지시";
export const SLOTS = ["메인1", "메인2", "서브1", "서브2"] as const;
export type SlotName = (typeof SLOTS)[number];
export type OutfitItem = { style: string; color: string; colorName?: string; name?: string };
export type OutfitDoc = { week: string; slots: Record<string, OutfitItem[]>; memo?: string; savedAt?: string };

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

/** 품번 여러 개 한 번에 조회(시트는 한 번만 읽음) */
export async function lookupStyles(styleInputs: string[]) {
  const [snap, wh] = await Promise.all([readStoreStockSnapshot(), readWarehouseStockSnapshot()]);
  const styles = [...new Set(styleInputs.map(up).filter(Boolean))];
  return { items: styles.map((st) => buildLookup(st, snap, wh)), stockAsOf: snap.meta?.uploadedAt || "", whAsOf: wh.meta?.uploadedAt || "" };
}

/** 품번 하나 → 컬러별 매장·사이즈 재고 + 창고 가용(오프) */
function buildLookup(style: string, snap: Awaited<ReturnType<typeof readStoreStockSnapshot>>, wh: Awaited<ReturnType<typeof readWarehouseStockSnapshot>>) {
  const allStores = [...new Set(snap.rows.map((r) => r.storeName))].sort((a, b) => a.localeCompare(b, "ko"));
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
      const stores = allStores.map((name) => {
        const m = c.stock.get(name) || {};
        const missing = target.filter((s) => !(m[s] > 0));
        return {
          name,
          sizes: Object.fromEntries(sizes.map((s) => [s, m[s] || 0])),
          total: sizes.reduce((a, s) => a + (m[s] || 0), 0),
          missing, // 착장 사이즈 중 없는 것
          canFill: missing.filter((s) => (c.wh[s] || 0) > 0), // 그중 창고에서 넣을 수 있는 것
        };
      });
      // 착장 사이즈 빠진 매장 먼저, 그 안에선 빠진 사이즈 많은 순 → 매장 재고 적은 순
      stores.sort((a, b) => (b.missing.length ? 1 : 0) - (a.missing.length ? 1 : 0) || b.missing.length - a.missing.length || a.total - b.total || a.name.localeCompare(b.name, "ko"));
      return {
        color: c.color,
        colorName: c.colorName,
        sizes,
        target,
        wh: Object.fromEntries(sizes.map((s) => [s, c.wh[s] || 0])),
        storeTotal: stores.reduce((a, s) => a + s.total, 0),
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
      out.push({ week: t(r?.[0]), savedAt: t(r?.[1]), slots: j.slots || {}, memo: j.memo || "" });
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
  for (const s of SLOTS) clean[s] = (doc.slots?.[s] || []).filter((i) => i?.style && i?.color).map((i) => ({ style: up(i.style), color: up(i.color), colorName: t(i.colorName), name: t(i.name) }));
  const id = getDbSheetId();
  const rows = await readAll();
  const idx = rows.findIndex((r) => t(r?.[0]) === week);
  const stamp = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
  const values = [[week, stamp, JSON.stringify({ slots: clean, memo: t(doc.memo) })]];
  const sheets = await getSheetsClient();
  const range = idx >= 0 ? `'${TAB}'!A${idx + 2}:C${idx + 2}` : `'${TAB}'!A${rows.length + 2}:C${rows.length + 2}`;
  await sheets.spreadsheets.values.update({ spreadsheetId: id, range, valueInputOption: "RAW", requestBody: { values } });
  return { week, savedAt: stamp };
}

/** 저장된 착장 품번·컬러의 주별 오프라인 판매(지시 주 −2 ~ +3주, 어제까지) */
export async function outfitTrend(weekInput: string) {
  const week = mondayOf(weekInput);
  const doc = await readOutfit(week);
  if (!doc) return { week, weeks: [], items: [] };
  const yest = addDays(kstToday(), -1);
  const weeks = [-2, -1, 0, 1, 2, 3].map((k) => addDays(week, k * 7)).filter((w) => w <= yest);
  const dates: string[] = [];
  for (const w of weeks) for (let i = 0; i < 7; i++) {
    const d = addDays(w, i);
    if (d <= yest) dates.push(d);
  }
  const keys = new Map<string, { slot: string; style: string; color: string; colorName?: string; name?: string }>();
  for (const s of SLOTS) for (const it of doc.slots[s] || []) keys.set(`${s}|${it.style}|${it.color}`, { slot: s, ...it });
  const want = new Set([...keys.values()].map((k) => `${k.style}|${k.color}`));
  const agg = new Map<string, { qty: number; amount: number }[]>();
  const daysPerWeek = weeks.map(() => new Set<string>());
  if (dates.length && want.size) {
    const master = await loadChannelMaster().catch(() => new Map());
    const { rows } = await readOfflineSalesRows(dates, { maxGap: 400 });
    const ex = new Map<string, boolean>();
    for (const r of rows) {
      const wi = weeks.findIndex((w) => r.date >= w && r.date <= addDays(w, 6));
      if (wi < 0) continue;
      daysPerWeek[wi].add(r.date);
      const k = `${up(r.styleCode)}|${up(r.colorCode)}`;
      if (!want.has(k)) continue;
      let e = ex.get(r.storeName);
      if (e === undefined) ex.set(r.storeName, (e = isPromoExcludedStore(r.storeName, master as any)));
      if (e) continue;
      const arr = agg.get(k) || weeks.map(() => ({ qty: 0, amount: 0 }));
      arr[wi].qty += r.qty;
      arr[wi].amount += r.amount;
      agg.set(k, arr);
    }
  }
  const items = [...keys.values()].map((k) => ({ ...k, byWeek: agg.get(`${k.style}|${k.color}`) || weeks.map(() => ({ qty: 0, amount: 0 })) }));
  return { week, weeks: weeks.map((w, i) => ({ start: w, rel: Math.round((Date.parse(w) - Date.parse(week)) / (7 * 864e5)), days: daysPerWeek[i].size })), items };
}
