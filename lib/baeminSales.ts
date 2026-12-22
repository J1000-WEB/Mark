// MARK 2026-12-22 소천님: 배달의민족 매출 따로 보기(매출탭 맨 아래 카드). 원본 = 매출_일별_스냅샷의 배민 채널 줄
// (readSalesSummarySnapshot이 원래 매장에 합치기 전 줄을 baeminRows로 같이 줌).
import { readSalesSummarySnapshot, normalizeStoreKey } from "@/lib/dataBuilder";

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const kstYesterday = () => new Date(Date.now() + 9 * 3600000 - 86400000).toISOString().slice(0, 10);

type Agg = { amt: number; qty: number; rc: number };
const z = (): Agg => ({ amt: 0, qty: 0, rc: 0 });

export async function buildBaeminSales(asOfParam?: string) {
  const { rows, baeminRows } = await readSalesSummarySnapshot();
  const asOf = asOfParam && /^\d{4}-\d{2}-\d{2}$/.test(asOfParam) ? asOfParam : kstYesterday();
  const dow = new Date(`${asOf}T00:00:00Z`).getUTCDay();
  const weekStart = addDays(asOf, dow === 0 ? -6 : 1 - dow);
  const monthStart = `${asOf.slice(0, 7)}-01`;
  const days = 14;
  const dayList = Array.from({ length: days }, (_, i) => addDays(asOf, i - days + 1));

  const stores = new Map<string, { code: string; name: string; parentName: string; parentCode: string; first: string; day: Agg; week: Agg; month: Agg; total: Agg; daily: Record<string, number>; parent: { day: number; week: number; month: number } }>();
  for (const b of baeminRows) {
    if (b.date > asOf) continue;
    let s = stores.get(b.channelCode || b.storeName);
    if (!s) {
      s = { code: b.channelCode, name: b.storeName, parentName: b.parentName, parentCode: b.parentCode, first: "", day: z(), week: z(), month: z(), total: z(), daily: {}, parent: { day: 0, week: 0, month: 0 } };
      stores.set(b.channelCode || b.storeName, s);
    }
    if (!(b.amount || b.qty)) continue;
    if (!s.first || b.date < s.first) s.first = b.date;
    const add = (a: Agg) => { a.amt += b.amount; a.qty += b.qty; a.rc += b.receiptCount; };
    add(s.total);
    if (b.date >= monthStart) add(s.month);
    if (b.date >= weekStart) add(s.week);
    if (b.date === asOf) add(s.day);
    if (b.date >= dayList[0]) s.daily[b.date] = (s.daily[b.date] || 0) + b.amount;
  }
  // 원래 매장 합계(배민 포함, 매출탭과 같은 값) — 배민 비중 계산용
  for (const s of stores.values()) {
    const k = normalizeStoreKey(s.parentName);
    for (const r of rows) {
      if (normalizeStoreKey(r.storeName) !== k || r.date > asOf || r.date < monthStart) continue;
      s.parent.month += r.amount;
      if (r.date >= weekStart) s.parent.week += r.amount;
      if (r.date === asOf) s.parent.day += r.amount;
    }
  }
  const list = [...stores.values()].sort((a, b) => b.month.amt - a.month.amt || a.code.localeCompare(b.code));
  const sum = (f: (s: (typeof list)[number]) => Agg) => list.reduce((x, s) => ({ amt: x.amt + f(s).amt, qty: x.qty + f(s).qty, rc: x.rc + f(s).rc }), z());
  const dailyTotal = dayList.map((d) => ({ date: d, amt: list.reduce((x, s) => x + (s.daily[d] || 0), 0) }));
  return {
    ok: true,
    asOf,
    weekStart,
    monthStart,
    days: dayList,
    stores: list,
    total: { day: sum((s) => s.day), week: sum((s) => s.week), month: sum((s) => s.month), all: sum((s) => s.total) },
    dailyTotal,
  };
}
