import { getSheetValuesWithSerialDatesById, sheetSerialToDateKey, batchUpdateValuesById } from "@/lib/googleSheets";
import { normalizeStoreKey } from "@/lib/dataBuilder";

export const SPECIAL_OFFER_SHEET_ID = "1KfiwexgTnPIrBaV4G7B2c_aXtvhvUoCnjyXAxc_cZN4";
export const SPECIAL_OFFER_SHEET_NAME = "세부일정";

// 7월 1일부터만 자동 반영합니다(그 이전 수기입력값은 절대 건드리지 않음).
export const AUTO_ACTUALS_START_DATE = "2026-07-01";

function text(v: any) {
  return String(v ?? "").trim();
}

export function parseDate(v: any) {
  // 구글시트 일련번호(숫자)로 오는 게 정상 케이스입니다 — 셀 표시형식과 무관하게 항상 정확합니다.
  if (typeof v === "number" && Number.isFinite(v)) {
    return sheetSerialToDateKey(v);
  }
  const raw = text(v);
  if (/^\d+(\.\d+)?$/.test(raw)) {
    return sheetSerialToDateKey(Number(raw));
  }
  // 혹시 숫자가 아니라 텍스트로 온 경우를 위한 안전망(연도 없는 형식은 실패할 수 있음).
  const s = raw.replace(/[./]/g, "-").slice(0, 10);
  const parts = s.split("-").map((x) => Number(x));
  if (parts.length >= 3 && parts.every((x) => Number.isFinite(x))) {
    const y = parts[0] < 100 ? parts[0] + 2000 : parts[0];
    return `${y}-${String(parts[1]).padStart(2, "0")}-${String(parts[2]).padStart(2, "0")}`;
  }
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

type DailyFlatRow = { date: string; storeName: string; amount: number };

// 헤더 텍스트로 각 컬럼을 찾습니다(고정 열번호 대신 열+헤더 교차검증).
function findColumn(header: string[], labels: string[], fallback: number) {
  for (const label of labels) {
    const idx = header.findIndex((h) => h.replace(/\s/g, "").includes(label.replace(/\s/g, "")));
    if (idx >= 0) return idx;
  }
  return fallback;
}

export async function readSpecialOfferSheet() {
  const rows = await getSheetValuesWithSerialDatesById(SPECIAL_OFFER_SHEET_ID, SPECIAL_OFFER_SHEET_NAME, "A:T");
  const debug: any = { sheetId: SPECIAL_OFFER_SHEET_ID, sheetName: SPECIAL_OFFER_SHEET_NAME, totalRowsRead: rows?.length || 0 };

  if (!rows || !rows.length) {
    debug.error = "세부일정 시트에서 데이터를 한 줄도 못 읽었습니다 (권한 또는 시트명 확인 필요).";
    return { rows: [] as any[][], headerRowIdx: -1, storeCol: -1, startCol: -1, endCol: -1, completedCol: -1, resultCol: -1, debug };
  }

  let headerRowIdx = -1;
  for (let i = 0; i < Math.min(rows.length, 20); i++) {
    const joined = (rows[i] || []).map((v) => text(v)).join("|");
    if ((joined.includes("점포명") || joined.includes("매장명")) && joined.includes("시작일")) {
      headerRowIdx = i;
      break;
    }
  }

  if (headerRowIdx < 0) {
    debug.error = "헤더 행(점포명/시작일)을 찾지 못했습니다.";
    debug.first5Rows = rows.slice(0, 5);
    return { rows, headerRowIdx: -1, storeCol: -1, startCol: -1, endCol: -1, completedCol: -1, resultCol: -1, debug };
  }

  const header = rows[headerRowIdx].map((v) => text(v));
  const storeCol = findColumn(header, ["점포명", "매장명"], 7);
  const startCol = findColumn(header, ["시작일"], 8);
  const endCol = findColumn(header, ["종료일"], 9);
  const completedCol = findColumn(header, ["완료유무", "완료"], 6);
  const resultCol = findColumn(header, ["실적"], 17);

  // MARK 2026-12-21 소천님: 2027년 1월 행사가 시트에 2026-01-…로 적혀(연도 칸은 2027, 날짜만 해가 안 바뀜) 지난 행사로 보여
  // SOW 계획·캘린더에 안 나왔음. 세부일정은 위에서 아래로 날짜순으로 쌓이니, 앞 줄들의 가장 늦은 시작일보다 200일 넘게
  // 이른 날짜는 해를 하나 올려서 읽음(시작·종료 같이). 시트 자체는 안 고침 — 읽을 때만.
  const yearFixed: any[] = [];
  let maxStart = "";
  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row) continue;
    const s0 = parseDate(row[startCol]);
    if (!/^20[2-3]\d-\d{2}-\d{2}$/.test(s0)) continue;
    let s1 = s0;
    let shift = 0;
    while (maxStart && shift < 2 && Date.parse(`${s1}T00:00:00Z`) < Date.parse(`${maxStart}T00:00:00Z`) - 200 * 86400000) {
      shift++;
      s1 = `${Number(s1.slice(0, 4)) + 1}${s1.slice(4)}`;
    }
    if (shift) {
      const e0 = parseDate(row[endCol]);
      row[startCol] = s1;
      if (/^20[2-3]\d-\d{2}-\d{2}$/.test(e0)) row[endCol] = `${Number(e0.slice(0, 4)) + shift}${e0.slice(4)}`;
      yearFixed.push({ row: i + 1, store: text(row[storeCol]), from: s0, to: s1 });
    }
    if (!maxStart || s1 > maxStart) maxStart = s1;
  }
  debug.yearFixed = yearFixed;

  debug.headerRowIdx = headerRowIdx;
  debug.storeCol = storeCol;
  debug.startCol = startCol;
  debug.endCol = endCol;
  debug.resultCol = resultCol;
  debug.completedCol = completedCol;

  return { rows, headerRowIdx, storeCol, startCol, endCol, completedCol, resultCol, debug };
}

