// MARK 2026-12-21 소천님: 주간데이터 "사이즈별" — 품번 또는 IMC 프로모션으로 찾아서 사이즈별 주간 판매·재고·결품 상황.
// 판매 = 오프라인 실판매(PIP 보관 1순위, 매장주문/반품 제외 = 주간데이터와 같은 범위) 4주(주간·2주전·3주전·4주전) + 온라인(참고, 주간·2주전).
// 재고 = 매장별_재고_스냅샷(PIP 매장 재고, 주간데이터 23개 매장) + 물류가용재고_스냅샷(창고 가용).
// 결품 = 그 컬러를 "취급"하는 매장(그 컬러 어느 사이즈든 재고가 있거나 최근 4주 판매가 있음) 중 이 사이즈 재고 0 이하.
// 결품율 = 결품 매장 수 ÷ 취급 매장 수(사이즈), 컬러·품번 합계는 (결품 칸 수 ÷ 취급 매장 × 사이즈 칸 수).
import { readOfflineSalesRows } from "@/lib/salesSource";
import { readStoreStockSnapshot, readWarehouseStockSnapshot, readSalesSummarySnapshot, normalizeStoreKey } from "@/lib/dataBuilder";
import { loadChannelMaster } from "@/lib/channelMaster";
import { isPromoExcludedStore } from "@/lib/promoReport";
import { readPromoItems } from "@/lib/promoGroups";
import { WEEKLY_STORES } from "@/lib/weeklyProductReport";

const t = (v: any) => String(v ?? "").trim();
const up = (v: any) => t(v).toUpperCase();
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "F", "FREE", "OS"];
export function sizeSort(a: string, b: string) {
  const ia = SIZE_ORDER.indexOf(a.toUpperCase()), ib = SIZE_ORDER.indexOf(b.toUpperCase());
  if (ia >= 0 && ib >= 0) return ia - ib;
  if (ia >= 0) return -1;
  if (ib >= 0) return 1;
  return a.localeCompare(b, "en", { numeric: true });
}
const normSize = (s: any) => up(s).replace(/^0+(?=[A-Z0-9])/, "");

