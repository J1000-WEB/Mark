import {
  appendValuesById,
  batchUpdateValuesById,
  clearRangeById,
  ensureSheetExistsById,
  getDailySourceSheetId,
  getHistorySheetId,
  getSheetRowCountById,
  getSheetValuesById,
  getSpreadsheetTitlesById,
  safeReplaceSheetValuesById,
} from "@/lib/googleSheets";
import { getStylePriceMap } from "@/lib/stylePriceHistory";
import { loadChannelMaster, isOnlineType, seedUnknownChannels, type ChannelType } from "@/lib/channelMaster";
import { expandStyleChannelRows } from "@/lib/styleChannelCompact";
import { normalizeDateKey } from "@/lib/storeDailyAmount";
import { pcDbGet, pcDbPut } from "@/lib/pcDb";
import { REALTIME_STORE_KEYS, normalizeWhitelistStoreKey, isBaeminStoreName, baeminParentStoreName } from "@/lib/salesStoreWhitelist";

function text(v: any) {
  return String(v ?? "").trim();
}

function num(v: any) {
  if (v === null || v === undefined || v === "") return 0;
  if (typeof v === "number") return Number.isFinite(v) ? v : 0;
  const s = String(v).replace(/,/g, "").replace(/%/g, "").replace(/[^0-9.\-]/g, "");
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function ymdKST() {
  const now = new Date();
  const kst = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Seoul" }));
  const y = kst.getFullYear();
  const m = String(kst.getMonth() + 1).padStart(2, "0");
  const d = String(kst.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

// MARK 6.83: "어제(전일, 확정치)"를 기본으로 보여주고 "실시간 확인" 버튼 눌렀을 때만
// 오늘자 실시간 데이터를 보여주기 위한 헬퍼.
function yesterdayKST() {
  const now = new Date();
  const kst = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Seoul" }));
  kst.setDate(kst.getDate() - 1);
  const y = kst.getFullYear();
  const m = String(kst.getMonth() + 1).padStart(2, "0");
  const d = String(kst.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function makeDailySnapshotId() {
  const now = new Date();
  const kst = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Seoul" }));
  const y = kst.getFullYear();
  const m = String(kst.getMonth() + 1).padStart(2, "0");
  const d = String(kst.getDate()).padStart(2, "0");
  const hh = String(kst.getHours()).padStart(2, "0");
  const mm = String(kst.getMinutes()).padStart(2, "0");
  const ss = String(kst.getSeconds()).padStart(2, "0");
  return `DS-${y}${m}${d}-${hh}${mm}${ss}`;
}

function normalize(v: any) {
  return text(v).replace(/[\s_\-·./()]/g, "").toLowerCase();
}

function findCol(header: any[], names: string[], fallback: number) {
  const target = names.map(normalize);
  const idx = header.findIndex((cell) => target.includes(normalize(cell)));
  return idx >= 0 ? idx : fallback;
}

function toDateText(value: any) {
  if (!value) return ymdKST();
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === "number") {
    // Google Sheets / Excel date serial → YYYY-MM-DD
    const d = new Date(Math.round((value - 25569) * 86400 * 1000));
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
    return String(value);
  }
  const s = text(value);
  const m = s.match(/(\d{4})[-./]\s*(\d{1,2})[-./]\s*(\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`;
  return s || ymdKST();
}

function isExcludedSalesChannel(channelName: string) {
  const raw = text(channelName);
  const s = raw.toLowerCase();
  return (
    raw.startsWith("글로벌_") ||
    raw.startsWith("기타_") ||
    s.startsWith("글로벌_") ||
    s.startsWith("기타_") ||
    s.includes("글로벌") ||
    s === "기타" ||
    s.startsWith("기타")
  );
}

export function isOnlineChannel(channelName: string, masterMap?: Map<string, ChannelType>) {
  if (masterMap) {
    const type = masterMap.get(text(channelName));
    if (type) return isOnlineType(type);
  }
  return isOnlineChannelHeuristic(channelName);
}

// MARK 6.47 이전의 키워드 추측 로직 — Channel_Master에 아직 없는 채널의 폴백으로만 씁니다.
function isOnlineChannelHeuristic(channelName: string) {
  const raw = text(channelName);
  const s = raw.toLowerCase();
  return (
    isExcludedSalesChannel(channelName) ||
    raw.includes("온라인") || // 접두사(startsWith)가 아니라 어디에 있든 매칭해서 더 안전하게
    raw.includes("글로벌") ||
    s.includes("무신사") ||
    s.includes("29cm") ||
    s.includes("ssf") ||
    s.includes("네이버") ||
    s.includes("지그재그") ||
    s.includes("w컨셉") ||
    s.includes("wconcept") ||
    s.includes("eql") ||
    s.includes("한섬") ||
    s.includes("쿠팡") ||
    s.includes("카카오") ||
    s.includes("브랜디") ||
    s.includes("에이블리") ||
    s.includes("티몬") ||
    s.includes("위메프") ||
    s.includes("옥션") ||
    s.includes("11번가") ||
    s.includes("gmarket") ||
    s.includes("g마켓") ||
    s.includes("스마트스토어")
  );
}

function isSummaryChannel(channelName: string) {
  const s = text(channelName);
  return !s || s === "합계" || s === "채널" || s.endsWith("팀") || s === "팀합계" || s === "기타";
}

export function pickDailySheetTitle(titles: string[]) {
  // MARK 6.31: "(금액)" 버전이 실제 판매금액(일간금액) 컬럼이 있는 최신 시트라 우선 사용합니다.
  const exactAmount = titles.find((title) => title === "스타일별 채널별 입고/판매/재고현황(금액)");
  if (exactAmount) return exactAmount;

  const exact = titles.find((title) => title === "스타일별 채널별 입고판매재고현황");
  if (exact) return exact;

  const amountVariant = titles.find((title) => {
    const n = normalize(title);
    return n.includes("스타일별") && n.includes("채널별") && n.includes("금액");
  });
  if (amountVariant) return amountVariant;

  return titles.find((title) => {
    const n = normalize(title);
    return n.includes("스타일별") && n.includes("채널별") && (n.includes("판매") || n.includes("재고"));
  }) || "";
}

function buildChannelBlocks(row2: any[], row3: any[]) {
  const blocks: any[] = [];
  let currentChannel = "";

  for (let c = 0; c < Math.max(row2.length, row3.length); c++) {
    if (text(row2[c])) currentChannel = text(row2[c]);

    if (normalize(row3[c]) === normalize("일간")) {
      const channelName = currentChannel;
      if (isSummaryChannel(channelName) || isExcludedSalesChannel(channelName)) continue;

      // MARK 6.28: "일간" 바로 다음 컬럼이 "일간금액"(실제 판매금액)이면 신규 포맷입니다.
      // 헤더 텍스트로 먼저 확인하고, 그 다음 컬럼들(주간/누적/재고)도 예상 위치에서 실제로
      // 그 이름이 맞는지 한 번 더 교차검증합니다(단순 열 번호만 믿지 않음).
      const hasDailyAmount = normalize(row3[c + 1]) === normalize("일간금액");
      const offset = hasDailyAmount ? 1 : 0;

      const dailyAmountCol = hasDailyAmount ? c + 1 : -1;
      const weeklyCol = normalize(row3[c + 1 + offset]) === normalize("주간") ? c + 1 + offset : -1;
      const cumulativeCol = normalize(row3[c + 2 + offset]) === normalize("누적") ? c + 2 + offset : -1;
      const stockCol = normalize(row3[c + 3 + offset]) === normalize("재고") ? c + 3 + offset : -1;

      blocks.push({
        channelName,
        dailyCol: c,
        dailyAmountCol,
        weeklyCol,
        cumulativeCol,
        stockCol,
      });
    }
  }

  return blocks;
}

export async function readDailySalesFromMarkDb() {
  const spreadsheetId = getDailySourceSheetId();
  const titles = await getSpreadsheetTitlesById(spreadsheetId);
  const sheetName = pickDailySheetTitle(titles);
  if (!sheetName) throw new Error("MARK_DB에서 스타일별 채널별 입고판매재고현황 시트를 찾지 못했습니다.");

  const rawRows = await getSheetValuesById(spreadsheetId, sheetName, "A:ZZ");
  if (rawRows.length < 4) throw new Error(`${sheetName} 데이터가 부족합니다.`);
  // MARK 6.73: InventoryDashboard.tsx가 업로드 전에 compactStyleChannelRows로 압축해서 올리므로,
  // 여기서 원래(594열) 모양으로 되돌린 뒤에 파싱합니다. 이 expand를 빼먹으면 헤더(1~3행)는
  // 그대로라 정상으로 보이는데, 데이터 행(4행부터)은 31칸짜리라 채널 값이 전부 0으로 읽힙니다
  // (실제로 이 버그가 났었고, 일간탭 "일간 판매수량/금액 0"으로 나타났음 — 여기서 고침).
  const rows = expandStyleChannelRows(rawRows);

  return parseDailySalesRows(rows, sheetName);
}

// MARK 6.48: 과거 날짜 백필(재업로드) 등에서도 재사용할 수 있도록, "raw rows 2차원 배열"만
// 받으면 파싱해서 표준 데이터 구조를 돌려주는 순수 함수로 분리했습니다.
export async function parseDailySalesRows(rows: any[][], sheetName = "업로드 파일") {
  if (rows.length < 4) throw new Error(`${sheetName} 데이터가 부족합니다.`);
  const row2 = rows[1] || [];
  const row3 = rows[2] || [];

  const dateCol = findCol(row2, ["기준일자"], 1);
  const styleCol = findCol(row2, ["스타일"], 13);
  const nameCol = findCol(row2, ["스타일명"], 14);
  const colorCol = findCol(row2, ["칼라", "컬러"], 15);
  const colorNameCol = findCol(row2, ["칼라명", "컬러명"], 16);
  const sizeCol = findCol(row2, ["사이즈", "SIZE", "size"], 17);
  const priceCol = findCol(row2, ["판매가"], 19);

  const channelBlocks = buildChannelBlocks(row2, row3);
  const items: any[] = [];

  // MARK 6.15: "수량 × 정가" 추정 대신, 금주/전주 시트에서 미리 계산해둔
  // "실제판매금액 ÷ 실제판매수량" 평균단가를 우선 사용합니다. 값이 없는 신규 품번 등은
  // 기존처럼 판매가(정가) 컬럼으로 폴백합니다.
  const stylePriceMap = await getStylePriceMap(ymdKST()).catch(() => new Map<string, number>());

  for (const row of rows.slice(3)) {
    const styleCode = text(row[styleCol]);
    const productName = text(row[nameCol]);
    if (!styleCode || styleCode.includes("스타일")) continue;

    const sourceDate = toDateText(row[dateCol]);
    const colorCode = text(row[colorCol]);
    const colorName = text(row[colorNameCol]);
    const size = text(row[sizeCol]);
    const listPrice = num(row[priceCol]);
    const actualPrice = stylePriceMap.get(styleCode);
    const price = actualPrice && actualPrice > 0 ? actualPrice : listPrice;

    for (const block of channelBlocks) {
      const dailySales = num(row[block.dailyCol]);
      const weeklySales = block.weeklyCol >= 0 ? num(row[block.weeklyCol]) : 0;
      const cumulativeSales = block.cumulativeCol >= 0 ? num(row[block.cumulativeCol]) : 0;
      const stock = block.stockCol >= 0 ? num(row[block.stockCol]) : 0;

      if (!dailySales && !weeklySales && !stock) continue;

      // MARK 6.28: "일간금액"(실제 판매금액) 컬럼이 있으면 그대로 사용합니다 — 수량×정가 추정보다 정확합니다.
      const realDailyAmount = block.dailyAmountCol >= 0 ? num(row[block.dailyAmountCol]) : null;
      const dailyAmount = realDailyAmount !== null && realDailyAmount > 0 ? realDailyAmount : Math.round(dailySales * price);

      items.push({
        sourceDate,
        channelName: block.channelName,
        styleCode,
        productName,
        colorCode,
        colorName,
        size,
        dailySales,
        weeklySales,
        cumulativeSales,
        stock,
        price,
        dailyAmount,
      });
    }
  }

  const channelMasterMap = await loadChannelMaster();
  const allChannelNames = Array.from(new Set(items.map((item) => text(item.channelName)).filter(Boolean)));
  seedUnknownChannels(allChannelNames, (name) =>
    isOnlineChannelHeuristic(name) ? "온라인마켓" : "오프라인매장"
  ).catch(() => {});

  const offlineItems = items.filter((item) => !isOnlineChannel(item.channelName, channelMasterMap));

  const totalDailySales = offlineItems.reduce((sum, item) => sum + num(item.dailySales), 0);
  const totalDailyAmount = offlineItems.reduce((sum, item) => sum + num(item.dailyAmount), 0);
  const activeChannels = new Set(offlineItems.filter((x) => num(x.dailySales) > 0).map((x) => x.channelName)).size;
  const activeProducts = new Set(offlineItems.filter((x) => num(x.dailySales) > 0).map((x) => x.styleCode)).size;

  const topProducts = Array.from(
    offlineItems.reduce((map, item) => {
      const key = `${item.styleCode}__${item.productName}`;
      if (!map.has(key)) {
        map.set(key, { styleCode: item.styleCode, productName: item.productName, dailySales: 0, dailyAmount: 0, stock: 0 });
      }
      const bucket = map.get(key);
      bucket.dailySales += num(item.dailySales);
      bucket.dailyAmount += num(item.dailyAmount);
      bucket.stock += num(item.stock);
      return map;
    }, new Map()).values()
  ).sort((a: any, b: any) => b.dailySales - a.dailySales).slice(0, 30);

  const topChannels = Array.from(
    offlineItems.reduce((map, item) => {
      const key = item.channelName;
      if (!map.has(key)) map.set(key, { channelName: key, dailySales: 0, dailyAmount: 0, skuCount: new Set() });
      const bucket = map.get(key);
      bucket.dailySales += num(item.dailySales);
      bucket.dailyAmount += num(item.dailyAmount);
      if (num(item.dailySales) > 0) bucket.skuCount.add(item.styleCode);
      return map;
    }, new Map()).values()
  ).map((x: any) => ({ ...x, skuCount: x.skuCount.size }))
   .sort((a: any, b: any) => b.dailySales - a.dailySales)
   .slice(0, 30);

  const stockoutRisk = topProducts
    .filter((item: any) => item.dailySales > 0 && item.stock <= item.dailySales * 2)
    .slice(0, 20);

  return {
    source: "MARK_DB",
    sheetName,
    sourceDate: items[0]?.sourceDate || ymdKST(),
    generatedAt: new Date().toISOString(),
    itemCount: offlineItems.length,
    allItemCount: items.length,
    totalDailySales,
    totalDailyAmount,
    activeChannels,
    activeProducts,
    topProducts,
    topChannels,
    stockoutRisk,
    items: offlineItems,
    allItems: items,
  };
}

const DAILY_HISTORY_SHEET = "Daily_Sales_History";

// MARK 2026-09: 이 함수는 결국 하루치(today)만 쓰는데 매번 Daily_Sales_History 전체를
// ("A:ZZ") 읽고 있었습니다 — dataBuilder.ts의 loadDashboardDailyHistory에서 겪은 것과 똑같은
// 문제(계속 쌓이는 시트를 매번 전체 읽기 → 응답이 느려지다 결국 크래시)입니다. A열(날짜)만
// 먼저 가볍게 읽어서 그 날짜 블록이 시작/끝나는 행을 찾고, 그 구간만 읽습니다. 쓰기 쪽이 항상
// 날짜 오름차순으로 저장하므로 같은 날짜 행들은 항상 붙어있어 안전하고, 못 찾으면 전체 읽기로
// 폴백합니다.
async function findDailyHistoryDateRowRange(historyId: string, dateKey: string): Promise<{ start: number; end: number } | null> {
  try {
    const dateCol = await getSheetValuesById(historyId, DAILY_HISTORY_SHEET, "A:A");
    if (!dateCol.length) return null;
    let start = -1;
    let end = -1;
    for (let i = 1; i < dateCol.length; i++) {
      const d = normalizeDateKey(dateCol[i]?.[0]);
      if (d === dateKey) {
        if (start === -1) start = i;
        end = i;
      } else if (start !== -1) {
        break; // 오름차순 저장이므로 그 날짜 블록을 한 번 지나갔으면 더 볼 필요 없음
      }
    }
    if (start === -1) return null;
    return { start: start + 1, end: end + 1 }; // 0-based 배열 인덱스 → 1-based 시트 행 번호
  } catch {
    return null;
  }
}

// MARK 6.75: "오늘 판매 TOP상품/채널TOP/결품위험" 위젯(GET /api/daily-sales)이 "스타일별
// 채널별..." 시트의 "일간" 컬럼을 직접 읽고 있었는데, 같은 일간탭 안의 "매장별 일매출 순위"
// (Daily_Sales_History 기반)랑 숫자가 미묘하게 달라서 혼란스러운 문제가 있었습니다
// (예: 롯데백화점 광복점 4,223,200원 vs 4,321,400원). "같은 팩트는 하나의 소스"
// 원칙에 맞춰, 이제 이 위젯도 Daily_Sales_History를 직접 읽어서 같은 숫자를 보여줍니다.
// (⚠ readDailySalesFromMarkDb()는 "일간 스냅샷 저장" 버튼이 "스타일별 채널별..." 시트를
// Daily_Sales_History로 백필하는 데 계속 쓰이므로 그대로 둡니다 — 여긴 표시 전용 신규 함수.)
export async function readDailySalesFromHistory(options?: { live?: boolean }) {
  const historyId = getHistorySheetId();
  // MARK 6.83: 기본값은 "전일(확정치)" — live:true를 명시적으로 줬을 때만 오늘 실시간으로 봅니다.
  const today = options?.live ? ymdKST() : yesterdayKST();

  const range = await findDailyHistoryDateRowRange(historyId, today);
  let raw: any[][];
  if (range) {
    const tailRows = await getSheetValuesById(historyId, DAILY_HISTORY_SHEET, `A${range.start}:ZZ${range.end}`).catch(() => [] as any[]);
    raw = [DAILY_HISTORY_HEADER, ...tailRows];
  } else {
    raw = await getSheetValuesById(historyId, DAILY_HISTORY_SHEET, "A:ZZ").catch(() => []);
  }
  const flatRows = expandAnyDailyHistoryRows(raw || []);
  const todayRows = flatRows.filter((r) => normalizeDateKey(r.date) === today);

  const totalDailySales = todayRows.reduce((sum, r) => sum + num(r.qty), 0);
  const totalDailyAmount = todayRows.reduce((sum, r) => sum + num(r.amount), 0);
  const activeChannels = new Set(todayRows.filter((r) => num(r.qty) > 0).map((r) => r.storeName)).size;
  const activeProducts = new Set(todayRows.filter((r) => num(r.qty) > 0).map((r) => r.styleCode)).size;

  const topProducts = Array.from(
    todayRows.reduce((map, r) => {
      const key = `${r.styleCode}__${r.productName}`;
      if (!map.has(key)) map.set(key, { styleCode: r.styleCode, productName: r.productName, dailySales: 0, dailyAmount: 0, stock: 0 });
      const bucket = map.get(key);
      bucket.dailySales += num(r.qty);
      bucket.dailyAmount += num(r.amount);
      bucket.stock += num(r.stock);
      return map;
    }, new Map()).values()
  ).sort((a: any, b: any) => b.dailySales - a.dailySales).slice(0, 30);

  // MARK 6.75: 예전엔 "채널"이 스타일별채널별 시트의 109개 세부 채널(온라인 하위채널 포함)
  // 이었지만, Daily_Sales_History는 오프라인 매장 단위로만 기록되므로 여기서는
  // "채널 TOP" = "매장 TOP"이 됩니다 (오프라인 매장만 관리하는 MARK 설계와 일치).
  const topChannels = Array.from(
    todayRows.reduce((map, r) => {
      const key = r.storeName;
      if (!map.has(key)) map.set(key, { channelName: key, dailySales: 0, dailyAmount: 0, skuCount: new Set() });
      const bucket = map.get(key);
      bucket.dailySales += num(r.qty);
      bucket.dailyAmount += num(r.amount);
      if (num(r.qty) > 0) bucket.skuCount.add(r.styleCode);
      return map;
    }, new Map()).values()
  ).map((x: any) => ({ ...x, skuCount: x.skuCount.size }))
   .sort((a: any, b: any) => b.dailySales - a.dailySales)
   .slice(0, 30);

  const stockoutRisk = topProducts
    .filter((item: any) => item.dailySales > 0 && item.stock <= item.dailySales * 2)
    .slice(0, 20);

  return {
    source: "Daily_Sales_History",
    sheetName: DAILY_HISTORY_SHEET,
    sourceDate: today,
    isLive: !!options?.live,
    generatedAt: new Date().toISOString(),
    itemCount: todayRows.length,
    allItemCount: todayRows.length,
    totalDailySales,
    totalDailyAmount,
    activeChannels,
    activeProducts,
    topProducts,
    topChannels,
    stockoutRisk,
    items: todayRows,
    allItems: todayRows,
  };
}

// MARK 2026-09: "실시간" 탭용 — 오늘자 실시간 매출(run-loop.js가 10분마다 갱신)과, 가장
// 최근 재고 스냅샷(daily-snapshot.js가 새벽에 1회 갱신, 보통 "어제" 날짜로 저장됨)을 같이
// 읽어서 "새벽 재고 - 오늘 누적판매 = 추정 현재재고"를 계산합니다. 날짜별로 딱 필요한
// 구간만 읽습니다(전체 히스토리를 읽지 않음 — 이 파일 위쪽의 크래시 사고와 같은 패턴을
// 반복하지 않기 위함).
// MARK 2026-09-10: 실시간 탭이 매장 1곳만 보이는 문제의 진짜 원인을 여기서 찾았습니다 —
// upsert가 새 매장을 찾을 때마다 시트 "맨 끝"에 그 매장 행을 추가해서(backfillFlatRows의
// append 부분), 재고/매출 갱신이 번갈아 돌면서 "오늘" 날짜 블록이 하루 동안 여러 조각으로
// 흩어집니다(연속된 한 덩어리가 아니라 여러 군데). 그런데 이 함수는 날짜가 바뀌는 지점마다
// map.set()으로 "그 날짜의 범위"를 덮어썼어서, 같은 날짜 블록이 여러 개면 스캔하다가 가장
// 마지막에 만난 블록 하나만 남고 앞의 블록들은 조용히 사라졌습니다 — 그래서 매장이 22개
// 다 있는데도 마지막 블록에 담긴 매장 1곳만 읽힌 것입니다. 이제 날짜별로 블록을 배열로
// 전부 모아서, 그 블록들을 다 읽어 합칩니다(가까이 있는 블록은 합쳐서 읽어 API 호출 수를
// 줄임 — 완전히 안 붙어있어도 사이 간격이 좁으면 어차피 한 번에 읽는 게 더 쌉니다).
async function findDailyHistoryRowRangesForDates(
  historyId: string,
  dateKeys: string[]
): Promise<Map<string, { start: number; end: number }[]>> {
  const wanted = new Set(dateKeys);
  const map = new Map<string, { start: number; end: number }[]>();
  const pushRange = (dateKey: string, range: { start: number; end: number }) => {
    const list = map.get(dateKey);
    if (list) list.push(range);
    else map.set(dateKey, [range]);
  };
  try {
    const dateCol = await getSheetValuesById(historyId, DAILY_HISTORY_SHEET, "A:A");
    if (!dateCol.length) return map;
    let curDate = "";
    let curStart = -1;
    for (let i = 1; i < dateCol.length; i++) {
      const d = normalizeDateKey(dateCol[i]?.[0]);
      if (d !== curDate) {
        if (curDate && wanted.has(curDate) && curStart !== -1) pushRange(curDate, { start: curStart + 1, end: i });
        curDate = d;
        curStart = i;
      }
    }
    if (curDate && wanted.has(curDate) && curStart !== -1) pushRange(curDate, { start: curStart + 1, end: dateCol.length });
    return map;
  } catch {
    return map;
  }
}

// 서로 가까운(간격 300행 이하) 범위는 하나로 합쳐서 읽습니다 — 완전히 붙어있지 않아도
// 별도 API 호출 한 번보다 몇백 행 더 읽는 쪽이 훨씬 저렴합니다.
function mergeNearbyRanges(ranges: { start: number; end: number }[], maxGap = 300): { start: number; end: number }[] {
  if (!ranges.length) return [];
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [{ ...sorted[0] }];
  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1];
    const cur = sorted[i];
    if (cur.start - last.end <= maxGap) {
      last.end = Math.max(last.end, cur.end);
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

// MARK 2026-09-14: 매장 탭(buildStoreCards)이 45일치 날짜를 한 번에 요청하면서, 여기가
// 범위별로 순차(await 하나씩)로 읽던 게 새로운 병목이 됐습니다 — 블록이 여러 개면(과거 날짜는
// 보통 붙어있어서 합쳐지지만, "오늘"은 흩어져 있을 수 있음) 그 개수만큼 네트워크 왕복이
// 직렬로 쌓입니다. 병렬로 한 번에 요청하도록 바꿉니다(같은 횟수의 API 호출, 훨씬 빠름).
async function readDailyHistoryBlock(historyId: string, ranges: { start: number; end: number }[] | undefined): Promise<FlatDailyHistoryRow[]> {
  if (!ranges || !ranges.length) return [];
  const merged = mergeNearbyRanges(ranges);
  const chunks = await Promise.all(
    merged.map(async (range) => {
      const tailRows = await getSheetValuesById(historyId, DAILY_HISTORY_SHEET, `A${range.start}:ZZ${range.end}`).catch(() => [] as any[]);
      return expandAnyDailyHistoryRows([DAILY_HISTORY_HEADER, ...tailRows]);
    })
  );
  return chunks.flat();
}

// MARK 2026-12-27 소천님: 실시간 매출(Daily_Sales_History 하루치)도 PC 데이터 서버에 같이 둠 —
// 시트에 쓸 때(backfillFlatRows) 그날 전체 줄을 PC "dsh-YYYY-MM-DD"로 보내고, 읽을 땐 PC 먼저(없으면 시트).
// PC 30분 sync(/api/pc-db/sync)가 오늘·어제를 시트에서 다시 보내서 못 보낸 저장분을 맞춤.
export const dshPcName = (dateKey: string) => `dsh-${dateKey}`;
export async function pushDshDayToPc(dateKey: string, rows: FlatDailyHistoryRow[]) {
  const d = normalizeDateKey(dateKey);
  const dayRows = rows.filter((r) => normalizeDateKey(r.date) === d);
  if (!d || !dayRows.length) return { ok: false as const, error: "줄 없음" };
  const amount = dayRows.reduce((s, r) => s + num(r.amount), 0);
  return pcDbPut(dshPcName(d), dayRows, { date: d, rows: dayRows.length, amount }, 10000);
}
async function readDshDayFromPc(dateKey: string): Promise<FlatDailyHistoryRow[] | null> {
  const got = await pcDbGet<FlatDailyHistoryRow[]>(dshPcName(dateKey));
  return got && Array.isArray(got.data) && got.data.length ? got.data : null;
}
/** 시트에서 하루치를 다시 읽어 PC로 보냄(sync용) */
export async function resyncDshDayToPc(dateKey: string) {
  const historyId = getHistorySheetId();
  const ranges = await findDailyHistoryRowRangesForDates(historyId, [dateKey]);
  const rows = (await readDailyHistoryBlock(historyId, ranges.get(dateKey))).filter((r) => normalizeDateKey(r.date) === dateKey);
  if (!rows.length) return { ok: true as const, skipped: "시트에 없음" };
  return pushDshDayToPc(dateKey, rows);
}
export const dshReadSource: { last?: Record<string, "pc" | "sheet"> } = {};
/** 날짜별로 PC 먼저, 없는 날짜만 시트(A열 스캔은 필요할 때 한 번만) */
async function readDshDaysPcFirst(historyId: string, dateKeys: string[], lazyRanges?: () => Promise<Map<string, { start: number; end: number }[]>>) {
  const out = new Map<string, FlatDailyHistoryRow[]>();
  const src: Record<string, "pc" | "sheet"> = {};
  const pc = await Promise.all(dateKeys.map((d) => readDshDayFromPc(d).catch(() => null)));
  const missing = dateKeys.filter((d, i) => {
    if (pc[i]) { out.set(d, pc[i]!); src[d] = "pc"; return false; }
    return true;
  });
  if (missing.length) {
    const ranges = lazyRanges ? await lazyRanges() : await findDailyHistoryRowRangesForDates(historyId, missing);
    await Promise.all(missing.map(async (d) => {
      out.set(d, (await readDailyHistoryBlock(historyId, ranges.get(d))).filter((r) => normalizeDateKey(r.date) === d));
      src[d] = "sheet";
    }));
  }
  dshReadSource.last = { ...(dshReadSource.last || {}), ...src };
  return out;
}

// MARK 2026-09: 시간별 매출 기록(realtimeHourlySnapshot.ts)에서도 "오늘 누적" 데이터가
// 필요해서, readRealtimeOverview에 있던 "오늘자만 targeted로 읽기" 로직을 재사용 가능한
// 함수로 뽑아냈습니다.
export async function readTodayDailyHistoryRows(): Promise<{ today: string; rows: FlatDailyHistoryRow[] }> {
  const historyId = getHistorySheetId();
  const today = ymdKST();
  const rows = (await readDshDaysPcFirst(historyId, [today])).get(today) || [];
  return { today, rows };
}

// MARK 2026-09-14: 매장 탭(daily-briefing)의 "호조/부진 상품" 계산은 딱 두 날짜(대상일/비교일)의
// 품목 상세(품번/상품명 등)만 있으면 되는데, 여태 Daily_Sales_History 전체(A:ZZ)를 통째로 읽어서
// 펼치고 있었습니다 — 특별오퍼위크/실시간 탭에서 이미 겪은 것과 완전히 같은 패턴(시트가 커지면서
// 결국 타임아웃)입니다. 필요한 날짜 몇 개만 컬럼A 스캔으로 찾아서 그 구간만 읽고 펼칩니다.
export async function readDailyHistoryRowsForExactDates(dateKeys: string[]): Promise<FlatDailyHistoryRow[]> {
  const historyId = getHistorySheetId();
  const uniqueDates = Array.from(new Set(dateKeys.filter(Boolean)));
  if (!uniqueDates.length) return [];
  const ranges = await findDailyHistoryRowRangesForDates(historyId, uniqueDates);
  const allRanges = uniqueDates.flatMap((d) => ranges.get(d) || []);
  return readDailyHistoryBlock(historyId, allRanges);
}

// MARK 2026-09-11: 스페셜오퍼위크 실적 자동갱신(auto-special-offer-actuals)이 매일 Daily_Sales_History
// 전체(A:ZZ)를 통째로 읽어서 상세행으로 펼치고 있었습니다 — 9월 들어 시트가 계속 커지면서(특히
// 실시간 탭용 upsert가 10~15분마다 도는 뒤로 더 빠르게) 결국 응답이 타임아웃나기 시작했습니다
// (9월 5일 이후 갱신 안 됨 제보). 처음엔 "필요한 날짜들의 블록을 찾아서 그 구간만 읽는"
// 방식으로 고쳐봤는데, 그 블록 찾는 로직 자체가 컬럼A를 또 읽고 흩어진 조각마다 계산하고
// 하느라 오히려 복잡해지고 두 번이나 사고(0으로 덮어쓰기, 타임아웃)가 났습니다.
//
// 훨씬 단순하게 갑니다: 시트 크기(행 수)만 메타데이터로 가볍게 확인하고(데이터를 전혀 안
// 읽음, 항상 빠름), 그 끝에서부터 "최근 N행"만 딱 한 번에 읽습니다. Daily_Sales_History는
// 시간순으로 계속 쌓이는 구조라 최근 몇 달치는 항상 끝쪽에 있고, N을 충분히 넉넉하게
// (3만행) 잡아두면 흩어진 조각까지 포함해서 2026-07-01 이후는 거의 확실히 다 들어옵니다.
// API 호출이 정확히 2번(행 수 조회 1번 + 구간 읽기 1번)으로 고정되고, 데이터가 아무리
// 커지거나 흩어져 있어도 매번 딱 3만 행만 읽으므로 시간이 절대 늘어나지 않습니다.
const DATE_RANGE_TAIL_WINDOW_ROWS = 30000;

// MARK 2026-09-11c: 위 "최근 3만행만 읽기"로 API 호출은 2번으로 줄였는데도 여전히
// 타임아웃이 났습니다. 원인은 호출 횟수가 아니라 G열(상세JSON)이었던 것으로 보입니다 —
// 셀 하나가 최대 4만자라 3만행을 A:G로 읽으면 응답이 수십~수백MB에 달하고,
// expandAnyDailyHistoryRows()가 그걸 전부 JSON.parse해서 품목별로 펼치는 과정
// (행당 평균 150여 개 품목 → 최대 수백만 건)이 매우 무겁습니다.
// 그런데 압축행 자체에 이미 "일자+점포"별 총판매금액(E열)이 계산되어 들어있고
// (DAILY_HISTORY_HEADER 참고), 스페셜오퍼위크가 필요한 건 딱 그 값뿐입니다.
// 그래서 G열(상세JSON)은 아예 읽지도, 펼치지도 않고 A~E열만 직접 매핑합니다.
export type DailyAmountRow = { date: string; storeName: string; amount: number };

async function readDailyHistoryRowsForDateRangeInternal(startDate: string, endDate?: string) {
  const historyId = getHistorySheetId();
  const end = endDate || ymdKST();
  if (!startDate || startDate > end) {
    return { rows: [] as DailyAmountRow[], debug: { startDate, end, skipped: true } };
  }

  const totalRows = await getSheetRowCountById(historyId, DAILY_HISTORY_SHEET).catch(() => 0);
  if (!totalRows || totalRows < 2) {
    return { rows: [] as DailyAmountRow[], debug: { startDate, end, totalRows, error: "시트 행 수를 못 가져왔거나 데이터가 없습니다." } };
  }

  const tailStart = Math.max(2, totalRows - DATE_RANGE_TAIL_WINDOW_ROWS + 1); // 2행부터(1행=헤더)
  // A~E열만 읽습니다: 일자/점포/품목수/총판매수량/총판매금액. G열(상세JSON, 셀당 최대 4만자)은
  // 아예 요청 범위에서 빠지므로 응답 크기와 파싱 비용이 크게 줄어듭니다.
  const tailRaw = await getSheetValuesById(historyId, DAILY_HISTORY_SHEET, `A${tailStart}:E${totalRows}`).catch(() => [] as any[]);

  const rawRows: DailyAmountRow[] = [];
  for (const row of tailRaw) {
    const date = normalizeDateKey(row?.[0]);
    const storeName = text(row?.[1]);
    if (!date || !storeName) continue;
    rawRows.push({ date, storeName, amount: num(row?.[4]) });
  }

  // MARK 2026-11-18: 시트가 3만 행을 넘으면서(2026-11 기준 31,396행) 맨 앞쪽(6~7월) 날짜가 "최근 3만 행" 밖으로 밀려나
  // 스페셜오퍼위크 7월 실적이 0으로 덮어써지던 문제 — 창이 startDate까지 못 닿으면 그 앞 행들(A~E열만, 가벼움)도 마저 읽음.
  let extraRead = 0;
  const earliestInTail = rawRows.reduce((min, r) => (!min || r.date < min ? r.date : min), "");
  if (tailStart > 2 && (!earliestInTail || earliestInTail > startDate)) {
    const head = await getSheetValuesById(historyId, DAILY_HISTORY_SHEET, `A2:E${tailStart - 1}`).catch(() => [] as any[]);
    extraRead = head.length;
    for (const row of head) {
      const date = normalizeDateKey(row?.[0]);
      const storeName = text(row?.[1]);
      if (!date || !storeName) continue;
      rawRows.push({ date, storeName, amount: num(row?.[4]) });
    }
  }
  const rows = rawRows.filter((r) => r.date >= startDate && r.date <= end);

  const sample = (arr: DailyAmountRow[]) => arr.map((r) => ({ date: r.date, storeName: r.storeName, amount: r.amount }));
  const earliestDateInTail = rawRows.length
    ? rawRows.reduce((min, r) => (r.date < min ? r.date : min), rawRows[0].date)
    : "";

  return {
    rows,
    debug: {
      startDate,
      end,
      totalRowsInSheet: totalRows,
      tailWindowRows: DATE_RANGE_TAIL_WINDOW_ROWS,
      tailStart,
      tailRowsRead: tailRaw.length,
      sampleFirst5OfTail: sample(rawRows.slice(0, 5)),
      sampleLast5OfTail: sample(rawRows.slice(-5)),
      earliestDateInTail, // 이게 startDate보다 늦으면 창을 더 넓혀야 할 수도 있음
      windowFullyCoversStartDate: !earliestDateInTail || earliestDateInTail <= startDate,
      extraHeadRowsRead: extraRead,
      rawRowsBeforeFilter: rawRows.length,
      rowsAfterFilter: rows.length,
    },
  };
}

export async function readDailyHistoryRowsForDateRange(startDate: string, endDate?: string): Promise<DailyAmountRow[]> {
  const { rows } = await readDailyHistoryRowsForDateRangeInternal(startDate, endDate);
  return rows;
}

// 진단용 — 위와 똑같이 동작하지만 어느 단계에서 데이터가 사라지는지 보여주는 debug를 같이 반환합니다.
export async function readDailyHistoryRowsForDateRangeWithDebug(startDate: string, endDate?: string) {
  return readDailyHistoryRowsForDateRangeInternal(startDate, endDate);
}

function kstDateKeyOffset(offsetDays: number) {
  const now = new Date();
  const kst = new Date(now.toLocaleString("en-US", { timeZone: "Asia/Seoul" }));
  kst.setDate(kst.getDate() + offsetDays);
  const y = kst.getFullYear();
  const m = String(kst.getMonth() + 1).padStart(2, "0");
  const d = String(kst.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export type RealtimeStockIssue = {
  storeName: string;
  styleCode: string;
  productName: string;
  colorCode: string;
  colorName: string;
  baselineStock: number;
  todaySold: number;
  estimatedStock: number;
};

export async function readRealtimeOverview() {
  const historyId = getHistorySheetId();
  const today = ymdKST();
  // 최대 7일 전까지 거슬러 올라가며 재고 스냅샷이 있는 가장 최근 날짜를 찾습니다
  // (평소엔 "어제" 날짜에 있음 — daily-snapshot.js가 새벽에 전일자로 저장하기 때문).
  const lookbackDates = Array.from({ length: 7 }, (_, i) => kstDateKeyOffset(-(i + 1)));
  // MARK 2026-12-27: PC 먼저(오늘·어제), 없는 날짜만 시트 — A열 스캔은 시트가 필요할 때 한 번만
  let rangesP: Promise<Map<string, { start: number; end: number }[]>> | null = null;
  const lazyRanges = () => (rangesP ||= findDailyHistoryRowRangesForDates(historyId, [today, ...lookbackDates]));
  const first = await readDshDaysPcFirst(historyId, [today, lookbackDates[0]], lazyRanges);
  const todayRows = first.get(today) || [];

  let baselineDate = "";
  let baselineRows: FlatDailyHistoryRow[] = [];
  for (const dateKey of lookbackDates) {
    const rows = first.get(dateKey) || (await readDshDaysPcFirst(historyId, [dateKey], lazyRanges)).get(dateKey) || [];
    if (rows.length && rows.some((r) => num(r.stock) > 0)) {
      baselineDate = dateKey;
      baselineRows = rows;
      break;
    }
  }

  const comboKey = (storeName: string, styleCode: string, colorCode: string) => `${storeName}__${styleCode}__${colorCode}`;

  const baselineMap = new Map<string, { storeName: string; styleCode: string; productName: string; colorCode: string; colorName: string; stock: number }>();
  for (const r of baselineRows) {
    const key = comboKey(r.storeName, r.styleCode, r.colorCode);
    const existing = baselineMap.get(key);
    if (existing) existing.stock += num(r.stock);
    else baselineMap.set(key, { storeName: r.storeName, styleCode: r.styleCode, productName: r.productName, colorCode: r.colorCode, colorName: r.colorName, stock: num(r.stock) });
  }

  const todaySoldMap = new Map<string, number>();
  for (const r of todayRows) {
    const key = comboKey(r.storeName, r.styleCode, r.colorCode);
    todaySoldMap.set(key, (todaySoldMap.get(key) || 0) + num(r.qty));
  }

  const stockIssues: RealtimeStockIssue[] = Array.from(baselineMap.entries())
    .map(([key, base]) => {
      const todaySold = todaySoldMap.get(key) || 0;
      return { ...base, baselineStock: base.stock, todaySold, estimatedStock: base.stock - todaySold };
    })
    .filter((item) => item.todaySold > 0 && item.estimatedStock <= Math.max(item.todaySold * 2, 3))
    .sort((a, b) => a.estimatedStock - b.estimatedStock)
    .slice(0, 30);

  const totalDailySales = todayRows.reduce((sum, r) => sum + num(r.qty), 0);
  const totalDailyAmount = todayRows.reduce((sum, r) => sum + num(r.amount), 0);
  const activeChannels = new Set(todayRows.filter((r) => num(r.qty) > 0).map((r) => r.storeName)).size;
  const activeProducts = new Set(todayRows.filter((r) => num(r.qty) > 0).map((r) => r.styleCode)).size;

  // MARK 2026-11-11: "매출 미발생 매장" 카드 — 매장이 보통 10:30 오픈이라 11:30(KST)부터 집계.
  // 대상 매장 = 새벽 재고 스냅샷에 재고가 있는 매장(=운영 중인 오프라인 매장) + 오늘 행이 있는 매장.
  // 그중 오늘 판매수량이 아직 0인 매장을 보여주고, 매출이 생기면 목록에서 빠짐.
  const kstNow = new Date(Date.now() + 9 * 3600 * 1000);
  const kstMinutes = kstNow.getUTCHours() * 60 + kstNow.getUTCMinutes();
  const noSalesCheckFrom = "11:30";
  const noSalesCheckActive = kstMinutes >= 11 * 60 + 30;
  // MARK 2026-12-22: 배민 매장 판매는 원래 매장 판매로 봄(배민만 팔린 날도 "미발생"에서 빠짐)
  const shownName = (n: string) => (isBaeminStoreName(n) ? baeminParentStoreName(n) : n);
  const soldStores = new Set(todayRows.filter((r) => num(r.qty) > 0).map((r) => shownName(r.storeName)));
  const stockByStore = new Map<string, number>();
  for (const r of baselineRows) stockByStore.set(r.storeName, (stockByStore.get(r.storeName) || 0) + num(r.stock));
  // 매출탭 점포 목록 중 당일 매출이 실시간으로 들어오는 매장만(위탁·용인 인샵, 매장주문/반품 같은 가상 채널 제외)
  const universe = new Set<string>(
    [...Array.from(stockByStore.entries()).filter(([, st]) => st > 0).map(([n]) => shownName(n)), ...todayRows.map((r) => shownName(r.storeName))].filter((n) =>
      REALTIME_STORE_KEYS.has(normalizeWhitelistStoreKey(n))
    )
  );
  const noSalesStores = Array.from(universe)
    .filter((n) => n && !soldStores.has(n))
    .sort((a, b) => a.localeCompare(b, "ko"));
  const totalStoreCount = universe.size;

  // MARK 2026-12-22: 배민 매장은 원래 매장 줄에 합침(baeminAmount·baeminSales = 그중 배민)
  const topChannels = Array.from(
    todayRows.reduce((map, r) => {
      const bm = isBaeminStoreName(r.storeName);
      const key = shownName(r.storeName);
      if (!map.has(key)) map.set(key, { channelName: key, dailySales: 0, dailyAmount: 0, baeminSales: 0, baeminAmount: 0, skuCount: new Set() });
      const bucket = map.get(key);
      bucket.dailySales += num(r.qty);
      bucket.dailyAmount += num(r.amount);
      if (bm) { bucket.baeminSales += num(r.qty); bucket.baeminAmount += num(r.amount); }
      if (num(r.qty) > 0) bucket.skuCount.add(r.styleCode);
      return map;
    }, new Map()).values()
  ).map((x: any) => ({ ...x, skuCount: x.skuCount.size }))
   // MARK 2026-09-12: "매장별 순위가 수량 기준으로 되어있는데 금액 기준으로" 요청 —
   // 실시간 탭의 "매장별 오늘 매출 순위"는 매출금액(dailyAmount) 기준으로 정렬합니다.
   .sort((a: any, b: any) => b.dailyAmount - a.dailyAmount)
   .slice(0, 30);

  // MARK: "오늘 잘 팔리는 상품 TOP10" — 재고 이슈 자리에 있던 걸 여기로 옮기면서 추가.
  const topProducts = Array.from(
    todayRows.reduce((map, r) => {
      const key = `${r.styleCode}__${r.productName}`;
      if (!map.has(key)) map.set(key, { styleCode: r.styleCode, productName: r.productName, dailySales: 0, dailyAmount: 0 });
      const bucket = map.get(key);
      bucket.dailySales += num(r.qty);
      bucket.dailyAmount += num(r.amount);
      return map;
    }, new Map()).values()
  ).sort((a: any, b: any) => b.dailySales - a.dailySales).slice(0, 10);

  // MARK 2026-12-22 소천님: 실시간 탭 맨 아래 배민 상세(매장별·팔린 상품·반품)
  const bmRows = todayRows.filter((r) => isBaeminStoreName(r.storeName) && (num(r.qty) || num(r.amount)));
  const bmStores = new Map<string, { storeName: string; parentName: string; qty: number; amount: number; returnQty: number; returnAmount: number; styles: Set<string> }>();
  for (const r of bmRows) {
    const s = bmStores.get(r.storeName) || { storeName: r.storeName, parentName: baeminParentStoreName(r.storeName), qty: 0, amount: 0, returnQty: 0, returnAmount: 0, styles: new Set<string>() };
    s.qty += num(r.qty);
    s.amount += num(r.amount);
    if (num(r.qty) < 0) { s.returnQty += -num(r.qty); s.returnAmount += -num(r.amount); }
    if (num(r.qty) > 0) s.styles.add(r.styleCode);
    bmStores.set(r.storeName, s);
  }
  const parentAmount = new Map<string, number>();
  for (const c of topChannels as any[]) parentAmount.set(c.channelName, c.dailyAmount);
  const baemin = {
    totalQty: bmRows.reduce((x, r) => x + num(r.qty), 0),
    totalAmount: bmRows.reduce((x, r) => x + num(r.amount), 0),
    returnQty: bmRows.reduce((x, r) => x + (num(r.qty) < 0 ? -num(r.qty) : 0), 0),
    stores: Array.from(bmStores.values())
      .map((s) => ({ ...s, styles: s.styles.size, parentTotal: parentAmount.get(s.parentName) || 0 }))
      .sort((a, b) => b.amount - a.amount),
    items: bmRows
      .map((r) => ({ storeName: baeminParentStoreName(r.storeName), styleCode: r.styleCode, productName: r.productName, colorCode: r.colorCode, colorName: r.colorName, size: r.size, qty: num(r.qty), amount: num(r.amount) }))
      .sort((a, b) => b.amount - a.amount),
  };

  return {
    today,
    generatedAt: new Date().toISOString(),
    baemin,
    totalDailySales,
    totalDailyAmount,
    activeChannels,
    activeProducts,
    noSalesCheckActive,
    noSalesCheckFrom,
    noSalesStores,
    totalStoreCount,
    topChannels,
    topProducts,
    stockBaselineDate: baselineDate,
    stockIssues,
  };
}

// MARK 6.6: 데이터 폭증 방지를 위해 "일자+점포"당 한 줄만 쓰고,
// 품번/칼라/사이즈 상세는 JSON 문자열 하나에 몰아서 저장합니다.
// 기존 방식(조합마다 한 줄, 하루 약 2만 셀)보다 셀 수가 대폭 줄어듭니다.
export const DAILY_HISTORY_HEADER = [
  "일자",
  "점포",
  "품목수",
  "총판매수량",
  "총판매금액",
  "총재고",
  "상세JSON",
];

type DailyDetailEntry = {
  styleCode: string;
  productName: string;
  colorCode: string;
  colorName: string;
  size: string;
  qty: number;
  amount: number;
  stock: number;
  stockUpdatedAt?: string; // MARK 6.72: 재고 값이 마지막으로 갱신된 시각(ISO). stock-refresh.js가 채움.
};

export type FlatDailyHistoryRow = {
  date: string;
  storeName: string;
  styleCode: string;
  productName: string;
  colorCode: string;
  colorName: string;
  size: string;
  qty: number;
  amount: number;
  stock: number;
  stockUpdatedAt?: string;
};

function detailKey(date: string, storeName: string, item: { styleCode: string; colorCode: string; size: string }) {
  return `${date}__${storeName}__${item.styleCode}__${item.colorCode}__${item.size}`;
}

// 기존(구형) 행 형식인지 압축(JSON) 형식인지 헤더로 판별합니다.
export function isCompactDailyHistoryHeader(header: any[]) {
  return (header || []).some((cell) => {
    const n = normalize(text(cell));
    return n.includes("상세json") || n === normalize("상세JSON") || n.includes("json");
  });
}

// 압축(JSON) 형식 행 → 기존에 쓰던 것과 동일한 평면(flat) 행 구조로 펼칩니다.
// 나머지 코드(RT 엔진, 성과분석, 대시보드)는 이 평면 구조만 알면 되므로 손댈 필요가 없습니다.
export function expandCompactDailyHistoryRows(rows: any[][]): FlatDailyHistoryRow[] {
  if (!rows.length) return [];
  const header = rows[0] || [];
  const dateCol = findCol(header, ["일자", "날짜"], 0);
  const storeCol = findCol(header, ["점포", "점포명"], 1);
  const jsonCol = findCol(header, ["상세json", "상세", "json"], 6);

  const out: FlatDailyHistoryRow[] = [];
  for (const row of rows.slice(1)) {
    const date = text(row[dateCol]);
    const storeName = text(row[storeCol]);
    if (!date || !storeName) continue;

    let items: any[] = [];
    try {
      const raw = text(row[jsonCol]);
      items = raw ? JSON.parse(raw) : [];
    } catch {
      items = [];
    }
    if (!Array.isArray(items)) continue;

    for (const item of items) {
      out.push({
        date: normalizeDateKey(date),
        storeName,
        styleCode: text(item?.styleCode),
        productName: text(item?.productName),
        colorCode: text(item?.colorCode),
        colorName: text(item?.colorName),
        size: text(item?.size),
        qty: num(item?.qty),
        amount: num(item?.amount),
        stock: num(item?.stock),
        stockUpdatedAt: item?.stockUpdatedAt ? text(item.stockUpdatedAt) : undefined,
      });
    }
  }
  return out;
}

// 기존(구형, 조합마다 한 줄) 행 형식을 평면 행 구조로 변환합니다. (마이그레이션/하위호환용)
function expandLegacyDailyHistoryRows(rows: any[][]): FlatDailyHistoryRow[] {
  if (!rows.length) return [];
  const header = rows[0] || [];
  const dateCol = findCol(header, ["일자", "날짜"], 0);
  const storeCol = findCol(header, ["점포", "점포명"], 1);
  const styleCol = findCol(header, ["스타일", "품번"], 2);
  const productCol = findCol(header, ["스타일명", "상품명"], 3);
  const colorCol = findCol(header, ["칼라", "컬러"], 4);
  const colorNameCol = findCol(header, ["칼라명", "컬러명"], 5);
  const sizeCol = findCol(header, ["사이즈"], 6);
  const qtyCol = findCol(header, ["판매수량", "수량"], 7);
  const amountCol = findCol(header, ["판매금액", "금액"], 8);
  const stockCol = findCol(header, ["재고"], 9);

  return rows.slice(1)
    .map((row) => ({
      date: normalizeDateKey(text(row[dateCol])),
      storeName: text(row[storeCol]),
      styleCode: text(row[styleCol]),
      productName: text(row[productCol]),
      colorCode: text(row[colorCol]),
      colorName: text(row[colorNameCol]),
      size: text(row[sizeCol]),
      qty: num(row[qtyCol]),
      amount: num(row[amountCol]),
      stock: num(row[stockCol]),
    }))
    .filter((r) => r.date && r.storeName && r.styleCode);
}

// 시트에 이미 있는 행(구형이든 압축형이든)을 전부 평면 행으로 펼칩니다.
export function expandAnyDailyHistoryRows(rows: any[][]): FlatDailyHistoryRow[] {
  if (!rows.length) return [];
  const header = rows[0] || [];
  return isCompactDailyHistoryHeader(header) ? expandCompactDailyHistoryRows(rows) : expandLegacyDailyHistoryRows(rows);
}

// 평면 행 목록을 "일자+점포"당 한 줄인 압축 형식으로 다시 묶습니다.
// 구글시트 셀 하나는 5만자 제한이 있습니다. 그 아래로 안전마진을 두고 자릅니다.
const MAX_CELL_CHARS = 40000;

// 한 그룹(날짜+점포)의 상세 항목을 JSON 문자열 길이 기준으로 여러 덩어리로 나눕니다.
// (품목수가 아주 많은 매장에서도 셀 하나가 5만자를 넘지 않도록)
function chunkDetailEntriesBySize(items: DailyDetailEntry[], maxChars = MAX_CELL_CHARS): DailyDetailEntry[][] {
  const chunks: DailyDetailEntry[][] = [];
  let current: DailyDetailEntry[] = [];
  let currentLen = 2; // "[]"

  for (const item of items) {
    const addLen = JSON.stringify(item).length + 1; // +1 for comma separator
    if (current.length && currentLen + addLen > maxChars) {
      chunks.push(current);
      current = [];
      currentLen = 2;
    }
    current.push(item);
    currentLen += addLen;
  }
  if (current.length) chunks.push(current);
  return chunks;
}

export function buildCompactDailyHistoryRows(flatRows: FlatDailyHistoryRow[]): any[][] {
  const groups = new Map<string, { date: string; storeName: string; items: DailyDetailEntry[] }>();

  for (const r of flatRows) {
    const groupKey = `${r.date}__${r.storeName}`;
    if (!groups.has(groupKey)) groups.set(groupKey, { date: r.date, storeName: r.storeName, items: [] });
    groups.get(groupKey)!.items.push({
      styleCode: r.styleCode,
      productName: r.productName,
      colorCode: r.colorCode,
      colorName: r.colorName,
      size: r.size,
      qty: r.qty,
      amount: r.amount,
      stock: r.stock,
      stockUpdatedAt: r.stockUpdatedAt,
    });
  }

  return Array.from(groups.values())
    .sort((a, b) => (a.date === b.date ? a.storeName.localeCompare(b.storeName) : a.date.localeCompare(b.date)))
    .flatMap((g) => {
      // 날짜+점포당 원래는 한 줄이지만, 품목수가 많아 JSON이 너무 커지면
      // 같은 날짜+점포로 여러 줄에 나눠 씁니다. 읽을 때(expandCompactDailyHistoryRows)는
      // 어차피 날짜+점포별로 모든 줄의 항목을 합쳐서 펼치므로 여러 줄이어도 문제 없습니다.
      const chunks = chunkDetailEntriesBySize(g.items);
      return chunks.map((chunk) => {
        const totalQty = chunk.reduce((s, i) => s + num(i.qty), 0);
        const totalAmount = chunk.reduce((s, i) => s + num(i.amount), 0);
        const totalStock = chunk.reduce((s, i) => s + num(i.stock), 0);
        return [g.date, g.storeName, chunk.length, totalQty, totalAmount, totalStock, JSON.stringify(chunk)];
      });
    });
}

function buildDailyHistoryRows(daily: any): FlatDailyHistoryRow[] {
  const grouped = new Map<string, FlatDailyHistoryRow>();

  for (const item of daily.items || []) {
    const qty = num(item.dailySales);
    const amount = num(item.dailyAmount);

    // 핵심: 판매가 발생한 컬러/사이즈만 저장합니다.
    // 주간판매/누적판매만 있거나 재고만 있는 행은 저장하지 않습니다.
    if (!qty && !amount) continue;

    const date = toDateText(item.sourceDate || daily.sourceDate || ymdKST());
    const storeName = text(item.channelName);
    const styleCode = text(item.styleCode);
    const productName = text(item.productName);
    const colorCode = text(item.colorCode);
    const colorName = text(item.colorName);
    const size = text(item.size);

    if (!date || !storeName || !styleCode || !productName) continue;

    const key = detailKey(date, storeName, { styleCode, colorCode, size });
    if (!grouped.has(key)) {
      grouped.set(key, { date, storeName, styleCode, productName, colorCode, colorName, size, qty: 0, amount: 0, stock: 0 });
    }

    const row = grouped.get(key)!;
    row.qty += qty;
    row.amount += amount;
    row.stock += num(item.stock);
  }

  return Array.from(grouped.values());
}

// MARK 6.6.1: 안전한 교체(clear+write 대신 write-new + 검증 + 이름바꾸기).
// 절대로 기존 Daily_Sales_History를 먼저 지우지 않습니다. 새 시트에 다 쓰고 나서
// 수량/금액/건수를 검증한 뒤에만 이름을 바꿔서 교체합니다. 검증에 실패하면 원본은 그대로 남습니다.
export async function safeWriteCompactDailyHistory(spreadsheetId: string, flatRows: FlatDailyHistoryRow[]) {
  const compactRows = buildCompactDailyHistoryRows(flatRows);
  const expectedRecordCount = flatRows.length;
  const expectedQty = flatRows.reduce((s, r) => s + num(r.qty), 0);
  const expectedAmount = flatRows.reduce((s, r) => s + num(r.amount), 0);

  // MARK 6.104: 예전엔 "임시 시트를 새로 만들어서 써보고, 다시 읽어서 검증하고, 이름을
  // 바꿔서 교체"하는 방식이었습니다. 안전하긴 한데, 그 순간엔 [기존 시트]+[새 임시 시트]가
  // 동시에 존재해서 워크북 전체 셀 수가 일시적으로 거의 2배가 됩니다. Daily_Sales_History가
  // 계속 커지면서 이 "2배"조차 1000만 셀을 넘기기 시작해서(2026-08-17), 백업 정리(6.101)만으론
  // 더 이상 부족해졌습니다. 그래서 구글시트를 한 번도 새로 만들지 않고, 지금 갖고 있는
  // compactRows를 바로 다시 펼쳐서(네트워크 왕복 없이 메모리 안에서) 검증한 뒤, 기존 시트
  // "제자리에" 덮어씁니다 — 새 시트가 안 생기니 셀 수가 순간적으로도 부풀지 않습니다.
  const verifyFlat = expandCompactDailyHistoryRows([DAILY_HISTORY_HEADER, ...compactRows]);
  const verifyQty = verifyFlat.reduce((s, r) => s + num(r.qty), 0);
  const verifyAmount = verifyFlat.reduce((s, r) => s + num(r.amount), 0);
  const countOk = verifyFlat.length === expectedRecordCount;
  const qtyOk = Math.abs(verifyQty - expectedQty) < 0.01;
  const amountOk = Math.abs(verifyAmount - expectedAmount) < 1;

  if (!countOk || !qtyOk || !amountOk) {
    // 검증 실패: 아직 구글시트를 전혀 안 건드렸으므로(메모리 안에서만 확인) 원본은 그대로입니다.
    throw new Error(
      `Daily_Sales_History 저장 검증 실패로 중단했습니다(원본은 그대로 보존됨). ` +
      `기대값: 건수 ${expectedRecordCount}/수량 ${expectedQty}/금액 ${expectedAmount}, ` +
      `실제값: 건수 ${verifyFlat.length}/수량 ${verifyQty}/금액 ${verifyAmount}`
    );
  }

  await ensureSheetExistsById(spreadsheetId, DAILY_HISTORY_SHEET, DAILY_HISTORY_HEADER);
  await safeReplaceSheetValuesById(spreadsheetId, DAILY_HISTORY_SHEET, [DAILY_HISTORY_HEADER, ...compactRows]);

  return {
    recordCount: expectedRecordCount,
    compactRowCount: compactRows.length,
    totalQty: expectedQty,
    totalAmount: expectedAmount,
    backupSheetName: "",
  };
}

export async function saveDailySalesToHistory(data?: any, source = "manual") {
  const daily = data || await readDailySalesFromMarkDb();
  const saveId = makeDailySnapshotId();
  const savedAt = new Date().toLocaleString("ko-KR", { timeZone: "Asia/Seoul" });
  const snapshotDate = ymdKST();
  const newFlatRows = buildDailyHistoryRows(daily);

  // MARK 6.112: 예전엔 여기서 직접 전체 히스토리를 읽어서 합치고 있었는데(이게 항상 "오늘"
  // 하루치만 다루는 append 작업이라), backfillFlatRows(mode:"append")로 넘기면 그 함수가
  // 자동으로 "오늘 날짜 행만 콕 집어서" 처리하는 가벼운 경로를 타게 됩니다 — 로직은 완전히
  // 동일(같은 일자/점포/스타일/칼라/사이즈는 중복 저장 안 함)하고, 전체 역사를 안 읽어서 훨씬 가볍습니다.
  if (!newFlatRows.length) {
    return {
      saveId,
      savedAt,
      snapshotDate,
      source,
      mode: "sales-only-color-size-compact-json",
      parsedRows: 0,
      rows: 0,
      skippedRows: 0,
      totalDailySales: daily.totalDailySales || 0,
      totalDailyAmount: daily.totalDailyAmount || 0,
      compactRowCount: 0,
      flatRowCount: 0,
    };
  }

  const writeResult = await backfillFlatRows(newFlatRows, { mode: "append" });

  return {
    saveId,
    savedAt,
    snapshotDate,
    source,
    mode: "sales-only-color-size-compact-json",
    parsedRows: newFlatRows.length,
    rows: writeResult.newRows,
    skippedRows: writeResult.skippedRows,
    totalDailySales: daily.totalDailySales || 0,
    totalDailyAmount: daily.totalDailyAmount || 0,
    compactRowCount: writeResult.compactRowCount,
    flatRowCount: writeResult.flatRowCount,
  };
}

// MARK 6.48: 과거 파일 백필용 — saveDailySalesToHistory와 달리, 같은 날짜의 기존 행이 있으면
// "건너뛰지 않고 통째로 교체"합니다. 예전(금액 없던 시절)에 저장된 부정확한 값을 새로
// 업로드한 정확한 값으로 덮어쓰기 위한 용도입니다.
export async function backfillDailySalesForDate(data: any) {
  const newFlatRows = buildDailyHistoryRows(data);
  if (!newFlatRows.length) throw new Error("업로드한 파일에서 저장할 판매 데이터를 찾지 못했습니다.");
  return backfillFlatRows(newFlatRows);
}

// MARK 6.53: ERP 스크래퍼처럼 이미 "일자/매장/품번/컬러/사이즈/수량/금액" 형태로 만들어진
// flat row를 직접 받는 버전.
// MARK 6.71: 재고 갱신(stock-refresh, 15분)과 매출 갱신(sales-refresh, 40분)이 같은
// "오늘" 날짜를 각자 따로 갱신하게 되면서 모드를 3가지로 나눴습니다:
//   - "replace"(기본): 그 날짜의 기존 행을 통째로 교체. 새벽 배치처럼 완전한 하루치를
//     한 번에 올릴 때 씀 (daily-snapshot.js).
//   - "append": 기존 행은 그대로 두고, 없는 키만 추가. 청크 업로드 2번째 청크부터 씀.
//   - "upsert": 키가 이미 있으면 onlyFields로 지정한 필드만 갱신(나머지 필드는 안 건드림),
//     없으면 새로 만듦. stock-refresh는 onlyFields:["stock"], sales-refresh는
//     onlyFields:["qty","amount"]로 보내서 서로의 값을 안 지우게 합니다.
// MARK 2026-09: "실시간 매출이 갑자기 리셋되었다" 사고 원인 — erp-agent의 run-loop.js
// (scrape.js+parse-and-upload.js)가 10분마다 "채널별 매출현황"을 통째로 다시 긁어서
// mode:"replace"로 그날 행을 전부 교체하는데, 이 화면은 원래 그 시점까지의 "누적" 매출을
// 보여줘야 정상입니다. 그런데 어느 한 사이클에서 ERP 페이지가 다 안 불러와진 채로(로딩 중,
// 세션 끊김, 일부 채널만 렌더된 상태 등) 스크래핑되면, 그 불완전한 스냅샷이 지금까지 쌓인
// 정상적인 누적 매출을 그대로 덮어써버립니다 — "리셋"처럼 보이는 이유. 하루 누적 매출은
// 정상적으로는 줄어들 수 없으므로, replace 교체 직전에 그 날짜의 기존 합계와 비교해서
// 크게(DROP_GUARD_RATIO 미만으로) 줄어드는 교체는 실수로 보고 막습니다.
const REPLACE_DROP_GUARD_MIN_AMOUNT = 3000; // 기존 금액이 이 밑이면(하루 시작 직후 등) 가드 안 함
const REPLACE_DROP_GUARD_RATIO = 0.6; // 새 값이 기존의 60% 미만이면 "리셋 의심"으로 막음

function replaceDropGuardMessage(dateKey: string, existingAmount: number, incomingAmount: number) {
  return (
    `${dateKey} 기존 누적매출(${Math.round(existingAmount).toLocaleString("ko-KR")}원)보다 훨씬 적은 값` +
    `(${Math.round(incomingAmount).toLocaleString("ko-KR")}원)으로 통째로 교체하려고 해서 막았습니다 — ` +
    `ERP 스크래핑이 이번엔 일부만 됐을 가능성이 큽니다(세션 끊김, 페이지 로딩 중 등). ` +
    `정말 이 값이 맞다면(예: 실제로 취소/환불이 많이 발생) mode 요청에 force:true를 추가해서 다시 보내주세요.`
  );
}

export async function backfillFlatRows(
  newFlatRows: FlatDailyHistoryRow[],
  options?: { mode?: "replace" | "append" | "upsert"; onlyFields?: (keyof FlatDailyHistoryRow)[]; append?: boolean; force?: boolean }
) {
  const spreadsheetId = getHistorySheetId();
  if (!newFlatRows.length) throw new Error("저장할 판매 데이터가 없습니다.");

  const mode = options?.mode || (options?.append ? "append" : "replace");
  const targetDates = new Set(newFlatRows.map((r) => r.date));

  // MARK 6.112: 실제 원인을 찾았습니다 — Daily_Sales_History가 압축행 4047개 안에 총
  // 630,520건(!)의 개별 판매기록을 담고 있어서, "오늘 것 525건만" 갱신하려 해도 예전 코드는
  // 매번 이 63만 건 전체를 메모리에 펼쳤다가 다시 합치고 있었습니다. 그래서 데이터가 쌓일수록
  // (특히 8월 들어 계속) 점점 무거워지다가 결국 OOM으로 죽기 시작한 것입니다.
  // upsert/replace/append 전부 실제로는 "하루치"만 건드리는 호출이 대부분이라(sales-refresh.js/
  // stock-refresh.js/daily-snapshot.js/backfill-sales-date.js 전부 한 번에 한 날짜), 그 경우엔
  // 전체 역사를 안 읽고 그 날짜에 해당하는 행만 콕 집어서 처리하는 새 경로로 보냅니다.
  // (여러 날짜를 한 번에 다루는 아주 드문 호출만 예전의 전체 읽기 경로로 남겨둡니다.)
  if (targetDates.size === 1) {
    const onlyFields = options?.onlyFields && options.onlyFields.length ? options.onlyFields : null;
    return upsertFlatRowsForSingleDate(spreadsheetId, [...targetDates][0], newFlatRows, mode, onlyFields, !!options?.force);
  }

  const existingRaw = await getSheetValuesById(spreadsheetId, DAILY_HISTORY_SHEET, "A:ZZ").catch(() => []);
  const existingFlatRows = expandAnyDailyHistoryRows(existingRaw || []);

  let mergedFlatRows: FlatDailyHistoryRow[];
  let newRowsCount = 0;
  let updatedRowsCount = 0;
  let replacedRows = 0;
  let skippedRows = 0;

  if (mode === "upsert") {
    const onlyFields = options?.onlyFields && options.onlyFields.length ? options.onlyFields : null;
    const existingByKey = new Map(existingFlatRows.map((r) => [detailKey(r.date, r.storeName, r), r]));
    for (const incoming of newFlatRows) {
      const key = detailKey(incoming.date, incoming.storeName, incoming);
      const existing = existingByKey.get(key);
      if (existing) {
        if (onlyFields) {
          for (const f of onlyFields) (existing as any)[f] = (incoming as any)[f];
        } else {
          Object.assign(existing, incoming);
        }
        updatedRowsCount++;
      } else {
        existingByKey.set(key, { ...incoming });
        newRowsCount++;
      }
    }
    mergedFlatRows = Array.from(existingByKey.values());
  } else if (mode === "append") {
    // 이미 들어간(일자+매장+품번+컬러+사이즈) 키는 건너뛰어서, 같은 청크가 재시도로
    // 두 번 들어와도 중복 저장되지 않게 합니다.
    const existingKeys = new Set(existingFlatRows.map((r) => detailKey(r.date, r.storeName, r)));
    const rowsToWrite = newFlatRows.filter((r) => !existingKeys.has(detailKey(r.date, r.storeName, r)));
    newRowsCount = rowsToWrite.length;
    skippedRows = newFlatRows.length - rowsToWrite.length;
    mergedFlatRows = [...existingFlatRows, ...rowsToWrite];
  } else {
    // replace
    if (!options?.force) {
      for (const dateKey of targetDates) {
        const existingAmount = existingFlatRows.filter((r) => r.date === dateKey).reduce((s, r) => s + num(r.amount), 0);
        const incomingAmount = newFlatRows.filter((r) => r.date === dateKey).reduce((s, r) => s + num(r.amount), 0);
        if (existingAmount >= REPLACE_DROP_GUARD_MIN_AMOUNT && incomingAmount < existingAmount * REPLACE_DROP_GUARD_RATIO) {
          throw new Error(replaceDropGuardMessage(dateKey, existingAmount, incomingAmount));
        }
      }
    }
    const keptRows = existingFlatRows.filter((r) => !targetDates.has(r.date));
    replacedRows = existingFlatRows.length - keptRows.length;
    newRowsCount = newFlatRows.length;
    mergedFlatRows = [...keptRows, ...newFlatRows];
  }

  const writeResult = await safeWriteCompactDailyHistory(spreadsheetId, mergedFlatRows);
  const pcPush: Record<string, any> = {};
  for (const d of targetDates) pcPush[d] = await pushDshDayToPc(d, mergedFlatRows).catch((e) => ({ ok: false, error: String(e?.message || e) }));

  return {
    pcPush,
    targetDates: Array.from(targetDates),
    replacedRows,
    newRows: newRowsCount,
    updatedRows: updatedRowsCount,
    skippedRows,
    compactRowCount: writeResult.compactRowCount,
    flatRowCount: mergedFlatRows.length,
  };
}

// MARK 6.112: "오늘 하루"만 건드리는 targeted upsert — 전체 시트를 안 읽습니다.
// 1) 날짜 열(A열)만 가볍게 읽어서 그 날짜에 해당하는 시트 행 번호를 찾고
// 2) 그 행들만 targeted로 읽어서(보통 매장 수만큼, 20~30줄) 펼치고
// 3) 새 데이터랑 합쳐서 그 행들만 다시 압축해 그 자리에 쓰고(모자라면 끝에 추가, 남으면 비움)
// 나머지 수십만 건의 과거 데이터는 아예 메모리에 올리지 않습니다.
async function upsertFlatRowsForSingleDate(
  spreadsheetId: string,
  targetDate: string,
  newFlatRows: FlatDailyHistoryRow[],
  mode: "replace" | "append" | "upsert",
  onlyFields: (keyof FlatDailyHistoryRow)[] | null,
  force = false
) {
  await ensureSheetExistsById(spreadsheetId, DAILY_HISTORY_SHEET, DAILY_HISTORY_HEADER);

  // 1) 날짜 열만 가볍게 읽습니다 (JSON 상세는 안 읽음 — 여기가 원래 무거웠던 부분).
  const dateColRaw = await getSheetValuesById(spreadsheetId, DAILY_HISTORY_SHEET, "A:A").catch(() => []);
  const matchingRowNumbers: number[] = []; // 1-based 시트 행번호(헤더 포함)
  for (let i = 1; i < dateColRaw.length; i++) {
    const raw = String(dateColRaw[i]?.[0] ?? "").trim();
    if (!raw) continue;
    if (normalizeDateKey(raw) === targetDate) matchingRowNumbers.push(i + 1);
  }

  // MARK 2026-09: replace 모드도 이제 기존 값을 읽습니다 — "리셋" 사고 이후로, 통째로
  // 교체하기 전에 기존 합계와 비교해서 크게 줄어드는 교체를 막기 위함입니다(아래 가드 참고).
  // 매장 수만큼(보통 20~30줄)만 읽으므로 여전히 가볍습니다.
  let existingFlatRows: FlatDailyHistoryRow[] = [];
  if (matchingRowNumbers.length) {
    const ranges = toContiguousRanges(matchingRowNumbers);
    const fetched: any[][] = [];
    for (const [start, end] of ranges) {
      const chunk = await getSheetValuesById(spreadsheetId, DAILY_HISTORY_SHEET, `A${start}:G${end}`).catch(() => []);
      fetched.push(...chunk);
    }
    existingFlatRows = expandCompactDailyHistoryRows([DAILY_HISTORY_HEADER, ...fetched]);
  }

  if (mode === "replace" && !force) {
    const existingAmount = existingFlatRows.reduce((s, r) => s + num(r.amount), 0);
    const incomingAmount = newFlatRows.reduce((s, r) => s + num(r.amount), 0);
    if (existingAmount >= REPLACE_DROP_GUARD_MIN_AMOUNT && incomingAmount < existingAmount * REPLACE_DROP_GUARD_RATIO) {
      throw new Error(replaceDropGuardMessage(targetDate, existingAmount, incomingAmount));
    }
  }

  // 2) 모드별로 그날 하루치 안에서만 합칩니다 (많아야 수천 건).
  let mergedForDate: FlatDailyHistoryRow[];
  let newRowsCount = 0;
  let updatedRowsCount = 0;
  let skippedRows = 0;

  if (mode === "upsert") {
    const existingByKey = new Map(existingFlatRows.map((r) => [detailKey(r.date, r.storeName, r), r]));
    for (const incoming of newFlatRows) {
      const key = detailKey(incoming.date, incoming.storeName, incoming);
      const existing = existingByKey.get(key);
      if (existing) {
        if (onlyFields) {
          for (const f of onlyFields) (existing as any)[f] = (incoming as any)[f];
        } else {
          Object.assign(existing, incoming);
        }
        updatedRowsCount++;
      } else {
        existingByKey.set(key, { ...incoming });
        newRowsCount++;
      }
    }
    mergedForDate = Array.from(existingByKey.values());
  } else if (mode === "append") {
    const existingKeys = new Set(existingFlatRows.map((r) => detailKey(r.date, r.storeName, r)));
    const rowsToWrite = newFlatRows.filter((r) => !existingKeys.has(detailKey(r.date, r.storeName, r)));
    newRowsCount = rowsToWrite.length;
    skippedRows = newFlatRows.length - rowsToWrite.length;
    mergedForDate = [...existingFlatRows, ...rowsToWrite];
  } else {
    // replace: 그날 기존 내용은 통째로 버리고 새 데이터로만 채웁니다.
    newRowsCount = newFlatRows.length;
    mergedForDate = newFlatRows;
  }

  const newCompactRows = buildCompactDailyHistoryRows(mergedForDate);

  // 3) 씁니다 — 기존 행 자리부터 채우고, 모자라면 끝에 추가, 남으면 지웁니다.
  const writeCount = Math.min(newCompactRows.length, matchingRowNumbers.length);
  const updates: { range: string; values: any[][] }[] = [];
  for (let i = 0; i < writeCount; i++) {
    updates.push({ range: `'${DAILY_HISTORY_SHEET}'!A${matchingRowNumbers[i]}:G${matchingRowNumbers[i]}`, values: [newCompactRows[i]] });
  }
  if (updates.length) await batchUpdateValuesById(spreadsheetId, updates);

  if (newCompactRows.length > matchingRowNumbers.length) {
    const extra = newCompactRows.slice(matchingRowNumbers.length);
    await appendValuesById(spreadsheetId, `'${DAILY_HISTORY_SHEET}'!A:G`, extra);
  } else if (matchingRowNumbers.length > newCompactRows.length) {
    // 압축 청크 수가 줄어든 경우(드묾) — 남는 옛 행들은 비웁니다.
    const leftover = matchingRowNumbers.slice(newCompactRows.length);
    for (const [start, end] of toContiguousRanges(leftover)) {
      await clearRangeById(spreadsheetId, DAILY_HISTORY_SHEET, `A${start}:G${end}`).catch(() => {});
    }
  }

  const pcPush = await pushDshDayToPc(targetDate, mergedForDate).catch((e) => ({ ok: false, error: String(e?.message || e) }));

  return {
    pcPush,
    targetDates: [targetDate],
    replacedRows: mode === "replace" ? matchingRowNumbers.length : 0,
    newRows: newRowsCount,
    updatedRows: updatedRowsCount,
    skippedRows,
    compactRowCount: newCompactRows.length,
    flatRowCount: mergedForDate.length,
  };
}

// 연속된 숫자들을 [시작,끝] 구간들로 묶습니다. 예: [3,4,5,9,10] → [[3,5],[9,10]]
function toContiguousRanges(sortedNumbers: number[]): [number, number][] {
  const nums = [...sortedNumbers].sort((a, b) => a - b);
  const ranges: [number, number][] = [];
  for (const n of nums) {
    const last = ranges[ranges.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else ranges.push([n, n]);
  }
  return ranges;
}