export function computeStoreSalesForPeriod(dailyFlatRows: DailyFlatRow[], storeName: string, startDate: string, endDate: string) {
  const storeKey = normalizeStoreKey(storeName);
  return dailyFlatRows
    .filter((r) => r.date >= startDate && r.date <= endDate && normalizeStoreKey(r.storeName) === storeKey)
    .reduce((sum, r) => sum + Number(r.amount || 0), 0);
}

// 판매전체상 화면용: 이벤트 목록 + 매칭된 매출.
export async function buildSpecialOfferEvents(dailyFlatRows: DailyFlatRow[]) {
  const { rows, headerRowIdx, storeCol, startCol, endCol, completedCol, resultCol, debug } = await readSpecialOfferSheet();
  const events: any[] = [];
  if (headerRowIdx < 0) return { events, debug };
  // 2026-12-17 소천님: 캘린더 막대에 목표·달성률 — 목표 = "목표" 열(R), 실적 = 매출 기록(없으면 시트 "실적" 열)
  const hdr = (rows[headerRowIdx] || []).map((v: any) => text(v).replace(/\s/g, ""));
  const targetCol = (() => { const i = hdr.findIndex((h: string) => h === "목표" || h.includes("목표")); return i >= 0 ? i : 17; })();
  const amt = (v: any) => { const n = Number(String(v ?? "").replace(/[^0-9.\-]/g, "")); return Number.isFinite(n) ? n : 0; };

  let skippedNoStoreOrDate = 0;

  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || !row.length) continue;

    const storeName = text(row[storeCol]);
    const startDate = parseDate(row[startCol]);
    const endDate = parseDate(row[endCol]) || startDate;
    const completed = text(row[completedCol]);
    if (!storeName || !startDate) {
      skippedNoStoreOrDate++;
      continue;
    }

    const computed = computeStoreSalesForPeriod(dailyFlatRows, storeName, startDate, endDate);
    const sheetResult = resultCol >= 0 && resultCol !== targetCol ? amt(row[resultCol]) : 0;
    const salesAmount = computed > 0 ? computed : sheetResult;
    const targetAmount = amt(row[targetCol]);

    events.push({
      id: `sow-${i}`,
      startDate,
      endDate,
      largeCategory: "스페셜오퍼위크",
      category: "special_offer_week",
      categoryLabel: "스페셜오퍼위크",
      person: "",
      rowKey: "special_offer_week",
      group: completed,
      content: storeName,
      title: storeName,
      displayTitle: storeName,
      storeName,
      salesAmount,
      targetAmount,
      status: completed,
      raw: { startDate: row[startCol], endDate: row[endCol], storeName: row[storeCol], completed: row[completedCol] },
    });
  }

  debug.skippedNoStoreOrDate = skippedNoStoreOrDate;
  debug.eventCount = events.length;
  debug.sampleEvents = events.slice(0, 8).map((e) => ({ storeName: e.storeName, startDate: e.startDate, endDate: e.endDate, salesAmount: e.salesAmount }));
  debug.dateRange = events.length
    ? { earliest: events.map((e) => e.startDate).sort()[0], latest: events.map((e) => e.endDate).sort().slice(-1)[0] }
    : null;

  return { events, debug };
}

