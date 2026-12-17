import { NextResponse } from "next/server";
import { getSheetId, getSheetValuesById, getSpreadsheetTitlesById } from "@/lib/googleSheets";
import { isCoreOfflineSalesStore } from "@/lib/dataBuilder";
import { readActualStoreAmountRows, lastAmountSourceDebug } from "@/lib/salesSource";
import { buildSpecialOfferEvents } from "@/lib/specialOfferWeek";
import { loadStoreAmountRows } from "@/lib/dailyBriefing";
import { mergeStoreDailyAmounts, flattenMergedAmounts } from "@/lib/storeDailyAmount";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

function todayKstKey() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Seoul" });
}

function addDaysKey(dateKey: string, days: number) {
  const d = new Date(`${dateKey}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function text(v: any) {
  return String(v ?? "").trim();
}

function normalizeSheetName(name: string) {
  return text(name).replace(/[\\/\s_\-·.]/g, "").replace(/[()]/g, "");
}

function pickScheduleSheet(titles: string[]) {
  if (titles.includes("Schedule_Simple")) return "Schedule_Simple";
  const found = titles.find((t) => normalizeSheetName(t).includes("ScheduleSimple") || normalizeSheetName(t).includes("판매전체상"));
  return found || "Schedule_Simple";
}

function parseDate(v: any) {
  const s = text(v).replace(/[./]/g, "-").slice(0, 10);
  const parts = s.split("-").map((x) => Number(x));
  if (parts.length >= 3 && parts.every((x) => Number.isFinite(x))) {
    const y = parts[0] < 100 ? parts[0] + 2000 : parts[0];
    return `${y}-${String(parts[1]).padStart(2, "0")}-${String(parts[2]).padStart(2, "0")}`;
  }
  const d = new Date(text(v));
  if (Number.isNaN(d.getTime())) return "";
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

const TEAM_MEMBERS = ["지승현", "최다은", "손민지", "한선아", "소재천", "이주은"]; // 2026-12-17 소천님: 이용훈·조지현 빼고 이주은

function categoryOf(largeCategory: string, group: string, content: string) {
  const s = `${largeCategory} ${group} ${content}`.toLowerCase();
  if (/스페셜\s*오퍼\s*위크|special\s*offer\s*week/.test(s)) return "special_offer_week";
  if (/프로모션|행사|promotion|sale/.test(s)) return "promotion";
  if (/vmd|imc|비주얼|집기|연출/.test(s)) return "vmd"; // 화면 이름은 IMC
  if (/회의|미팅|meeting/.test(s)) return "meeting";
  if (/상품|입고|출시|product/.test(s)) return "product";
  if (/실적|성과|performance/.test(s)) return "performance";
  if (/휴무|스케줄|근무|연차|반차/.test(s)) return "schedule";
  return "general";
}

// MARK 6.10: 날짜별 핵심 오프라인 매장 전체 매출 + 전주 동요일 대비 신장률.
function buildDailyRevenueSeries(dailyFlatRows: { date: string; storeName: string; amount: number }[]) {
  const byDate = new Map<string, number>();
  for (const r of dailyFlatRows) {
    if (!isCoreOfflineSalesStore(r.storeName)) continue;
    byDate.set(r.date, (byDate.get(r.date) || 0) + Number(r.amount || 0));
  }

  const shiftDate = (dateKey: string, days: number) => {
    const d = new Date(`${dateKey}T00:00:00`);
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  return Array.from(byDate.keys()).sort().map((date) => {
    const amount = byDate.get(date) || 0;
    const prevDate = shiftDate(date, -7);
    const prevAmount = byDate.get(prevDate) || 0;
    const growthRate = prevAmount ? ((amount - prevAmount) / prevAmount) * 100 : amount ? 100 : 0;
    // 2026-12-17 소천님: 전년(−364일, 같은 요일)도 같이
    const lyDate = shiftDate(date, -364);
    const lyAmount = byDate.get(lyDate) || 0;
    const lyGrowthRate = lyAmount ? ((amount - lyAmount) / lyAmount) * 100 : 0;
    return { date, amount, prevDate, prevAmount, growthRate, lyDate, lyAmount, lyGrowthRate };
  });
}

export async function GET() {
  try {
    const spreadsheetId = getSheetId();
    const titles = await getSpreadsheetTitlesById(spreadsheetId);
    const sheetName = pickScheduleSheet(titles);
    const rows = await getSheetValuesById(spreadsheetId, sheetName, "A:E");

    const events = rows.slice(1).map((row, idx) => {
      const startDate = parseDate(row[0]);
      const endDate = parseDate(row[1]) || startDate;
      const largeCategory = text(row[2]);
      const group = text(row[3]);
      const content = text(row[4]);
      const category = categoryOf(largeCategory, group, content);
      const person = TEAM_MEMBERS.find((name) => `${largeCategory} ${group} ${content}`.includes(name)) || "";
      return {
        id: `schedule-${idx + 2}`,
        startDate,
        endDate,
        largeCategory,
        category,
        categoryLabel: largeCategory || category,
        person,
        rowKey: person ? `staff:${person}` : category,
        group,
        content,
        title: content || group || largeCategory || "일정",
        displayTitle: content || group || largeCategory || "일정",
        raw: { startDate: row[0], endDate: row[1], largeCategory: row[2], group: row[3], content: row[4] },
      };
    }).filter((event) => event.startDate && event.title);

    // MARK 6.10: Daily_Sales_History를 한 번 읽어서 스페셜오퍼위크 매장별 매출 매칭 + 일별 매출 시리즈에 같이 사용합니다.
    // MARK 6.57: 일간/매장 탭과 동일하게, Daily_Sales_History가 없는 날짜는 일간매출(26년)으로 보완합니다.
    // MARK 2026-09-14: "전체적으로 무거워짐" 점검 — 여기서 필요한 건 일자/점포/매출금액뿐이라
    // (품번 단위 상세는 안 씀), 다른 곳에서 이미 쓰고 있는 "금액만 targeted하게 읽는" 방식
    // (A:E열만, G열 JSON 펼치기 없음, 최근 30,000행 tail-window)으로 바꿨습니다. 예전엔 매번
    // 전체("A:ZZ")를 읽고 행당 JSON까지 펼쳐서 훨씬 무거웠습니다.
    let dailyFlatRows: { date: string; storeName: string; amount: number }[] = [];
    try {
      const today = todayKstKey();
      const sinceDate = addDaysKey(today, -760); // 2026-12-17: 전년 동요일(−364일)도 보려고 2년치
      const primaryRows = await readActualStoreAmountRows(sinceDate, today); // MARK 2026-11-21: 매출탭(ERP 실제 금액) 1순위
      const fallbackRows = await loadStoreAmountRows().catch(() => []);
      const merged = mergeStoreDailyAmounts(primaryRows, fallbackRows);
      dailyFlatRows = flattenMergedAmounts(merged);
    } catch (error) {
      console.error("Daily_Sales_History load failed (schedule):", error);
    }

    const specialOfferResult = await buildSpecialOfferEvents(dailyFlatRows);
    const specialOfferEvents = specialOfferResult.events;
    const dailyRevenue = buildDailyRevenueSeries(dailyFlatRows);

    const allEvents = [...events, ...specialOfferEvents];

    return NextResponse.json(
      { ok: true, sheetName, events: allEvents, dailyRevenue, specialOfferDebug: specialOfferResult.debug, amountSourceDebug: lastAmountSourceDebug },
      { headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "Schedule_Simple을 불러오지 못했습니다.", events: [], dailyRevenue: [] }, { status: 200, headers: { "Cache-Control": "no-store, max-age=0" } });
  }
}
