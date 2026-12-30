// MARK 2026-12-31 소천님: 연간실적 온라인(E-GI) 실적·전년 = ERP 팀 구분 "온라인팀" 매출(직접 입력 안 씀).
// 원본 = PIP 과거 보관(MARK_PIP_ARCHIVE 판매_일별, 2025-01-01~어제). 매번 2년치를 풀면 무거워서 하루 합계만 MARK_DB "온라인매출_일별"에 저장.
// 보관 시트의 저장시각(G열)이 바뀐 날짜(3:00 저장 → 9:20 다시 저장, 과거 다시 받기)만 다시 계산 → 화면을 열 때마다 어제까지 자동 갱신.
// 채널명("온라인_…")이 아니라 팀명으로 고름 — 새 채널이 생겨도 자동 포함("기타_직원구매"도 온라인팀).
import { PIP_ARCHIVE_SHEET_ID, readArchivedSales } from "@/lib/pipArchive";
import { getDbSheetId, getSheetValuesById, ensureSheetExistsById, ensureGridRowsById, safeReplaceSheetValuesById } from "@/lib/googleSheets";

const TAB = "온라인매출_일별";
const HEADER = ["날짜", "금액", "원본저장시각"];
const TEAM = "온라인팀";
const CHUNK_DAYS = 31;
/** 보관 시작 연도 — 그 전 연도는 ERP 값이 없어 입력값을 씀 */
export const ONLINE_ERP_FROM_YEAR = 2025;

const isDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d);

/** 온라인팀 하루 매출. pending = 아직 계산 못 한 날짜 수(다시 열면 이어서 계산) */
export async function readOnlineTeamDaily(budgetMs = 30000): Promise<{ daily: Map<string, number>; through: string; pending: number }> {
  const t0 = Date.now();
  const id = getDbSheetId();
  await ensureSheetExistsById(id, TAB, HEADER);
  const [src, saved] = await Promise.all([getSheetValuesById(PIP_ARCHIVE_SHEET_ID, "판매_일별", "A:G").catch((e) => { console.error("archive index read failed", e); return [] as any[][]; }), getSheetValuesById(id, TAB, "A:C")]);
  const cache = new Map<string, { amount: number; stamp: string }>();
  for (const r of saved.slice(1)) {
    const d = String(r?.[0] ?? "").slice(0, 10);
    if (isDate(d)) cache.set(d, { amount: Number(String(r[1] ?? "").replace(/,/g, "")) || 0, stamp: String(r[2] ?? "").trim() });
  }
  const stamps = new Map<string, string>();
  for (const r of src.slice(1)) {
    const d = String(r?.[0] ?? "").slice(0, 10);
    if (isDate(d)) stamps.set(d, String(r[6] ?? "").trim());
  }
  const todo = [...stamps.keys()].filter((d) => !cache.has(d) || cache.get(d)!.stamp !== stamps.get(d)).sort().reverse(); // 최근 날짜부터
  let done = 0;
  for (let i = 0; i < todo.length && Date.now() - t0 < budgetMs; i += CHUNK_DAYS) {
    const part = todo.slice(i, i + CHUNK_DAYS);
    try {
      const { rows, foundDates } = await readArchivedSales(part, { maxGap: 40 });
      const sum = new Map<string, number>(foundDates.map((d) => [d, 0]));
      for (const r of rows) if (r.team === TEAM && sum.has(r.date)) sum.set(r.date, sum.get(r.date)! + r.amount);
      for (const [d, a] of sum) {
        cache.set(d, { amount: Math.round(a), stamp: stamps.get(d) || "" });
        done++;
      }
    } catch (e) {
      console.error("online team sales read failed", part[0], e);
      break;
    }
  }
  if (done) {
    // 앞에 ' = 글자로 저장(시트가 날짜로 바꾸면 저장시각 비교가 어긋남)
    const out = [...cache.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, v]) => [`'${d}`, v.amount, `'${v.stamp}`]);
    try {
      await ensureGridRowsById(id, TAB, out.length + 50);
      await safeReplaceSheetValuesById(id, TAB, [HEADER, ...out]);
    } catch (e) {
      console.error("online team sales save failed", e); // 저장만 실패 — 이번 화면은 계산한 값으로
    }
  }
  const daily = new Map([...cache].map(([d, v]) => [d, v.amount] as [string, number]));
  const pending = [...stamps.keys()].filter((d) => !daily.has(d)).length;
  return { daily, through: [...daily.keys()].sort().pop() || "", pending };
}
