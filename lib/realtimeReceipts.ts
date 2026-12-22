// MARK 2026-12-22 소천님: 실시간 영수건수 — PC가 10분마다 ERP "채널매출 객단가 현황"(Slsh0180, 오늘 하루)을 받아 올림.
// MARK_DB `실시간_영수건수` A2 한 줄(날짜·저장시각·JSON {매장코드:[매장명, 수량, 금액, 영수건수]}). 실시간 탭 배민 주문 건수·매장 객단가에 씀.
import { getDbSheetId, getSheetValuesById, updateValuesById, ensureSheetExistsById } from "@/lib/googleSheets";

export const RECEIPTS_SHEET = "실시간_영수건수";
const HEADER = ["날짜", "저장시각", "매장JSON"];
export type ReceiptEntry = { code: string; name: string; qty: number; amount: number; receipts: number };

export async function saveRealtimeReceipts(date: string, rows: ReceiptEntry[]) {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, RECEIPTS_SHEET, HEADER);
  const obj: Record<string, [string, number, number, number]> = {};
  for (const r of rows) if (r.code) obj[r.code] = [r.name, r.qty, r.amount, r.receipts];
  const savedAt = new Date().toISOString();
  // 날짜·시각은 시트가 날짜로 바꾸지 않게 JSON 안에도 넣고, 읽을 땐 JSON 값을 씀
  await updateValuesById(id, `'${RECEIPTS_SHEET}'!A2:C2`, [[`'${date}`, `'${savedAt}`, JSON.stringify({ date, savedAt, s: obj })]]);
  return { date, savedAt, stores: Object.keys(obj).length };
}

let cache: { at: number; v: Awaited<ReturnType<typeof readRealtimeReceiptsRaw>> } | null = null;
async function readRealtimeReceiptsRaw() {
  const rows = await getSheetValuesById(getDbSheetId(), RECEIPTS_SHEET, "A2:C2").catch(() => [] as any[]);
  const r = rows?.[0];
  if (!r) return null;
  let j: any = {};
  try { j = JSON.parse(String(r[2] || "{}")); } catch { j = {}; }
  const obj: Record<string, [string, number, number, number]> = j.s || {};
  const list: ReceiptEntry[] = Object.entries(obj).map(([code, v]) => ({ code, name: String(v[0] || ""), qty: Number(v[1]) || 0, amount: Number(v[2]) || 0, receipts: Number(v[3]) || 0 }));
  return { date: String(j.date || ""), savedAt: String(j.savedAt || ""), list };
}
/** 오늘(KST) 기록만. 1분 메모리 캐시 */
export async function readRealtimeReceipts(today: string) {
  if (!cache || Date.now() - cache.at > 60 * 1000) cache = { at: Date.now(), v: await readRealtimeReceiptsRaw() };
  const v = cache.v;
  return v && v.date === today ? v : null;
}