export async function computeWeeklySizeReport(opts: { weekStart: string; styles?: string[]; group?: string }) {
  const weekStart = opts.weekStart;
  // 대상 품번(·컬러): 직접 입력 또는 IMC 프로모션
  const target = new Map<string, string>(); // 품번 → 출고 컬러 제한("" = 전부)
  if (opts.group) {
    const items = await readPromoItems();
    for (const i of items) {
      if (i.group !== opts.group) continue;
      const m = t(i.shipped).match(/^([A-Z0-9]{2,3})\s*만$/i);
      target.set(up(i.style), m ? up(m[1]) : "");
    }
  }
  for (const s of opts.styles || []) if (up(s)) target.set(up(s), target.get(up(s)) || "");
  if (!target.size) throw new Error("품번 또는 IMC 프로모션을 골라 주세요.");
  if (target.size > 80) throw new Error(`품번이 너무 많아요(${target.size}개) — 80개 이하로 골라 주세요.`);
  // 앞자리만 넣어도 찾게: 정확히 같은 품번이 없으면 그 글자로 시작하는 품번
  const matchStyle = (st: string) => target.has(st) || [...target.keys()].some((k) => k.length >= 5 && st.startsWith(k));
  const colorOk = (st: string, co: string) => {
    const only = target.get(st);
    return !only || only === co;
  };

  const weeks = [0, 1, 2, 3].map((i) => addDays(weekStart, -7 * i));
  const dates = weeks.flatMap((w) => [0, 1, 2, 3, 4, 5, 6].map((d) => addDays(w, d))).filter((d) => d < kstToday());
  const weekIdx = new Map<string, number>();
  weeks.forEach((w, i) => [0, 1, 2, 3, 4, 5, 6].forEach((d) => weekIdx.set(addDays(w, d), i)));

  // 재고 스냅샷 읽기가 시트 읽기 한도(429)로 빈 결과가 되면 "전부 결품 100%"로 보임(첫 시험 때 실제로 겪음) → 다시 읽고, 그래도 없으면 오류
  const readWh = async () => {
    for (let i = 0; i < 3; i++) {
      if (i) await new Promise((r) => setTimeout(r, 8000 * i));
      const w = await readWarehouseStockSnapshot().catch(() => ({ rows: [] as any[], meta: null }));
      if (w.rows.length) return w;
    }
    throw new Error("창고 가용재고를 읽지 못했어요(시트 읽기 한도) — 잠시 뒤 다시 조회해 주세요.");
  };
  const [snap, wh, sales, summary, master] = await Promise.all([
    readStoreStockSnapshot({ strict: true }),
    readWh(),
    readOfflineSalesRows(dates, { online: true, maxGap: 40 }),
    readSalesSummarySnapshot().catch(() => ({ rows: [] as any[] })),
    loadChannelMaster().catch(() => new Map()),
  ]);
  // 매장: 주간데이터 23개 매장(채널코드 → 매출탭 이름 → 정규화 이름)
  const codeName = new Map<string, string>();
  for (const r of summary.rows as any[]) if (t(r.channelCode) && r.storeName && !codeName.has(t(r.channelCode))) codeName.set(t(r.channelCode), String(r.storeName));
  const stores = WEEKLY_STORES.map((s) => ({ ...s, name: codeName.get(s.code) || s.short, key: normalizeStoreKey(codeName.get(s.code) || s.short) }));
  const idxByKey = new Map(stores.map((s, i) => [s.key, i]));
  const idxByCode = new Map(stores.map((s, i) => [s.code, i]));

  type Sku = { size: string; sales: number[]; online: number[]; storeSales4w: number[]; stock: number[]; wh: number };
  type Color = { style: string; color: string; colorName: string; name: string; skus: Map<string, Sku> };
  const colors = new Map<string, Color>();
  const getSku = (st: string, co: string, sz: string) => {
    const k = `${st}|${co}`;
    let c = colors.get(k);
    if (!c) colors.set(k, (c = { style: st, color: co, colorName: "", name: "", skus: new Map() }));
    let s = c.skus.get(sz);
    if (!s) c.skus.set(sz, (s = { size: sz, sales: [0, 0, 0, 0], online: [0, 0], storeSales4w: stores.map(() => 0), stock: stores.map(() => 0), wh: 0 }));
    return { c, s };
  };

  // 매장 재고(스냅샷, 23개 매장만)
  let snapStoresMatched = new Set<number>();
  for (const r of snap.rows) {
    const st = up(r.styleCode), co = up(r.color);
    if (!matchStyle(st) || !colorOk(st, co)) continue;
    const si = idxByKey.get(normalizeStoreKey(r.storeName));
    const { c, s } = getSku(st, co, normSize(r.size));
    if (!c.name && r.productName) c.name = r.productName;
    if (!c.colorName && r.colorName) c.colorName = r.colorName;
    if (si !== undefined) {
      s.stock[si] += Number(r.stock) || 0;
      snapStoresMatched.add(si);
    }
  }
  // 창고 가용
  for (const r of wh.rows) {
    const st = up(r.styleCode), co = up(r.color);
    if (!matchStyle(st) || !colorOk(st, co)) continue;
    getSku(st, co, normSize(r.size)).s.wh += Number(r.offlineStock) || 0;
  }
  // 판매(오프라인 4주 + 매장별 4주, 온라인 2주)
  const ex = new Map<string, boolean>();
  for (const r of sales.rows) {
    const st = up(r.styleCode), co = up(r.colorCode);
    if (!matchStyle(st) || !colorOk(st, co)) continue;
    const wi = weekIdx.get(r.date);
    if (wi === undefined) continue;
    let e = ex.get(r.storeName);
    if (e === undefined) ex.set(r.storeName, (e = isPromoExcludedStore(r.storeName, master as any)));
    if (e) continue;
    const { c, s } = getSku(st, co, normSize(r.size));
    if (!c.name && (r as any).productName) c.name = (r as any).productName;
    s.sales[wi] += Number(r.qty) || 0;
    const si = (r.channelCode ? idxByCode.get(String(r.channelCode)) : undefined) ?? idxByKey.get(normalizeStoreKey(r.storeName));
    if (si !== undefined) s.storeSales4w[si] += Number(r.qty) || 0;
  }
  for (const r of sales.onlineRows || []) {
    const st = up(r.styleCode), co = up(r.colorCode);
    if (!matchStyle(st) || !colorOk(st, co)) continue;
    const wi = weekIdx.get(r.date);
    if (wi === undefined || wi > 1) continue;
    getSku(st, co, normSize(r.size)).s.online[wi] += Number(r.qty) || 0;
  }

  if (!snapStoresMatched.size && snap.rows.length < 1000) throw new Error("매장 재고를 읽지 못했어요 — 잠시 뒤 다시 조회해 주세요.");
  // 정리 + 결품
  const outColors = [...colors.values()]
    .map((c) => {
      const skus = [...c.skus.values()].sort((a, b) => sizeSort(a.size, b.size));
      // 취급 매장 = 그 컬러 어느 사이즈든 매장 재고 > 0 또는 4주 판매 > 0
      const carry = stores.map((_, i) => skus.some((s) => s.stock[i] > 0 || s.storeSales4w[i] > 0));
      const nCarry = carry.filter(Boolean).length;
      const rows = skus.map((s) => {
        const out = stores.map((_, i) => carry[i] && s.stock[i] <= 0);
        const nOut = out.filter(Boolean).length;
        return {
          size: s.size,
          sales: s.sales,
          online: s.online,
          wh: s.wh,
          storeStock: s.stock.reduce((a, x) => a + Math.max(0, x), 0),
          stock: s.stock,
          storeSales4w: s.storeSales4w,
          carry: nCarry,
          out: nOut,
          outRate: nCarry ? nOut / nCarry : null,
          outStores: stores.filter((_, i) => out[i]).map((x) => x.short),
          fillable: s.wh > 0 ? Math.min(s.wh, nOut) : 0, // 창고 가용으로 채울 수 있는 결품 매장 수(매장당 1장 기준)
        };
      });
      const cells = nCarry * rows.length;
      const outCells = rows.reduce((a, r) => a + r.out, 0);
      return {
        style: c.style,
        color: c.color,
        colorName: c.colorName,
        name: c.name,
        carry,
        nCarry,
        rows,
        sales: [0, 1, 2, 3].map((i) => rows.reduce((a, r) => a + r.sales[i], 0)),
        online: [0, 1].map((i) => rows.reduce((a, r) => a + r.online[i], 0)),
        wh: rows.reduce((a, r) => a + r.wh, 0),
        storeStock: rows.reduce((a, r) => a + r.storeStock, 0),
        outCells,
        cells,
        outRate: cells ? outCells / cells : null,
      };
    })
    // 판매·재고가 전혀 없는 컬러는 뺌
    .filter((c) => c.sales.some((x) => x) || c.wh > 0 || c.storeStock > 0 || c.online.some((x) => x))
    .sort((a, b) => a.style.localeCompare(b.style) || b.sales[0] - a.sales[0] || a.color.localeCompare(b.color));

  const notFound = [...target.keys()].filter((k) => !outColors.some((c) => c.style === k || c.style.startsWith(k)));
  return {
    weekStart,
    weekEnd: addDays(weekStart, 6),
    weeks: weeks.map((w) => ({ start: w, end: addDays(w, 6) })),
    stores: stores.map((s) => ({ code: s.code, short: s.short, grade: s.grade, name: s.name })),
    colors: outColors,
    notFound,
    stockAt: snap.meta?.uploadedAt || "",
    whAt: wh.meta?.uploadedAt || "",
    salesDays: { archive: sales.archiveDates.length, history: sales.historyDates.length },
    snapStores: snapStoresMatched.size,
  };
}

