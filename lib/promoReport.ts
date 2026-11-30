// MARK 2026-11-17: 주간 IMC 프로모션 결과 리포트 — 팀이 매주 월요일 엑셀로 만들던 "N월 N주차 판매실적"의 "프로모션총요약"을
// 대시보드 데이터(Daily_Sales_History)로 계산. 품번 목록은 MARK_DB "프로모션_품번"(lib/promoGroups.ts).
// 범위: 오프라인 채널(위탁·면세 포함) — 온라인·글로벌·기타·매장주문·매장반품은 뺌(팀 파일 판매DB와 같은 범위).
import { isOnlineChannel } from "@/lib/dailySales";
import { loadChannelMaster } from "@/lib/channelMaster";
import { getDailySourceSheetId, getSpreadsheetTitlesById, getSheetValuesById } from "@/lib/googleSheets";
import { pickDailySheetTitle } from "@/lib/dailySales";
import { readPromoItems, type PromoItem } from "@/lib/promoGroups";
import { readOfflineSalesRows } from "@/lib/salesSource";

// 판매 = PIP 과거 보관 시트(MARK_PIP_ARCHIVE) 1순위(2026-11-21부터 전 기간), 보관에 없는 날짜만 Daily_Sales_History — lib/salesSource.ts

const t = (v: any) => String(v ?? "").trim();
const n = (v: any) => {
  const x = Number(String(v ?? "").replace(/,/g, ""));
  return Number.isFinite(x) ? x : 0;
};

function addDays(ymd: string, days: number) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function mondayOf(ymd: string) {
  const d = new Date(`${ymd}T00:00:00Z`);
  const dow = (d.getUTCDay() + 6) % 7; // 월=0
  return addDays(ymd, -dow);
}
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const range7 = (start: string) => Array.from({ length: 7 }, (_, i) => addDays(start, i));

export function isPromoExcludedStore(storeName: string, master?: Map<string, any>) {
  const s = t(storeName);
  if (!s || /매장주문|매장반품/.test(s)) return true;
  // "오프라인_무신사(강남)" 같은 위탁 매장은 이름에 무신사가 있어도 오프라인(키워드 추측이 온라인으로 잘못 봤음, 2026-11-17 팀 파일 대조로 확인)
  if (/^오프라인_/.test(s)) return false;
  if (/외부판매|샘플|직원구매/.test(s)) return true;
  return isOnlineChannel(s, master as any);
}

type Agg = { qty: number; amount: number };
type WeekAgg = { byStyle: Map<string, Agg>; unitPrices: Map<string, Map<number, number>>; total: Agg; dates: string[]; datesWithData: string[]; online: Map<string, Agg>; onlineTotal: Agg };

async function aggregateWeek(start: string, styles: Set<string>, master: Map<string, any>): Promise<WeekAgg> {
  const dates = range7(start);
  // MARK 2026-11-21: 전 기간 PIP 보관(ERP 실제 금액·용인/무신사 포함) 1순위, 보관에 아직 없는 날짜만 Daily_Sales_History
  const { rows, onlineRows = [] } = await readOfflineSalesRows(dates, { online: true });
  // 온라인(참고, 2026-11-30 소천님): 채널명 "온라인_…" 판매 — 오프라인 합계·비중엔 안 넣음
  const online = new Map<string, Agg>();
  const onlineTotal: Agg = { qty: 0, amount: 0 };
  for (const r of onlineRows) {
    if (!dates.includes(r.date)) continue;
    onlineTotal.qty += r.qty; onlineTotal.amount += r.amount;
    const st = t(r.styleCode).toUpperCase();
    if (!styles.has(st)) continue;
    const a = online.get(st) || { qty: 0, amount: 0 };
    a.qty += r.qty; a.amount += r.amount;
    online.set(st, a);
  }
  const byStyle = new Map<string, Agg>();
  const unitPrices = new Map<string, Map<number, number>>(); // 스타일 → (개당 판매가 → 수량) — 현판가 추정용
  const total: Agg = { qty: 0, amount: 0 };
  const seenDates = new Set<string>();
  const excludedCache = new Map<string, boolean>();
  for (const r of rows) {
    if (!dates.includes(r.date)) continue;
    let ex = excludedCache.get(r.storeName);
    if (ex === undefined) {
      ex = isPromoExcludedStore(r.storeName, master);
      excludedCache.set(r.storeName, ex);
    }
    if (ex) continue;
    seenDates.add(r.date);
    total.qty += r.qty;
    total.amount += r.amount;
    const st = t(r.styleCode).toUpperCase();
    if (!styles.has(st)) continue;
    const a = byStyle.get(st) || { qty: 0, amount: 0 };
    a.qty += r.qty;
    a.amount += r.amount;
    byStyle.set(st, a);
    if (r.qty > 0 && r.amount > 0) {
      const unit = Math.round(r.amount / r.qty / 100) * 100;
      const m = unitPrices.get(st) || new Map<number, number>();
      m.set(unit, (m.get(unit) || 0) + r.qty);
      unitPrices.set(st, m);
    }
  }
  return { byStyle, unitPrices, total, dates, datesWithData: [...seenDates].sort(), online, onlineTotal };
}