// MARK 6.10.2: 7월 1일 이후 이벤트는 R열(실적)을 매일 자동으로 최신 매출로 갱신합니다.
// 완료유무와 무관하게 갱신하되, 2026-07-01 이전 이벤트(과거 수기입력)는 절대 건드리지 않습니다.
export async function updateSpecialOfferActuals(dailyFlatRows: DailyFlatRow[], opts: { dryRun?: boolean; compareRows?: DailyFlatRow[] } = {}) {
  const { rows, headerRowIdx, storeCol, startCol, endCol, completedCol, resultCol, debug } = await readSpecialOfferSheet();
  if (headerRowIdx < 0) return { updated: 0, debug };
  // MARK 2026-11-13: G열(완료유무)도 날짜에 맞춰 자동으로 — 오늘(KST) 시작 전 "준비", 시작~종료 "진행", 종료 다음날부터 "완료".
  // 칸이 비었거나 이 세 값일 때만 바꿈(직접 적은 "취소" 등 다른 글자는 안 건드림). 매일 오전 5시 실적 갱신 때 같이 실행.
  const todayKST = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  const statusCol = columnIndexToLetter(completedCol);
  const statusChanges: { row: number; storeName: string; from: string; to: string }[] = [];

  const escapedSheet = SPECIAL_OFFER_SHEET_NAME.replace(/'/g, "''");
  const colLetter = columnIndexToLetter(resultCol);

  const updates: { range: string; values: any[][] }[] = [];
  // MARK 6.99: "금액이 안 맞는 것 같다"는 문의가 있어서, 이벤트마다 날짜별로 실제 몇 건이
  // 매칭됐는지/매칭 안 된 날짜가 있는지 진단할 수 있게 breakdown을 같이 남깁니다.
  const eventBreakdown: any[] = [];

  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || !row.length) continue;

    const storeName = text(row[storeCol]);
    const startDate = parseDate(row[startCol]);
    const endDate = parseDate(row[endCol]) || startDate;
    if (!storeName || !startDate) continue;
    if (startDate < AUTO_ACTUALS_START_DATE) continue; // 과거는 절대 건드리지 않음

    const storeKey = normalizeStoreKey(storeName);
    const matched = dailyFlatRows.filter(
      (r) => r.date >= startDate && r.date <= endDate && normalizeStoreKey(r.storeName) === storeKey
    );
    const salesAmount = matched.reduce((sum, r) => sum + Number(r.amount || 0), 0);

    // 이 기간에 있어야 할 날짜 중 실제로 매칭된 날짜가 며칠인지 확인(누락일 확인용)
    const matchedDates = new Set(matched.map((r) => r.date));
    const allDatesInRange: string[] = [];
    for (let d = new Date(`${startDate}T00:00:00`); d <= new Date(`${endDate}T00:00:00`); d.setDate(d.getDate() + 1)) {
      allDatesInRange.push(d.toISOString().slice(0, 10));
    }
    const missingDates = allDatesInRange.filter((d) => !matchedDates.has(d));

    eventBreakdown.push({
      row: i + 1,
      storeName,
      storeKey,
      startDate,
      endDate,
      salesAmount: Math.round(salesAmount),
      matchedDayCount: matchedDates.size,
      totalDaysInRange: allDatesInRange.length,
      missingDates, // 이 기간 안인데 매출 데이터가 아예 없던 날짜들
      dailyBreakdown: matched.map((r) => ({ date: r.date, amount: Math.round(r.amount) })),
    });

    const sheetRowNumber = i + 1; // rows는 0-based, 실제 시트 행은 1-based
    const currentValue = Number(String(row[resultCol] ?? "").replace(/,/g, "")) || 0;
    const last = eventBreakdown[eventBreakdown.length - 1];
    last.currentValue = currentValue;
    if (opts.compareRows) {
      last.compareAmount = Math.round(
        opts.compareRows.filter((r) => r.date >= startDate && r.date <= endDate && normalizeStoreKey(r.storeName) === storeKey).reduce((t, r) => t + Number(r.amount || 0), 0)
      );
    }
    // MARK 2026-11-18: 그 기간 매출 데이터를 하루도 못 읽었으면(읽기 범위 밖 등) 이미 적힌 값을 0으로 덮어쓰지 않음
    if (matchedDates.size === 0 && currentValue !== 0) {
      last.skipped = "매출 데이터를 못 읽어서 기존 값 유지";
    } else {
      updates.push({ range: `'${escapedSheet}'!${colLetter}${sheetRowNumber}`, values: [[Math.round(salesAmount)]] });
    }

    const currentStatus = text(row[completedCol]);
    const nextStatus = todayKST < startDate ? "준비" : todayKST <= endDate ? "진행" : "완료";
    if (completedCol >= 0 && ["", "준비", "진행", "완료"].includes(currentStatus) && currentStatus !== nextStatus) {
      updates.push({ range: `'${escapedSheet}'!${statusCol}${sheetRowNumber}`, values: [[nextStatus]] });
      statusChanges.push({ row: sheetRowNumber, storeName, from: currentStatus, to: nextStatus });
    }
  }

  if (updates.length && !opts.dryRun) {
    await batchUpdateValuesById(SPECIAL_OFFER_SHEET_ID, updates);
  }
  debug.dryRun = !!opts.dryRun;

  debug.updatedCount = updates.length;
  debug.statusChanges = statusChanges;
  debug.eventBreakdown = eventBreakdown;
  // MARK 6.99: 매출 데이터 쪽에 실제로 어떤 매장명들이 있는지도 같이 보여줍니다 —
  // "타임스퀘어 영등포점"처럼 세부일정 시트의 표기랑 Daily_Sales_History 쪽 표기가
  // 미묘하게 다르면(예: "타임스퀘어점") normalizeStoreKey를 거쳐도 다른 매장으로 인식돼서
  // 매출이 통째로 안 잡힐 수 있어서, 실제 존재하는 매장명 목록을 눈으로 대조할 수 있게.
  debug.distinctStoreNamesInDailySales = Array.from(new Set(dailyFlatRows.map((r) => r.storeName))).sort();
  return { updated: updates.length, debug };
}

function columnIndexToLetter(index: number) {
  let n = index + 1;
  let letters = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters || "R";
}

// MARK 2026-11-17: 일별 매출달성 "스오크" 칸용 — 세부일정의 점포·시작일·종료일만(실적 계산 없이)
export async function readSpecialOfferPeriods(): Promise<{ storeName: string; startDate: string; endDate: string }[]> {
  const { rows, headerRowIdx, storeCol, startCol, endCol } = await readSpecialOfferSheet();
  if (headerRowIdx < 0) return [];
  const out: { storeName: string; startDate: string; endDate: string }[] = [];
  for (let i = headerRowIdx + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || !row.length) continue;
    const storeName = text(row[storeCol]);
    const startDate = parseDate(row[startCol]);
    const endDate = parseDate(row[endCol]) || startDate;
    if (storeName && startDate) out.push({ storeName, startDate, endDate });
  }
  return out;
}