/** MARK 2026-12-21: 주간데이터 온라인 판매(참고) — 품번·품번|컬러별 [주간수량, 주간금액, 2주전수량, 2주전금액] (PIP 보관 "온라인_…" 채널) */
export async function computeWeeklyOnline(weekStart: string) {
  const weeks = [0, 1].map((i) => addDays(weekStart, -7 * i));
  const dates = weeks.flatMap((w) => [0, 1, 2, 3, 4, 5, 6].map((d) => addDays(w, d))).filter((d) => d < kstToday());
  const wi = new Map<string, number>();
  weeks.forEach((w, i) => [0, 1, 2, 3, 4, 5, 6].forEach((d) => wi.set(addDays(w, d), i)));
  const { onlineRows = [], archiveDates } = await readOfflineSalesRows(dates, { online: true, maxGap: 40 });
  const style: Record<string, number[]> = {};
  const color: Record<string, number[]> = {};
  const total = [0, 0, 0, 0];
  for (const r of onlineRows) {
    const i = wi.get(r.date);
    if (i === undefined) continue;
    const q = Number(r.qty) || 0, a = Number(r.amount) || 0;
    if (!q && !a) continue;
    const st = up(r.styleCode), k = `${st}|${up(r.colorCode)}`;
    for (const [m, key] of [[style, st], [color, k]] as [Record<string, number[]>, string][]) {
      const v = (m[key] = m[key] || [0, 0, 0, 0]);
      v[i * 2] += q;
      v[i * 2 + 1] += a;
    }
    total[i * 2] += q;
    total[i * 2 + 1] += a;
  }
  for (const m of [style, color]) for (const v of Object.values(m)) { v[1] = Math.round(v[1]); v[3] = Math.round(v[3]); }
  return { weekStart, dates: archiveDates.length, style, color, total: total.map(Math.round) };
}