// 소비자가: PIP(스타일별 채널별, 금액) 마스터 열 20(판매가) — 팀 파일의 "소비자가"(ERP 현판가 메뉴 소비자가)와 같은 값.
// PIP 19열은 최초 TAG가라 안 씀. ERP "현판가"(할인 적용가)는 PIP에 없어서, 그 주 판매 줄의 개당 판매가 중 가장 많이 팔린 값으로 추정.
// MARK 2026-11-23 소천님: 생산(입고)·누적판매·판매율·재고도 같이(계획 세우기용) — PIP 22열 입고, 26열 판매(누적, 전 채널), 28열 합계재고, 사이즈·컬러 줄 합.
// 출고여부가 "BE만"처럼 한 컬러면 그 컬러 줄만 더함.
async function readStylePrices(styles: Set<string>, onlyColor: Map<string, string> = new Map()) {
  const out = new Map<string, { consumer: number; current: number; colors: number } & Life>();
  try {
    const id = getDailySourceSheetId();
    const title = pickDailySheetTitle(await getSpreadsheetTitlesById(id));
    if (!title) return out;
    const raw = await getSheetValuesById(id, title, "N4:AC");
    const life = new Map<string, Life>();
    const votes = new Map<string, Map<string, number>>();
    const colors = new Map<string, Set<string>>(); // MARK 2026-11-20: 품번별 컬러 수(PIP P열 칼라)
    for (const r of raw) {
      const st = t(r?.[0]).toUpperCase();
      if (!styles.has(st)) continue;
      const c = t(r?.[2]).toUpperCase();
      if (c) (colors.get(st) || colors.set(st, new Set()).get(st)!).add(c);
      if (!onlyColor.get(st) || onlyColor.get(st) === c) {
        const l = life.get(st) || emptyLife();
        l.inQty += n(r?.[9]); l.sold += n(r?.[13]); l.stock += n(r?.[15]);
        // 2026-11-30 소천님: 재고 상세 — 물류(25열 물류재고, 온·오프 합) · 매장(27열 채널재고) · 소비자가 기준 금액(줄마다 판매가 20열 × 합계재고)
        l.whStock += n(r?.[12]); l.shopStock += n(r?.[14]); l.stockAmtConsumer += n(r?.[15]) * n(r?.[7]);
        life.set(st, l);
      }
      const key = `${n(r?.[6])}|${n(r?.[7])}`;
      const m = votes.get(st) || new Map<string, number>();
      m.set(key, (m.get(key) || 0) + 1);
      votes.set(st, m);
    }
    for (const [st, m] of votes) {
      const best = [...m.entries()].sort((a, b) => b[1] - a[1])[0][0].split("|").map(Number);
      out.set(st, { consumer: best[1], current: 0, colors: colors.get(st)?.size || 0, ...(life.get(st) || emptyLife()) });
    }
  } catch (e) {
    console.error("promo prices read failed", e);
  }
  return out;
}

export type Life = { inQty: number; sold: number; stock: number; whStock: number; shopStock: number; stockAmtConsumer: number; stockAmtCurrent: number };
const emptyLife = (): Life => ({ inQty: 0, sold: 0, stock: 0, whStock: 0, shopStock: 0, stockAmtConsumer: 0, stockAmtCurrent: 0 });

function modeUnit(m?: Map<number, number>) {
  if (!m || !m.size) return 0;
  return [...m.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

export type PromoStyleRow = {
  order: number;
  style: string;
  name: string;
  shipped: string;
  consumerPrice: number;
  currentPrice: number;
  discountRate: number | null;
  cur: Agg;
  prev: Agg;
  prevYear?: Agg;
  runningGap?: Agg | null; // 같은 품명(재런칭 코드 포함) 금주 합 − 전년
  colors: number; // 컬러 수(PIP 기준, 출고여부가 "BE만"처럼 한 컬러면 1)
  inQty: number; // 생산(입고) 수량 — PIP 최신
  sold: number; // 누적판매(전 채널) — PIP 최신
  onCur: Agg; // 온라인(참고) 금주
  onPrev: Agg; // 온라인(참고) 전주
  stock: number; // 현재 재고(합계) — PIP 최신
  whStock: number; // 물류 재고(온·오프 합)
  shopStock: number; // 매장(채널) 재고
  stockAmtConsumer: number; // 합계재고 × 소비자가
  stockAmtCurrent: number; // 합계재고 × 현판가(그 주 판매가 없으면 소비자가)
};

export type PromoGroupReport = {
  group: string;
  title: string;
  note: string;
  prevYear: boolean;
  rows: PromoStyleRow[];
  cur: Agg;
  prev: Agg;
  onCur: Agg;
  onPrev: Agg;
  prevYearTotal?: Agg;
  life: Life;
};

export async function buildPromoReport(weekStartInput?: string, onlyGroups?: string[] | null) {
  const allItems = await readPromoItems();
  const allGroups: string[] = [];
  for (const i of allItems) if (!allGroups.includes(i.group)) allGroups.push(i.group);
  // 2026-11-27 소천님: 저장해 둔 프로모션만 계산(카테고리가 늘어나서) — onlyGroups 없으면 전부(회의 탭 등)
  const pick = onlyGroups && onlyGroups.length ? new Set(onlyGroups) : null;
  const items = pick ? allItems.filter((i) => pick.has(i.group)) : allItems;
  const lastMonday = addDays(mondayOf(kstToday()), -7);
  const weekStart = weekStartInput && /^\d{4}-\d{2}-\d{2}$/.test(weekStartInput) ? mondayOf(weekStartInput) : lastMonday;
  const prevStart = addDays(weekStart, -7);
  const lyStart = addDays(weekStart, -364);
  const styles = new Set(items.map((i) => i.style));
  const needLy = items.some((i) => i.prevYear);
  const lyStyles = new Set(items.filter((i) => i.prevYear).map((i) => i.style));

  const master = await loadChannelMaster().catch(() => new Map());
  // 7일씩 나눠 읽음(하루치에 전 SKU가 담겨 있어 한 번에 많이 읽으면 문자열 한도 초과)
  const cur = await aggregateWeek(weekStart, styles, master);
  const prev = await aggregateWeek(prevStart, styles, master);
  const ly = needLy ? await aggregateWeek(lyStart, lyStyles, master) : null;
  const onlyColor = new Map<string, string>();
  for (const i of items) { const m = String(i.shipped || "").trim().match(/^([A-Z0-9]{2,3})\s*만$/i); if (m) onlyColor.set(i.style, m[1].toUpperCase()); }
  const prices = await readStylePrices(styles, onlyColor);

  const groupsOrder: string[] = [];
  for (const i of items) if (!groupsOrder.includes(i.group)) groupsOrder.push(i.group);
  const zero = (): Agg => ({ qty: 0, amount: 0 });

  const groups: PromoGroupReport[] = groupsOrder.map((g) => {
    const list = items.filter((i) => i.group === g).sort((a, b) => a.order - b.order);
    const head = list[0] as PromoItem;
    const rows: PromoStyleRow[] = list.map((i) => {
      const p = prices.get(i.style);
      const consumer = p?.consumer || 0;
      const current = modeUnit(cur.unitPrices.get(i.style)) || modeUnit(prev.unitPrices.get(i.style));
      return {
        order: i.order,
        style: i.style,
        name: i.name,
        shipped: i.shipped,
        colors: /^[A-Z0-9]{2,3}\s*만$/i.test(String(i.shipped || "").trim()) ? 1 : p?.colors || 0,
        consumerPrice: consumer,
        currentPrice: current,
        discountRate: consumer > 0 && current > 0 ? 1 - current / consumer : null,
        cur: cur.byStyle.get(i.style) || zero(),
        prev: prev.byStyle.get(i.style) || zero(),
        onCur: cur.online.get(i.style) || zero(),
        onPrev: prev.online.get(i.style) || zero(),
        prevYear: head.prevYear && ly ? ly.byStyle.get(i.style) || zero() : undefined,
        inQty: p?.inQty || 0,
        sold: p?.sold || 0,
        stock: p?.stock || 0,
        whStock: p?.whStock || 0,
        shopStock: p?.shopStock || 0,
        stockAmtConsumer: p?.stockAmtConsumer || 0,
        stockAmtCurrent: (p?.stock || 0) * (current || consumer),
      };
    });
    if (head.prevYear) {
      // 러닝합산: 같은 품명(예: 재런칭 GF7LKC501 + 예전 WBD3L04501) 금주 합계 − 전년(전년 판매가 있는 코드 줄에만 표시)
      for (const r of rows) {
        if (!r.prevYear || (!r.prevYear.qty && !r.prevYear.amount)) {
          r.runningGap = null;
          continue;
        }
        const same = rows.filter((x) => x.name === r.name);
        const sumCur = same.reduce((s, x) => ({ qty: s.qty + x.cur.qty, amount: s.amount + x.cur.amount }), zero());
        const sumLy = same.reduce((s, x) => ({ qty: s.qty + (x.prevYear?.qty || 0), amount: s.amount + (x.prevYear?.amount || 0) }), zero());
        r.runningGap = { qty: sumCur.qty - sumLy.qty, amount: sumCur.amount - sumLy.amount };
      }
    }
    const sum = (k: "cur" | "prev" | "prevYear" | "onCur" | "onPrev") =>
      rows.reduce((s, r) => ({ qty: s.qty + (r[k]?.qty || 0), amount: s.amount + (r[k]?.amount || 0) }), zero());
    return {
      group: g,
      title: head.title || g,
      note: head.note,
      prevYear: head.prevYear,
      rows,
      cur: sum("cur"),
      prev: sum("prev"),
      onCur: sum("onCur"),
      onPrev: sum("onPrev"),
      prevYearTotal: head.prevYear ? sum("prevYear") : undefined,
      life: rows.reduce((s, r) => ({ inQty: s.inQty + r.inQty, sold: s.sold + r.sold, stock: s.stock + r.stock, whStock: s.whStock + r.whStock, shopStock: s.shopStock + r.shopStock, stockAmtConsumer: s.stockAmtConsumer + r.stockAmtConsumer, stockAmtCurrent: s.stockAmtCurrent + r.stockAmtCurrent }), emptyLife()),
    };
  });

  return {
    weekStart,
    weekEnd: addDays(weekStart, 6),
    prevStart,
    prevEnd: addDays(prevStart, 6),
    lyStart: needLy ? lyStart : null,
    lyEnd: needLy ? addDays(lyStart, 6) : null,
    total: { cur: cur.total, prev: prev.total },
    onlineTotal: { cur: cur.onlineTotal, prev: prev.onlineTotal },
    dataDates: { cur: cur.datesWithData, prev: prev.datesWithData, ly: ly?.datesWithData || [] },
    groups,
    allGroups,
  };
}

// ── IMC 현황 "조회" 선택 저장(2026-11-27 소천님) — MARK_DB "IMC_조회설정" A2 = JSON {groups:[...]} (PC·폰 어디서 열어도 같은 선택)
const VIEW_TAB = "IMC_조회설정";
export async function readPromoView(): Promise<{ groups: string[] | null; savedAt: string; lowSell: number }> {
  const { getDbSheetId, ensureSheetExistsById, getSheetValuesById } = await import("@/lib/googleSheets");
  const id = getDbSheetId();
  await ensureSheetExistsById(id, VIEW_TAB, ["설정(JSON)", "저장시각"]);
  const v = await getSheetValuesById(id, VIEW_TAB, "A2:B2").catch(() => [] as any[][]);
  try {
    const j = JSON.parse(String(v?.[0]?.[0] || "null"));
    const ls = Number(j?.lowSell);
    return { groups: Array.isArray(j?.groups) ? j.groups.map(String) : null, savedAt: String(v?.[0]?.[1] || ""), lowSell: ls > 0 && ls <= 1 ? ls : 0.7 };
  } catch {
    return { groups: null, savedAt: "", lowSell: 0.7 };
  }
}
/** 2026-11-30: 조회 선택(groups)·판매율 강조 기준(lowSell, 0~1)을 같은 칸에 — 한쪽만 바꿔도 다른 쪽은 그대로 */
export async function savePromoView(patch: { groups?: string[]; lowSell?: number }) {
  const { getDbSheetId, ensureSheetExistsById, getSheetsClient, getSheetValuesById } = await import("@/lib/googleSheets");
  const id = getDbSheetId();
  await ensureSheetExistsById(id, VIEW_TAB, ["설정(JSON)", "저장시각"]);
  const v = await getSheetValuesById(id, VIEW_TAB, "A2:A2").catch(() => [] as any[][]);
  let cur: any = {};
  try { cur = JSON.parse(String(v?.[0]?.[0] || "{}")) || {}; } catch {}
  const next = { ...cur, ...(patch.groups ? { groups: patch.groups } : {}), ...(patch.lowSell !== undefined ? { lowSell: patch.lowSell } : {}) };
  const stamp = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
  const sheets = await getSheetsClient();
  await sheets.spreadsheets.values.update({ spreadsheetId: id, range: `'${VIEW_TAB}'!A2:B2`, valueInputOption: "RAW", requestBody: { values: [[JSON.stringify(next), stamp]] } });
  return stamp;
}
