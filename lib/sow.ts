// MARK 2026-11-24: 스페셜오퍼위크(SOW) — 상품탭 리뷰 + 재고CTRL 계획(소천님 요청, 팀 "행사실적 리뷰" PPT 2~4쪽 참고).
//  행사 목록 = 세부일정 시트(점포·시작/종료·위치·VMD·MNQ·매대·행거·PT·목표·실적).
//  리뷰: 점포 일별 매출(매출탭 매출_일별_스냅샷) vs 전주 동기간(−7일), 행사기간 판매 상품(PIP 보관 판매_일별, 채널코드로),
//        이월 상세(품번체계 isCarryover — 행사 시작일 기준) — 판매·할인율(실판매가 ÷ PIP 판매가)·소진율(판매 ÷ (판매+종료 재고)).
//  계획: 매출 예측(그 점포 행사 전 8주 같은 요일 평균 × 과거 SOW 증가율) → 투입 목표 = 예측(또는 목표) × 1.75배(행사가 기준 금액, 2026-12-03),
//        매대 1대 20 바코드 · 행거 1대 8 바코드, 바코드당 5장(창고 가용(오프)이 적으면 있는 만큼), 계절 맞는 이월만(isSeasonAppropriateNow).
import { readSpecialOfferSheet, parseDate } from "@/lib/specialOfferWeek";
import { readSalesSummaryRowsForReports, normalizeStoreKey, readWarehouseStockSnapshot, readStoreStockSnapshot } from "@/lib/dataBuilder";
import { readArchivedSales, readArchivedStock } from "@/lib/pipArchive";
import { readStyleInfo } from "@/lib/weeklyTrend";
import { parseStyleCode, isCarryover, isSeasonAppropriateNow, SEASON_LABEL } from "@/lib/productCode";
import { readProductRefs, buildRefMaps } from "@/lib/productRefs";
import { getDailySourceSheetId, getSpreadsheetTitlesById, getSheetValuesById, getDbSheetId, ensureSheetExistsById, appendValuesById } from "@/lib/googleSheets";
import { pickDailySheetTitle } from "@/lib/dailySales";
import { isKoreanHoliday } from "@/lib/koreanHolidays";

const t = (v: any) => String(v ?? "").trim();
const n = (v: any) => {
  const x = Number(String(v ?? "").replace(/[,\s원]/g, ""));
  return Number.isFinite(x) ? x : 0;
};
const up = (v: any) => t(v).toUpperCase();
const normSize = (v: any) => {
  const s = up(v).replace(/\s+/g, "");
  return /^0+[A-Z]/.test(s) ? s.replace(/^0+/, "") : s;
};
export function addDays(ymd: string, d: number) {
  const x = new Date(`${ymd}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + d);
  return x.toISOString().slice(0, 10);
}
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const dateRange = (a: string, b: string) => {
  const out: string[] = [];
  for (let d = a; d <= b; d = addDays(d, 1)) out.push(d);
  return out;
};
const dow = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();

// 2026-11-25: 행사를 여러 개 고르면 구글 시트 1분당 읽기 한도(429)에 걸림 → 자주 안 바뀌는 시트는 잠깐 메모리에 두고,
// 보관 판매·재고는 날짜별로 기억해 이미 읽은 날짜는 다시 안 읽음(서버 인스턴스가 살아 있는 동안).
const memo = new Map<string, { at: number; p: Promise<any> }>();
function cached<T>(key: string, ms: number, fn: () => Promise<T>): Promise<T> {
  const hit = memo.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.p;
  const p = fn().catch((e) => { memo.delete(key); throw e; });
  memo.set(key, { at: Date.now(), p });
  return p;
}
const saleByDate = new Map<string, { at: number; rows: any[] }>();
async function readSalesCached(dates: string[]) {
  const today = kstToday();
  const fresh = (d: string, at: number) => Date.now() - at < (d >= addDays(today, -3) ? 10 : 120) * 60 * 1000; // 최근 3일은 위탁 늦게 들어와서 짧게
  const miss = dates.filter((d) => { const c = saleByDate.get(d); return !c || !fresh(d, c.at); });
  if (miss.length) {
    const { rows, foundDates } = await readArchivedSales(miss, { maxGap: 60 });
    const by = new Map<string, any[]>(foundDates.map((d) => [d, []]));
    for (const r of rows) by.get(r.date)?.push(r);
    for (const [d, rs] of by) saleByDate.set(d, { at: Date.now(), rows: rs });
    if (saleByDate.size > 120) for (const k of [...saleByDate.keys()].slice(0, saleByDate.size - 120)) saleByDate.delete(k);
  }
  const rows: any[] = [], foundDates: string[] = [];
  for (const d of dates) { const c = saleByDate.get(d); if (c) { foundDates.push(d); for (const r of c.rows) rows.push(r); } }
  return { rows, foundDates };
}
const stockByDate = new Map<string, { at: number; v: any }>();
async function readStockCached(dates: string[]) {
  const miss = dates.filter((d) => { const c = stockByDate.get(d); return !c || Date.now() - c.at > 60 * 60 * 1000; });
  if (miss.length) {
    const m = await readArchivedStock(miss);
    for (const d of miss) stockByDate.set(d, { at: Date.now(), v: m.get(d) });
    if (stockByDate.size > 16) for (const k of [...stockByDate.keys()].slice(0, stockByDate.size - 16)) stockByDate.delete(k);
  }
  const out = new Map<string, any>();
  for (const d of dates) { const c = stockByDate.get(d); if (c?.v) out.set(d, c.v); }
  return out;
}

export type SowEvent = {
  id: string; // 세부일정 시트 행 번호
  year: string; month: string; week: string; status: string;
  store: string; start: string; end: string; days: number;
  location: string; vmd: string; mnq: string; desks: number; hangers: number; pt: string;
  target: number; actual: number;
};

/** 세부일정 → 행사 목록(점포·시작일 있는 줄만) */
export async function readSowEvents(): Promise<SowEvent[]> {
  const s = await readSpecialOfferSheet();
  if (s.headerRowIdx < 0) return [];
  const h = s.rows[s.headerRowIdx].map((x: any) => t(x).replace(/\s/g, ""));
  const col = (name: string, fb: number) => {
    const i = h.findIndex((x: string) => x === name || x.includes(name));
    return i >= 0 ? i : fb;
  };
  const c = { year: col("연도", 3), month: col("월", 4), week: col("주차", 5), loc: col("위치", 11), vmd: col("VMD", 12), mnq: col("MNQ", 13), desk: col("매대", 14), hanger: col("행거", 15), pt: col("PT", 16), target: col("목표", 17) };
  const out: SowEvent[] = [];
  for (let i = s.headerRowIdx + 1; i < s.rows.length; i++) {
    const r = s.rows[i] || [];
    const store = t(r[s.storeCol]);
    const ok = (d: string) => /^20[2-3]\d-\d{2}-\d{2}$/.test(d) && !Number.isNaN(new Date(`${d}T00:00:00Z`).getTime());
    let start = parseDate(r[s.startCol]);
    let end = parseDate(r[s.endCol]);
    if (!ok(end)) end = "";
    if (!ok(start)) start = end; // 시작일 칸이 깨진 줄(예: -620045)은 종료일로
    if (!store || !start) continue;
    if (!end || end < start || dateRange(start, end).length > 45) end = start;
    let target = n(r[c.target]);
    if (target > 0 && target < 100000) target *= 1_000_000; // 백만원 단위로 적힌 경우
    out.push({
      id: String(i + 1), year: t(r[c.year]), month: t(r[c.month]), week: t(r[c.week]), status: t(r[s.completedCol]),
      store, start, end, days: dateRange(start, end).length,
      location: t(r[c.loc]), vmd: t(r[c.vmd]), mnq: t(r[c.mnq]), desks: n(r[c.desk]), hangers: n(r[c.hanger]), pt: t(r[c.pt]),
      target, actual: n(r[s.resultCol]),
    });
  }
  return out.sort((a, b) => (a.start < b.start ? 1 : a.start > b.start ? -1 : a.store.localeCompare(b.store)));
}

// 세부일정 점포명 → 매출탭 점포(이름·채널코드). "커넥트현대 청주" ↔ "현대커넥트 청주점"처럼 글자 순서가 달라도 맞춤.
function buildStoreMatcher(rows: { storeName: string; channelCode?: string }[]) {
  const names = new Map<string, string>(); // 매출탭 이름 → 채널코드
  for (const r of rows) if (r.storeName && !names.has(r.storeName)) names.set(r.storeName, t((r as any).channelCode));
  const list = [...names.keys()];
  const sorted = (x: string) => x.split("").sort().join("");
  return (name: string): { name: string; code: string } | null => {
    const k = normalizeStoreKey(name);
    if (!k) return null;
    let hit = list.find((s) => normalizeStoreKey(s) === k) || list.find((s) => sorted(normalizeStoreKey(s)) === sorted(k));
    if (!hit) {
      const cands = list.filter((s) => {
        const sk = normalizeStoreKey(s);
        return sk.includes(k) || k.includes(sk);
      });
      if (cands.length === 1) hit = cands[0];
    }
    return hit ? { name: hit, code: names.get(hit) || "" } : null;
  };
}

// PIP 시트(최신) — 바코드(스타일|칼라|사이즈)별 이름·소비자가·판매가
type PipInfo = { name: string; colorName: string; consumer: number; price: number };
let pipCache: { at: number; map: Map<string, PipInfo> } | null = null;
export async function readPipInfo() {
  if (pipCache && Date.now() - pipCache.at < 30 * 60 * 1000) return pipCache.map;
  // 2026-12-21 소천님(용산 행사 물량 가격이 전부 0원): PIP 시트 읽기가 한도(429)에 걸리거나 새벽·아침 PIP를 다시 만드는 중이면
  // 빈 목록이 30분 캐시돼 행사가·금액이 0이 됐음 → 3번 다시 읽고, 그래도 비면 캐시하지 않고 오류로 알림.
  let lastErr: any = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((r) => setTimeout(r, 8000 * attempt));
    const map = new Map<string, PipInfo>();
    try {
      const id = getDailySourceSheetId();
      const title = pickDailySheetTitle(await getSpreadsheetTitlesById(id));
      if (title) {
        const raw = await getSheetValuesById(id, title, "N4:U");
        for (const r of raw) {
          const st = up(r?.[0]);
          if (!st) continue;
          const v = { name: t(r?.[1]), colorName: t(r?.[3]), consumer: n(r?.[6]), price: n(r?.[7]) };
          map.set(`${st}|${up(r?.[2])}|${normSize(r?.[4])}`, v);
          if (!map.has(`${st}||`)) map.set(`${st}||`, v);
          if (!map.has(`${st}|${up(r?.[2])}|`)) map.set(`${st}|${up(r?.[2])}|`, v);
        }
      }
    } catch (e) {
      lastErr = e;
      console.error("SOW PIP 정보 읽기 실패", e);
    }
    if (map.size > 1000) {
      pipCache = { at: Date.now(), map };
      return map;
    }
  }
  throw new Error(`PIP 상품 정보(가격)를 읽지 못했어요${lastErr ? `(${lastErr?.message || lastErr})` : " — PIP 시트를 다시 만드는 중일 수 있어요"}. 1~2분 뒤 다시 계산해 주세요.`);
}

const seasonLabelOf = (style: string, ref: Date) => {
  const p = parseStyleCode(style, ref.getFullYear());
  if (!p) return { carry: false, label: "기타", sort: 0 };
  const carry = isCarryover(p, ref);
  const label = carry ? `${String(p.year).slice(2)} ${SEASON_LABEL[p.season]}` : "신상·당시즌";
  return { carry, label, sort: carry ? p.year * 10 + p.season : 99999 };
};

// ============================== 리뷰 ==============================

/** 리뷰할 행사 고르기 — ids 없으면 "가장 최근에 끝난 행사 묶음"(마지막 종료일 기준 10일 안에 끝난 행사, 어제까지 시작한 것) */
function pickEvents(all: SowEvent[], ids: string[] | null) {
  const today = kstToday();
  if (ids && ids.length) return all.filter((e) => ids.includes(e.id));
  const started = all.filter((e) => e.start < today);
  if (!started.length) return [];
  const lastEnd = started.map((e) => (e.end < today ? e.end : addDays(today, -1))).sort().pop()!;
  return started.filter((e) => e.end >= addDays(lastEnd, -10) && e.start <= lastEnd);
}

export async function buildSowReview(opts: { ids?: string[] | null } = {}) {
  const t0 = Date.now();
  const today = kstToday();
  const yesterday = addDays(today, -1);
  const [all, salesRows, info, refs, pip] = await Promise.all([
    cached("events", 5 * 60 * 1000, readSowEvents),
    cached("salesRows", 10 * 60 * 1000, readSalesSummaryRowsForReports),
    readStyleInfo().catch(() => ({} as Record<string, string[]>)),
    cached("refs", 30 * 60 * 1000, readProductRefs).catch(() => [] as any[]),
    readPipInfo().catch(() => new Map<string, PipInfo>()),
  ]);
  const { mainOf } = buildRefMaps(refs as any);
  const match = buildStoreMatcher(salesRows as any);
  const events = pickEvents(all, opts.ids || null);

  // 매출탭 일별(점포 이름 → 날짜 → 금액)
  const daily = new Map<string, Map<string, number>>();
  for (const r of salesRows as any[]) {
    const m = daily.get(r.storeName) || daily.set(r.storeName, new Map()).get(r.storeName)!;
    m.set(r.date, (m.get(r.date) || 0) + Number(r.amount || 0));
  }

  // 보관 판매: 행사 기간 + 전주 동기간 날짜 전부
  const needDates = new Set<string>();
  const stockDates = new Set<string>();
  const evInfo = events.map((e) => {
    const to = e.end < today ? e.end : yesterday;
    const dates = to >= e.start ? dateRange(e.start, to) : [];
    dates.forEach((d) => (needDates.add(d), needDates.add(addDays(d, -7))));
    stockDates.add(addDays(e.start, -1));
    if (dates.length) stockDates.add(to);
    return { e, to, dates, m: match(e.store) };
  });
  const [{ rows: sales, foundDates }, stockMap] = await Promise.all([
    readSalesCached([...needDates].sort()),
    readStockCached([...stockDates].sort()).catch(() => new Map()),
  ]);
  const found = new Set(foundDates);

  const out = evInfo.map(({ e, to, dates, m }) => {
    const code = m?.code || "";
    const dm = m ? daily.get(m.name) : undefined;
    const dayRows = dates.map((d) => {
      const amt = dm?.get(d) || 0;
      const prev = dm?.get(addDays(d, -7)) || 0;
      return { date: d, dow: dow(d), holiday: isKoreanHoliday(d), amt, prev, prevDate: addDays(d, -7) };
    });
    const sum = dayRows.reduce((a, r) => a + r.amt, 0), prevSum = dayRows.reduce((a, r) => a + r.prev, 0);

    // 상품(보관 판매, 이 점포 채널)
    const evSet = new Set(dates), prevSet = new Set(dates.map((d) => addDays(d, -7)));
    const ref = new Date(`${e.start}T00:00:00+09:00`);
    type Agg = { key: string; style: string; color: string; name: string; colorName: string; qty: number; amt: number; pq: number; pa: number; byDay: Record<string, number>; consumerAmt: number; priceAmt: number; carryQty: number };
    const byStyle = new Map<string, Agg>(), byColor = new Map<string, Agg>();
    const add = (map: Map<string, Agg>, key: string, st: string, co: string, r: any, cur: boolean) => {
      let a = map.get(key);
      if (!a) {
        const p = pip.get(`${st}|${co}|`) || pip.get(`${st}||`);
        a = { key, style: st, color: co, name: p?.name || info[st]?.[5] || "", colorName: p?.colorName || "", qty: 0, amt: 0, pq: 0, pa: 0, byDay: {}, consumerAmt: 0, priceAmt: 0, carryQty: 0 };
        map.set(key, a);
      }
      const q = Number(r.qty) || 0, am = Number(r.amount) || 0;
      if (cur) {
        a.qty += q;
        a.amt += am;
        a.byDay[r.date] = (a.byDay[r.date] || 0) + q;
        if (seasonLabelOf(up(r.styleCode), ref).carry) a.carryQty += q; // 재런칭 합산 줄은 실제 판매 품번 기준으로 이월 여부
        const p = pip.get(`${up(r.styleCode)}|${up(r.colorCode)}|${normSize(r.size)}`) || pip.get(`${up(r.styleCode)}||`);
        a.consumerAmt += q * (p?.consumer || 0);
        a.priceAmt += q * (p?.price || 0);
      } else {
        a.pq += q;
        a.pa += am;
      }
    };
    if (code) {
      for (const r of sales) {
        if (String(r.channelCode) !== code) continue;
        const cur = evSet.has(r.date), prv = prevSet.has(r.date);
        if (!cur && !prv) continue;
        const st = up(r.styleCode), co = up(r.colorCode);
        add(byStyle, mainOf(st), mainOf(st), "", r, cur); // 재런칭 구+신 합산
        add(byColor, `${st}|${co}`, st, co, r, cur);
      }
    }
    // 재고(행사 전날·마지막 날) — 품번|칼라
    const stockOf = (d: string) => {
      const mm = new Map<string, number>();
      const s = (stockMap as Map<string, any>).get(d);
      for (const r of s?.rows || []) if (String(r.channelCode) === code) mm.set(`${up(r.styleCode)}|${up(r.colorCode)}`, (mm.get(`${up(r.styleCode)}|${up(r.colorCode)}`) || 0) + Number(r.stock || 0));
      return { m: mm, used: s?.usedDate || "" };
    };
    const s0 = stockOf(addDays(e.start, -1)), s1 = dates.length ? stockOf(to) : { m: new Map<string, number>(), used: "" };

    const styles = [...byStyle.values()].filter((a) => a.qty || a.pq).sort((a, b) => b.amt - a.amt);
    const totQty = styles.reduce((x, a) => x + a.qty, 0), totAmt = styles.reduce((x, a) => x + a.amt, 0);
    const top = styles.slice(0, 10).map((a) => ({ style: a.style, name: a.name, qty: a.qty, amt: a.amt, pq: a.pq, pa: a.pa, share: totAmt ? a.amt / totAmt : 0, byDay: dates.map((d) => a.byDay[d] || 0), carry: a.qty > 0 ? a.carryQty * 2 > a.qty : seasonLabelOf(a.style, ref).carry }));

    // 이월 상세(품번|칼라)
    const colors = [...byColor.values()].map((a) => {
      const sl = seasonLabelOf(a.style, ref);
      const k = `${a.style}|${a.color}`;
      const endStock = s1.m.get(k) ?? null, startStock = s0.m.get(k) ?? null;
      return {
        style: a.style, color: a.color, name: a.name, colorName: a.colorName, season: sl.label, sort: sl.sort, carry: sl.carry,
        qty: a.qty, amt: a.amt, pq: a.pq, pa: a.pa, startStock, endStock,
        avgPrice: a.qty ? a.amt / a.qty : 0,
        discount: a.consumerAmt > 0 ? 1 - a.amt / a.consumerAmt : null, // 소비자가(최초 TAG) 대비
        sellThru: a.qty > 0 && endStock !== null ? a.qty / (a.qty + Math.max(0, endStock)) : null,
      };
    });
    const carryRows = colors.filter((c) => c.carry && (c.qty || c.pq || (c.startStock || 0) > 0));
    const groups = new Map<string, { label: string; sort: number; qty: number; amt: number; pq: number; pa: number; startStock: number; endStock: number; consumerAmt: number }>();
    for (const c of colors) {
      const g = groups.get(c.season) || { label: c.season, sort: c.sort, qty: 0, amt: 0, pq: 0, pa: 0, startStock: 0, endStock: 0, consumerAmt: 0 };
      g.qty += c.qty; g.amt += c.amt; g.pq += c.pq; g.pa += c.pa;
      g.startStock += Math.max(0, c.startStock || 0); g.endStock += Math.max(0, c.endStock || 0);
      g.consumerAmt += c.discount !== null && c.amt ? c.amt / (1 - c.discount) : 0;
      groups.set(c.season, g);
    }
    // 판매 없던 이월 재고도 그룹 재고엔 포함
    for (const [k, v] of s1.m) {
      if (byColor.has(k) || v <= 0) continue;
      const sl = seasonLabelOf(k.split("|")[0], ref);
      const g = groups.get(sl.label) || { label: sl.label, sort: sl.sort, qty: 0, amt: 0, pq: 0, pa: 0, startStock: 0, endStock: 0, consumerAmt: 0 };
      g.endStock += v;
      g.startStock += Math.max(0, s0.m.get(k) || 0);
      groups.set(sl.label, g);
    }
    const carryAmt = colors.filter((c) => c.carry).reduce((x, c) => x + c.amt, 0);
    const carryQty = colors.filter((c) => c.carry).reduce((x, c) => x + c.qty, 0);
    const carryPrev = colors.filter((c) => c.carry).reduce((x, c) => x + c.pa, 0);

    return {
      event: e,
      matched: m,
      period: { from: e.start, to, done: e.end < today, days: dates.length, missingDates: dates.filter((d) => !found.has(d)) },
      daily: dayRows,
      sum, prevSum,
      products: { totQty, totAmt, styleCount: styles.length, top },
      carry: {
        amt: carryAmt, qty: carryQty, prevAmt: carryPrev, share: totAmt ? carryAmt / totAmt : 0,
        groups: [...groups.values()].sort((a, b) => b.sort - a.sort).map((g) => ({ ...g, discount: g.consumerAmt > 0 ? 1 - g.amt / g.consumerAmt : null, sellThru: g.qty + g.endStock > 0 ? g.qty / (g.qty + g.endStock) : null })),
        rows: carryRows.sort((a, b) => b.amt - a.amt || (b.endStock || 0) - (a.endStock || 0)).slice(0, 300),
        stockDates: { start: s0.used, end: s1.used },
      },
    };
  });

  const upcoming = all.filter((e) => e.start >= today).sort((a, b) => (a.start < b.start ? -1 : 1)).slice(0, 8);
  return {
    asOf: yesterday,
    events: out,
    list: all.map((e) => ({ id: e.id, store: e.store, start: e.start, end: e.end, status: e.status, target: e.target, actual: e.actual })),
    upcoming,
    ms: Date.now() - t0,
  };
}

// ============================== 계획(투입 추천) ==============================

export type SowPlanOpts = {
  id: string; // 세부일정 행
  basis?: "forecast" | "target";
  ratio?: number; // 투입 ÷ 매출 (기본 2)
  perSku?: number; // 바코드당 장수(기본 5)
  maxPerSku?: number; // 바코드당 최대 장수(기본 20, 2026-12-03 소천님) — 수량 얹기 상한
  deskSku?: number; // 매대 1대 바코드 수(20)
  hangerSku?: number; // 행거 1대 바코드 수(8)
  desks?: number; hangers?: number; // 시트 값 대신
  exclude?: string[]; // 품목 제외(기본 ACC·기타·SHOES·SWIM)
  layoutMode?: "sku" | "price"; // 배치 기준: sku = 칸당 바코드 수 지킴(가격 섞일 수 있음) / price = 한 칸 한 가격(바코드 수 조금 넘거나 가격 단계 합침)
  tol?: number; // 가격 우선일 때 칸당 바코드 초과 허용(%, 기본 20)
  carryShare?: number; // 이월 판매 비중 직접 지정(0~1). 없으면 최근 SOW에서 계산, 0 이하 = 비중 안 씀(예전 방식)
};

const HANGER_CATS = /OUTER|아우터/i; // 행거 = 아우터(코트·자켓·점퍼 등), 나머지는 매대

/** 점포 기준선 = 시작 전 8주 같은 요일 평균(0원·공휴일 제외) */
function baselineFor(dm: Map<string, number> | undefined, date: string, before: string) {
  if (!dm) return 0;
  const xs: number[] = [];
  for (let w = 1; w <= 8; w++) {
    const d = addDays(date, -7 * w);
    if (d >= before) continue;
    const v = dm.get(d) || 0;
    if (v > 0 && !isKoreanHoliday(d)) xs.push(v);
  }
  // 행사일이 기준선 날짜보다 너무 미래면(예: 2주 뒤 행사) 시작 전 8주 같은 요일로 다시
  if (!xs.length) return 0;
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

// ---- SOW 가격조정 이력(MARK_DB "SOW_가격조정이력") — 팀이 행사 때 낸 가격조정 엑셀(의정부 10/30·영등포 11/12·청주 11/13·서울역 11/16)에서 시작
const PRICE_TAB = "SOW_가격조정이력";
const PRICE_HEADER = ["적용일", "점포", "스타일", "스타일명", "소비자가", "행사가", "저장시각"];
// 팀이 쓰는 행사가 단계(위 4개 파일에 나온 값) — 비슷한 가격끼리 묶어 매대 가격을 맞추려고 이 단계 중 하나로 맞춤
// 2026-12-09 소천님: 가격 저항 줄이게 9로 끝나는 가격(30,000→29,000·40,000→39,000·20,000→19,000·25,000→24,000·88,000→89,000).
// 16,000·35,000은 메인 어필 가격이라 그대로 두고, 가격 종류 줄이기·가격 우선 배치에서도 다른 단계로 합치지 않음(SOW_KEEP_TIERS).
export const SOW_PRICE_TIERS = [9900, 16000, 18000, 19000, 24000, 29000, 35000, 39000, 49000, 59000, 75000, 89000, 99000, 129000, 159000];
export const SOW_KEEP_TIERS = new Set([16000, 35000]);
/** 예전 단계(이력에 남은 가격) → 새 단계 */
export const SOW_TIER_REMAP: Record<number, number> = { 20000: 19000, 25000: 24000, 30000: 29000, 40000: 39000, 88000: 89000 };
export const remapSowPrice = (p: number) => SOW_TIER_REMAP[p] || p;
const SOW_PRICE_RATIO = 0.54; // 4개 파일 129줄 행사가 ÷ 소비자가 중앙값

export async function readSowPriceHistory() {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, PRICE_TAB, PRICE_HEADER);
  const vals = await getSheetValuesById(id, PRICE_TAB, "A:G").catch(() => [] as any[][]);
  return vals.slice(1).filter((r) => t(r?.[2])).map((r) => ({ date: t(r[0]), store: t(r[1]), style: up(r[2]), name: t(r[3]), consumer: n(r[4]), price: n(r[5]) }));
}
export async function appendSowPriceHistory(rows: { date: string; store: string; style: string; name?: string; consumer: number; price: number }[]) {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, PRICE_TAB, PRICE_HEADER);
  const stamp = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
  const vals = rows.filter((r) => r.style && r.price > 0).map((r) => [r.date, r.store, up(r.style), r.name || "", r.consumer || "", r.price, stamp]);
  if (vals.length) await appendValuesById(id, `'${PRICE_TAB}'!A:G`, vals);
  return vals.length;
}

/** MARK 2026-12-04 소천님: 임의 행사가 등록용 — 품번마다 상품명·소비자가(최초)·현재 판매가(PIP, 컬러별로 다르면 범위)·최근 행사가 이력 */
export async function lookupSowStyles(styles: string[]) {
  const pip = await readPipInfo();
  const hist = await readSowPriceHistory().catch(() => [] as any[]);
  return [...new Set(styles.map(up).filter(Boolean))].map((st) => {
    const base = pip.get(`${st}||`);
    const colors = new Map<string, { color: string; colorName: string; price: number; consumer: number }>();
    for (const [k, v] of pip) {
      const [s0, c0, z0] = k.split("|");
      if (s0 !== st || !c0 || !z0 || colors.has(c0)) continue;
      colors.set(c0, { color: c0, colorName: v.colorName, price: v.price, consumer: v.consumer });
    }
    const ps = [...colors.values()].map((c) => c.price).filter((x) => x > 0);
    const h = hist.filter((x) => x.style === st).sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5);
    return {
      style: st, found: !!base, name: base?.name || "", consumer: base?.consumer || 0, price: base?.price || 0,
      priceMin: ps.length ? Math.min(...ps) : 0, priceMax: ps.length ? Math.max(...ps) : 0,
      colors: [...colors.values()], history: h,
    };
  });
}

/** 행사가 제안: ① 지난 SOW 때 같은 품번 행사가(가장 최근) ② 없으면 소비자가 × 0.54를 가장 가까운 단계로(현재 판매가보다 높으면 그 아래 단계) */
// ⚠ 팀 가격조정 파일의 "소비자가"는 PIP 판매가(현재 조정된 가격)와 같음(예: WBE3L10511 214,000 = PIP 판매가, 최초 TAG는 269,000) → 기준 = 현재 판매가
function suggestPrice(consumer: number, current: number, hist?: { price: number; date: string; store: string }) {
  if (hist && hist.price > 0) {
    const np = remapSowPrice(hist.price);
    return { price: np, why: `지난 행사가(${hist.store} ${hist.date.slice(5)})${np !== hist.price ? ` ${hist.price.toLocaleString("ko-KR")}→${np.toLocaleString("ko-KR")}` : ""}` };
  }
  const base = current || consumer;
  if (!base) return { price: 0, why: "가격 정보 없음" };
  const target = base * SOW_PRICE_RATIO;
  let best = SOW_PRICE_TIERS[0];
  for (const x of SOW_PRICE_TIERS) if (Math.abs(x - target) < Math.abs(best - target)) best = x;
  if (current > 0 && best > current) best = [...SOW_PRICE_TIERS].reverse().find((x) => x <= current) || current;
  return { price: best, why: `현재가×${SOW_PRICE_RATIO} → ${best.toLocaleString("ko-KR")} 단계` };
}

/** 매대·행거 배치: 행사가 높은 순으로 품번칼라를 칸(매대 20·행거 8 바코드)에 채움. 가격이 바뀔 때 지금 칸이 절반 이상 찼으면 새 칸 → "3만원 매대"처럼 가격을 맞춤.
 *  그렇게 했을 때 칸 수가 모자라면 가격을 섞어 빈틈없이 채움. */
function layoutFixtures(items: any[], perFixture: number, count: number, kind: "매대" | "행거") {
  const pack = (breakOnPrice: boolean) => {
    const fx: { no: number; items: any[]; used: number }[] = [];
    let cur: { no: number; items: any[]; used: number } | null = null;
    for (const it of items) {
      const need = it.skus.length;
      const lastPrice = cur?.items[cur.items.length - 1]?.sowPrice;
      const priceBreak = breakOnPrice && cur && cur.items.length && lastPrice !== it.sowPrice && cur.used >= perFixture / 2;
      if (!cur || cur.used + need > perFixture || priceBreak) {
        cur = { no: fx.length + 1, items: [], used: 0 };
        fx.push(cur);
      }
      cur.items.push(it);
      cur.used += need;
    }
    return fx;
  };
  // 칸이 모자라면 ① 가격 순서는 지키되 앞 칸 빈자리부터 채우고(first-fit) ② 그래도 모자라면 품번칼라 사이즈를 나눠 빈자리에 넣음
  const firstFit = (split: boolean) => {
    const fx: { no: number; items: any[]; used: number }[] = [];
    for (const it of items) {
      let rest = it.skus;
      while (rest.length) {
        let f = fx.find((x) => x.used + rest.length <= perFixture);
        if (!f && split) f = fx.find((x) => x.used < perFixture && fx.length >= count);
        if (!f) {
          f = { no: fx.length + 1, items: [], used: 0 };
          fx.push(f);
        }
        const take = Math.min(rest.length, perFixture - f.used);
        const part = take === rest.length ? { ...it, skus: rest } : { ...it, skus: rest.slice(0, take), qty: rest.slice(0, take).reduce((a: number, k: any) => a + k.qty, 0) };
        f.items.push(part);
        f.used += take;
        rest = rest.slice(take);
      }
    }
    return fx;
  };
  let fx = pack(true);
  let mixed = false;
  if (fx.length > count) {
    fx = firstFit(false);
    mixed = true;
    if (fx.length > count) fx = firstFit(true);
  }
  return fx.map((f) => {
    const prices = [...new Set(f.items.map((i) => i.sowPrice))].sort((a, b) => b - a);
    return { kind, no: f.no, used: f.used, cap: perFixture, prices, label: `${kind} ${f.no} — ${prices.map((p) => `${(p / 10000).toLocaleString("ko-KR")}만원`).join("·")}`, items: f.items, mixed };
  });
}

/** 가격 우선 배치(2026-11-24 소천님): 한 칸엔 한 가격만.
 *  ① 가격 단계마다 칸 수 = ceil(바코드 ÷ 칸당 바코드), 단 칸당 바코드를 tol% 넘겨서 한 칸 줄일 수 있으면 줄임
 *  ② 그래도 칸이 모자라면 바코드가 가장 적은 가격 단계를 바로 아래 단계로 합침(행사가를 내림, 가장 싼 단계면 위 단계로) — 칸 수에 맞을 때까지
 *  ③ 단계 하나만 남았는데도 모자라면 칸 수에 맞춰 바코드를 나눠 담음(칸당 바코드 초과) */
function layoutFixturesByPrice(items: any[], perFixture: number, count: number, kind: "매대" | "행거", tolPct: number) {
  const tol = Math.max(0, tolPct) / 100;
  const groups = new Map<number, any[]>();
  for (const it of items) (groups.get(it.sowPrice) || groups.set(it.sowPrice, []).get(it.sowPrice)!).push(it);
  const n = (g: any[]) => g.reduce((s, it) => s + it.skus.length, 0);
  const need = (g: any[], withTol: boolean) => {
    const c = n(g);
    let k = Math.max(1, Math.ceil(c / perFixture));
    if (withTol) while (k > 1 && c <= (k - 1) * perFixture * (1 + tol)) k--;
    return k;
  };
  const total = (withTol: boolean) => [...groups.values()].reduce((s, g) => s + need(g, withTol), 0);
  const merged: { from: number; to: number; n: number }[] = [];
  let withTol = total(false) > count;
  const tiny = Math.ceil(perFixture / 4); // 한 칸의 1/4도 안 되는 가격 단계는 칸이 남아도 합침(빈 매대 방지)
  const isTiny = () => [...groups.entries()].some(([p, g]) => !SOW_KEEP_TIERS.has(p) && n(g) < tiny);
  while (((withTol && total(true) > count) || isTiny()) && groups.size > 1) {
    const tiers = [...groups.keys()].sort((a, b) => b - a);
    const cand = tiers.filter((p) => !SOW_KEEP_TIERS.has(p));
    if (!cand.length) break;
    const small = cand.reduce((m, p) => (n(groups.get(p)!) < n(groups.get(m)!) ? p : m), cand[0]);
    const i = tiers.indexOf(small);
    const to = i < tiers.length - 1 ? tiers[i + 1] : tiers[i - 1];
    for (const it of groups.get(small)!) {
      it.priceWhy = `${it.priceWhy || ""} → ${to.toLocaleString("ko-KR")}로 맞춤(가격 우선 배치)`;
      it.sowPrice = to;
      it.discount = (it.current || it.consumer) ? 1 - to / (it.current || it.consumer) : null;
    }
    merged.push({ from: small, to, n: n(groups.get(small)!) });
    groups.get(to)!.push(...groups.get(small)!);
    groups.delete(small);
  }
  const tiers = [...groups.keys()].sort((a, b) => b - a);
  const ks = tiers.map((p) => need(groups.get(p)!, withTol));
  // 단계 하나로도 모자라면 칸 수만큼으로 줄임(남는 칸이 있으면 큰 단계에 칸을 더 줘서 바코드 수를 맞춤)
  while (ks.reduce((a, b) => a + b, 0) > count && ks.some((k) => k > 1)) ks[ks.indexOf(Math.max(...ks))]--;
  const fx: any[] = [];
  tiers.forEach((p, ti) => {
    const g = groups.get(p)!.slice().sort((a, b) => (b.sowQty || 0) - (a.sowQty || 0));
    const k = ks[ti];
    // 칸끼리 바코드 수가 고르게: 바코드 많은 품번칼라부터 가장 덜 찬 칸에(칸 안 순서는 판매순)
    const mine = Array.from({ length: k }, () => ({ no: 0, items: [] as any[], used: 0, price: p }));
    const order = g.map((it, i) => ({ it, i })).sort((a, b) => b.it.skus.length - a.it.skus.length || a.i - b.i);
    for (const { it, i } of order) {
      const f = mine.reduce((m, x) => (x.used < m.used ? x : m), mine[0]);
      f.items.push({ ...it, _i: i });
      f.used += it.skus.length;
    }
    for (const f of mine) {
      if (!f.items.length) continue;
      f.items.sort((a, b) => a._i - b._i);
      f.no = fx.length + 1;
      fx.push(f);
    }
  });
  return {
    merged,
    fx: fx.map((f) => ({ kind, no: f.no, used: f.used, cap: perFixture, prices: [f.price], label: `${kind} ${f.no} — ${(f.price / 10000).toLocaleString("ko-KR")}만원`, items: f.items.map(({ _i, ...x }: any) => x), mixed: false, over: f.used > perFixture })),
  };
}


// ---- 2026-12-10 소천님: SOW 물량 요약(팀 보고 양식 "요약_물량") — 투입 계획을 시즌·성별·카테고리(CAT.1)·세부(CAT.2)별로 STY·COL·SKU·재고수량·재고금액(행사가 기준)·비중으로 요약
export const SOW_SUM_CAT1 = ["OUTER", "KNIT", "INNER (W/O KNIT)", "BOTTOM", "ACC", "SHOES", "SWIM", "기타"];
export const SOW_SUM_CAT2: Record<string, string[]> = {
  OUTER: ["점퍼", "자켓", "코트", "우븐베스트", "니트베스트", "우븐셋업상의", "저지세트(이너)"],
  KNIT: ["니트가디건", "니트풀오버", "니트세트(이너)", "니트세트(아우터)", "니트셋업상의"],
  "INNER (W/O KNIT)": ["티셔츠", "원피스", "블라우스", "우븐셔츠(블라우스)", "스웻셔츠", "저지셋업상의", "저지세트(아우터)"],
  BOTTOM: ["긴바지", "반바지", "스커트", "우븐셋업하의", "저지셋업하의", "니트셋업하의"],
  ACC: ["모자", "가방", "스카프", "기타액세서리", "양말", "벨트", "장갑"],
  SHOES: ["슈즈"],
  SWIM: ["수영복"],
  "기타": ["사은품"],
};
const sumKrw = (n: number) => {
  if (!n) return "-";
  const eok = Math.floor(n / 1e8), man = Math.round((n % 1e8) / 1e4);
  const th = Math.floor(man / 1000), rest = man % 1000;
  const manPart = th || rest ? `${th ? `${th}천` : ""}${rest ? ` ${rest}` : ""}만`.trim() : "";
  return `${[eok ? `${eok}억` : "", manPart].filter(Boolean).join(" ")} 원`; // 1억 원 · 8천만 원 · 1억 5천만 원
};

type SumRow = { label: string; sty: number; col: number; sku: number; qty: number; amt: number; share: number };
/** picked(품번칼라 묶음)를 요약 양식으로 집계 — 재고금액 = 행사가(sowPrice) × 투입수량 */
export function buildSowSummary(picked: any[], ev: SowEvent, cap: { desks: number; hangers: number }, refYear: number) {
  type Acc = { sty: Set<string>; col: number; sku: number; qty: number; amt: number };
  const mk = (): Acc => ({ sty: new Set(), col: 0, sku: 0, qty: 0, amt: 0 });
  const add = (m: Map<string, Acc>, key: string, p: any, q: number, k: number, a: number) => {
    const x = m.get(key) || m.set(key, mk()).get(key)!;
    x.sty.add(p.style);
    if (q > 0) { x.col += 1; x.sku += k; x.qty += q; x.amt += a; }
  };
  const bySeason = new Map<string, Acc>(), byGender = new Map<string, Acc>(), byCat = new Map<string, Acc>(), byItem = new Map<string, Acc>();
  const total = mk();
  for (const p of picked) {
    const live = (p.skus as any[]).filter((k) => k.qty > 0);
    const q = live.reduce((a, k) => a + k.qty, 0);
    if (!q) continue;
    const a = q * (p.sowPrice || 0);
    const season = String(p.season || "").replace(/\s/g, "");
    const gender = p.sex || parseStyleCode(p.style, refYear)?.gender || "미분류"; // 양식과 같이 ERP 성별(보관 상품정보 L열) 우선
    const cat = SOW_SUM_CAT1.includes(p.cat) ? p.cat : p.cat || "기타";
    const item = p.item || p.bok || "미분류";
    add(bySeason, season, p, q, live.length, a);
    add(byGender, gender, p, q, live.length, a);
    add(byCat, cat, p, q, live.length, a);
    add(byItem, `${cat}|${item}`, p, q, live.length, a);
    total.sty.add(p.style); total.col += 1; total.sku += live.length; total.qty += q; total.amt += a;
  }
  const row = (label: string, x?: Acc): SumRow => ({ label, sty: x ? x.sty.size : 0, col: x ? x.col : 0, sku: x ? x.sku : 0, qty: x ? x.qty : 0, amt: x ? x.amt : 0, share: x && total.amt ? x.amt / total.amt : 0 });
  // 시즌: 23봄~26겨울 전부(0도 표시) + 그 밖의 시즌은 뒤에 덧붙임
  const seasonList: string[] = [];
  for (let y = 23; y <= 26; y++) for (const s of ["봄", "여름", "가을", "겨울"]) seasonList.push(`${y}${s}`);
  for (const k of bySeason.keys()) if (!seasonList.includes(k)) seasonList.push(k);
  const genderList = ["남성", "여성", "공용", ...[...byGender.keys()].filter((k) => !["남성", "여성", "공용"].includes(k))];
  const catList = [...SOW_SUM_CAT1, ...[...byCat.keys()].filter((k) => !SOW_SUM_CAT1.includes(k))];
  const detail = catList.map((c) => {
    const items = [...(SOW_SUM_CAT2[c] || [])];
    for (const k of byItem.keys()) { const [cc, it] = k.split("|"); if (cc === c && !items.includes(it)) items.push(it); }
    return { cat: c, rows: items.map((it) => row(it, byItem.get(`${c}|${it}`))) };
  });
  return {
    header: {
      store: ev.store,
      schedule: `${ev.start.slice(5).replace("-", "/")} ~ ${ev.end.slice(5).replace("-", "/")} (${ev.days}일간)`,
      place: ev.location || "-",
      scale: `매대${cap.desks} , 행거${cap.hangers}`,
      target: ev.target ? sumKrw(ev.target) : "-",
    },
    seasons: seasonList.map((k) => row(k, bySeason.get(k))),
    genders: genderList.map((k) => row(k, byGender.get(k))),
    cats: catList.map((k) => row(k, byCat.get(k))),
    detail,
    total: { label: "합계", sty: total.sty.size, col: total.col, sku: total.sku, qty: total.qty, amt: total.amt, share: total.amt ? 1 : 0 } as SumRow,
  };
}

export async function buildSowPlan(o: SowPlanOpts) {
  const t0 = Date.now();
  const today = kstToday();
  const [all, salesRows, info, wh, storeStock, pip, refs] = await Promise.all([
    readSowEvents(),
    readSalesSummaryRowsForReports(),
    readStyleInfo().catch(() => ({} as Record<string, string[]>)),
    readWarehouseStockSnapshot(),
    readStoreStockSnapshot().catch(() => ({ rows: [] as any[], meta: null })),
    readPipInfo(),
    readProductRefs().catch(() => [] as any[]),
  ]);
  const priceHist = new Map<string, { price: number; date: string; store: string }>();
  for (const h of await readSowPriceHistory().catch(() => [] as any[])) {
    const cur = priceHist.get(h.style);
    if (!cur || h.date > cur.date) priceHist.set(h.style, { price: h.price, date: h.date, store: h.store });
  }
  // 2026-11-24 소천님: 러닝의 예전(구)품번도 출고 후보에서 빼야 함(예: WBD3L04501·WBD3L04503 = GF7LKC501·503의 구품번).
  // 러닝 묶음 = 상품_기준표 재런칭(새↔예전) + 보관 상품정보 P열 통합품번이 자기와 다른 품번·그 통합품번
  const runningFamily = new Set<string>(buildRefMaps(refs as any).relaunch);
  for (const [st, v] of Object.entries(info)) {
    const main = up(v[7]);
    if (main && main !== st) {
      runningFamily.add(st);
      runningFamily.add(main);
    }
  }
  const ev = all.find((e) => e.id === String(o.id));
  if (!ev) throw new Error("행사를 찾지 못했어요(세부일정 행 번호 확인).");
  const match = buildStoreMatcher(salesRows as any);
  const daily = new Map<string, Map<string, number>>();
  for (const r of salesRows as any[]) {
    const m = daily.get(r.storeName) || daily.set(r.storeName, new Map()).get(r.storeName)!;
    m.set(r.date, (m.get(r.date) || 0) + Number(r.amount || 0));
  }

  // ---- 매출 예측: 기준선 × 증가율(과거 SOW 실적 ÷ 그때 기준선)
  const baseCut = (e: SowEvent) => (e.start <= today ? e.start : today); // 기준선은 시작 전(또는 오늘 전) 8주
  const baseOf = (e: SowEvent) => {
    const m = match(e.store);
    const dm = m ? daily.get(m.name) : undefined;
    const cut = baseCut(e);
    // 미래 행사는 "가장 최근 같은 요일" 8주로
    return dateRange(e.start, e.end).map((d) => {
      let ref = d;
      while (ref >= cut) ref = addDays(ref, -7);
      return { date: d, base: baselineFor(dm, addDays(ref, 7), cut) };
    });
  };
  const past = all.filter((e) => e.end < today && e.start >= addDays(today, -400) && e.id !== ev.id);
  const lifts: { id: string; store: string; start: string; end: string; actual: number; base: number; lift: number; same: boolean }[] = [];
  for (const e of past) {
    const m = match(e.store);
    const dm = m ? daily.get(m.name) : undefined;
    if (!dm) continue;
    const act = dateRange(e.start, e.end).reduce((a, d) => a + (dm.get(d) || 0), 0);
    const base = baseOf(e).reduce((a, x) => a + x.base, 0);
    if (act > 0 && base > 0) lifts.push({ id: e.id, store: e.store, start: e.start, end: e.end, actual: act, base, lift: act / base, same: !!(m && match(ev.store)?.name === m.name) });
  }
  const median = (xs: number[]) => {
    if (!xs.length) return 0;
    const s = [...xs].sort((a, b) => a - b);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
  };
  const sameStore = lifts.filter((l) => l.same);
  const liftAll = median(lifts.map((l) => l.lift));
  const lift = sameStore.length ? (median(sameStore.map((l) => l.lift)) * sameStore.length + liftAll) / (sameStore.length + 1) : liftAll || 1;
  const days = baseOf(ev).map((x) => ({ ...x, dow: dow(x.date), forecast: x.base * lift }));
  const baseSum = days.reduce((a, x) => a + x.base, 0);
  const forecast = baseSum * lift;

  const ratio = o.ratio && o.ratio > 0 ? o.ratio : 1.75; // 2026-11-24 소천님: 재고 배수 1.75배
  const basis = o.basis === "target" && ev.target > 0 ? "target" : "forecast";
  // 2026-12-29 소천님: 투입 목표 = 예측(또는 목표) × 이월 판매 비중 × 배수 — SOW 매출 중 우리가 투입하는 이월(계절 맞는 이월, 러닝·ACC 제외)은 일부라서.
  //   비중은 아래(판매 기록을 읽은 뒤) 최근 SOW에서 계산하고 goalAmt를 다시 정함.
  let goalAmt = (basis === "target" ? ev.target : forecast) * ratio;

  // ---- 진열 용량
  const desks = o.desks ?? ev.desks;
  const hangers = o.hangers ?? ev.hangers;
  const deskSku = o.deskSku || 20, hangerSku = o.hangerSku || 8, perSku = o.perSku || 2, maxPerSku = Math.max(perSku, o.maxPerSku || 20);
  const cap = { desk: desks * deskSku, hanger: hangers * hangerSku };

  // ---- 후보: 창고 가용(오프) 있는 바코드 중 "행사 시작일 기준 이월 + 지금 계절에 맞는 시즌"
  const ref = new Date(`${ev.start}T00:00:00+09:00`);
  const exclude = new Set((o.exclude || ["ACC", "기타", "SHOES", "SWIM"]).map((x) => x.toUpperCase()));
  const m = match(ev.store);
  const storeKey = m ? normalizeStoreKey(m.name) : normalizeStoreKey(ev.store);
  const storeHave = new Map<string, number>();
  for (const r of storeStock.rows as any[]) {
    if (normalizeStoreKey(r.storeName) !== storeKey) continue;
    const k = `${up(r.styleCode)}|${up(r.color)}|${normSize(r.size)}`;
    storeHave.set(k, (storeHave.get(k) || 0) + Number(r.stock || 0));
  }
  type Sku = { style: string; color: string; size: string; barcode: string; avail: number; qty: number; baseQty: number; price: number; consumer: number; storeStock: number; val: number }; // val = 행사가(투입 금액 계산용)
  const groups = new Map<string, { style: string; color: string; name: string; colorName: string; cat: string; bok: string; item: string; sex: string; season: string; slot: "desk" | "hanger"; skus: Sku[]; avail: number }>();
  for (const r of wh.rows as any[]) {
    const avail = Number(r.offlineStock || 0);
    if (avail <= 0) continue;
    const st = up(r.styleCode), co = up(r.color), sz = normSize(r.size);
    const p = parseStyleCode(st, ref.getFullYear());
    // 러닝(신품번 시즌자리 5~8)은 계속 파는 상품이라 이월 행사 후보에서 뺌(소천님: 계절 맞는 이월만)
    if (!p || p.isRunning || runningFamily.has(st) || !isCarryover(p, ref) || !isSeasonAppropriateNow(p.season, ref)) continue;
    const inf = info[st] || [];
    const cat = up(inf[0]);
    if (exclude.has(cat)) continue;
    const k = `${st}|${co}`;
    const pi = pip.get(`${st}|${co}|${sz}`) || pip.get(`${st}|${co}|`) || pip.get(`${st}||`);
    const g = groups.get(k) || { style: st, color: co, name: pi?.name || inf[5] || "", colorName: pi?.colorName || "", cat: inf[0] || "", bok: inf[1] || "", item: inf[2] || "", sex: inf[4] || "", season: `${String(p.year).slice(2)} ${SEASON_LABEL[p.season]}`, slot: HANGER_CATS.test(cat) ? "hanger" : "desk", skus: [], avail: 0 };
    g.skus.push({ style: st, color: co, size: sz, barcode: t(r.barcode), avail, qty: Math.min(perSku, avail), baseQty: Math.min(perSku, avail), price: pi?.price || 0, consumer: pi?.consumer || 0, storeStock: storeHave.get(`${st}|${co}|${sz}`) || 0, val: 0 });
    g.avail += avail;
    groups.set(k, g);
  }

  // 2026-12-03 소천님: 투입 금액은 "실제 나올 매출" = 행사가 기준(예전엔 현재 판매가 기준이라 행사가로 팔면 목표보다 적게 투입됐음).
  //  품번마다 행사가 제안(지난 행사가 → 현재가×0.54 단계)을 미리 정해 바코드 금액에 씀(행사가를 못 정하면 현재가).
  for (const g of groups.values()) {
    const k0 = g.skus[0];
    const sg = suggestPrice(k0?.consumer || 0, k0?.price || 0, priceHist.get(g.style));
    for (const k of g.skus) k.val = sg.price || k.price;
  }

  // ---- 순위(2026-12-21 소천님: 과거 판매를 더 반영): 품번칼라마다 "점포·하루당 판매"로 맞춘 점수
  //   ① 이 점포의 지난 SOW 기간 판매 ×2  ② 전 점포 지난 SOW 기간 판매(최근 120일 + 작년 같은 시기 ±45일 행사)
  //   ③ 작년 같은 기간(행사일 −364일 ±7일) 오프라인 판매  ④ 최근 28일 오프라인 판매  → 합이 큰 순(같으면 창고 가용 많은 순)
  //   예전엔 ① 없이 ②(최근 120일만) → ④ 순서로만 정렬해서, 겨울 이월은 여름·가을 행사 기록이 거의 0이라 ④가 사실상 순서를 정했음.
  const lyFrom = addDays(ev.start, -364 - 45), lyTo = addDays(ev.end, -364 + 45);
  const recentEvents = all.filter((e) => e.id !== ev.id && e.end < today && (e.start >= addDays(today, -120) || (e.start >= lyFrom && e.start <= lyTo)));
  const myCode = m?.code || "";
  const codeOfEvent = new Map<string, Set<string>>(); // 날짜 → 그날 SOW 중이던 채널코드
  let sowStoreDays = 0, mySowDays = 0;
  for (const e of recentEvents) {
    const c = match(e.store)?.code;
    if (!c) continue;
    for (const d of dateRange(e.start, e.end)) {
      const set = codeOfEvent.get(d) || codeOfEvent.set(d, new Set()).get(d)!;
      if (set.has(c)) continue;
      set.add(c);
      sowStoreDays++;
      if (c === myCode) mySowDays++;
    }
  }
  const recent28 = dateRange(addDays(today, -28), addDays(today, -1));
  const lyDates = dateRange(addDays(ev.start, -364 - 7), addDays(ev.end, -364 + 7)).filter((d) => d < today);
  const { rows: hist } = await readArchivedSales([...new Set([...codeOfEvent.keys(), ...recent28, ...lyDates])].sort(), { maxGap: 60 });
  const r28 = new Set(recent28), lySet = new Set(lyDates);
  const sowQty = new Map<string, number>(), myQty = new Map<string, number>(), lyQty = new Map<string, number>(), recQty = new Map<string, number>();
  const sizeQty = new Map<string, number>(); // 품번|칼라|사이즈 → 위 기간들 판매 합(사이즈 비율용)
  const catSize = new Map<string, number>(); // 품목|사이즈 → 판매(품번칼라 기록이 적을 때 쓰는 품목 사이즈 비율)
  const recStores = new Set<string>(), lyStores = new Set<string>();
  const addTo = (mp: Map<string, number>, k: string, v: number) => mp.set(k, (mp.get(k) || 0) + v);
  for (const r of hist) {
    if (r.team !== "오프라인팀") continue;
    const q = Number(r.qty) || 0;
    const ch = String(r.channelCode);
    if (r28.has(r.date)) recStores.add(ch);
    if (lySet.has(r.date)) lyStores.add(ch);
    const k = `${up(r.styleCode)}|${up(r.colorCode)}`;
    const g = groups.get(k);
    if (!g) continue;
    let used = false;
    if (codeOfEvent.get(r.date)?.has(ch)) { addTo(sowQty, k, q); used = true; if (ch === myCode) addTo(myQty, k, q); }
    if (lySet.has(r.date)) { addTo(lyQty, k, q); used = true; }
    if (r28.has(r.date)) { addTo(recQty, k, q); used = true; }
    if (used) {
      const sz = normSize(r.size);
      addTo(sizeQty, `${k}|${sz}`, q);
      addTo(catSize, `${up(g.cat)}|${sz}`, q);
    }
  }
  // ---- 이월 판매 비중(2026-12-29 소천님): 최근 끝난 SOW마다 그 점포·기간 오프라인 매출 중
  //   "그 행사 시작일 기준 투입 대상"(이월 + 계절 맞음, 러닝·러닝 구품번·ACC 등 제외) 판매 금액 비중 → 최근 60일(3건 미만이면 120일) 중앙값,
  //   같은 점포 기록이 있으면 증가율과 같은 방식으로 섞음. 12월 행사 49~73%, 10~11월 5~48%였음(26 가을이 12월부터 이월로 넘어감).
  const shareEvents: { id: string; store: string; start: string; end: string; total: number; elig: number; share: number; same: boolean }[] = [];
  {
    const tot = new Map<string, number>(), el = new Map<string, number>();
    const evOf = new Map<string, SowEvent>(); // 날짜|채널 → 행사
    for (const e of recentEvents) {
      if (e.start < addDays(today, -120)) continue;
      const c = match(e.store)?.code;
      if (!c) continue;
      for (const d of dateRange(e.start, e.end)) if (!evOf.has(`${d}|${c}`)) evOf.set(`${d}|${c}`, e);
    }
    const eligCache = new Map<string, boolean>();
    for (const r of hist) {
      if (r.team !== "오프라인팀") continue;
      const e = evOf.get(`${r.date}|${r.channelCode}`);
      if (!e) continue;
      const a = Number(r.amount) || 0;
      tot.set(e.id, (tot.get(e.id) || 0) + a);
      const st = up(r.styleCode);
      const ck = `${e.id}|${st}`;
      let ok = eligCache.get(ck);
      if (ok === undefined) {
        const eref = new Date(`${e.start}T00:00:00+09:00`);
        const p = parseStyleCode(st, eref.getFullYear());
        ok = !!p && !p.isRunning && !runningFamily.has(st) && isCarryover(p, eref) && isSeasonAppropriateNow(p.season, eref) && !exclude.has(up((info[st] || [])[0]));
        eligCache.set(ck, ok);
      }
      if (ok) el.set(e.id, (el.get(e.id) || 0) + a);
    }
    for (const e of recentEvents) {
      const t2 = tot.get(e.id) || 0;
      if (t2 <= 0) continue;
      const e2 = el.get(e.id) || 0;
      shareEvents.push({ id: e.id, store: e.store, start: e.start, end: e.end, total: t2, elig: e2, share: e2 / t2, same: !!(m && match(e.store)?.name === m.name) });
    }
    shareEvents.sort((a, b) => (a.start < b.start ? 1 : -1));
  }
  // 시즌이 넘어가면(예: 12월부터 26 가을이 이월) 비중이 확 바뀜 → 가장 최근에 끝난 행사 기준 30일 안 행사만(3건 미만이면 60일, 그다음 전부)
  const latestEnd = shareEvents.reduce((mx, x) => (x.end > mx ? x.end : mx), "");
  const within = (n: number) => shareEvents.filter((x) => latestEnd && x.end >= addDays(latestEnd, -n));
  const shareWindow = within(30).length >= 3 ? 30 : within(60).length >= 3 ? 60 : 120;
  const sharePool = shareWindow === 120 ? shareEvents : within(shareWindow);
  const shareAll = median(sharePool.map((x) => x.share));
  const shareSame = sharePool.filter((x) => x.same);
  const autoShare = sharePool.length ? (shareSame.length ? (median(shareSame.map((x) => x.share)) * shareSame.length + shareAll) / (shareSame.length + 1) : shareAll) : 0;
  const carryShare = o.carryShare !== undefined && o.carryShare !== null && !Number.isNaN(o.carryShare) ? o.carryShare : autoShare;
  const useShare = carryShare > 0 && carryShare < 1.0001;
  if (useShare) goalAmt = (basis === "target" ? ev.target : forecast) * carryShare * ratio;

  const per = (q: number, base: number) => (base > 0 ? q / base : 0);
  const ranked = [...groups.entries()]
    .map(([k, g]) => {
      const sow = sowQty.get(k) || 0, mine = myQty.get(k) || 0, ly = lyQty.get(k) || 0, rec = recQty.get(k) || 0;
      const score = 2 * per(mine, mySowDays) + per(sow, sowStoreDays) + per(ly, lyDates.length * Math.max(1, lyStores.size)) + per(rec, 28 * Math.max(1, recStores.size));
      return { k, g, sow, mine, ly, rec, score };
    })
    .sort((a, b) => b.score - a.score || b.g.avail - a.g.avail);

  // ---- 고르기: 매대·행거 칸(바코드 수)이 남고 투입 금액이 목표(×배수)에 못 미치는 동안(고를 때는 바코드당 5장으로 어림)
  const SEL_QTY = 5;
  const used = { desk: 0, hanger: 0 };
  let amt = 0, qty = 0;
  const picked: any[] = [];
  // 행거(아우터)를 먼저 칸만큼 채우고, 매대는 투입 목표 금액까지(칸이 남으면 남은 대로)
  const order = [...ranked.filter((x) => x.g.slot === "hanger"), ...ranked.filter((x) => x.g.slot === "desk")];
  let est = 0;
  for (const x of order) {
    const slot = x.g.slot;
    if (slot === "desk" && est >= goalAmt && goalAmt > 0) break;
    const skus = x.g.skus.sort((a, b) => a.size.localeCompare(b.size, "en", { numeric: true }));
    if (used[slot] + skus.length > cap[slot]) continue;
    used[slot] += skus.length;
    est += skus.reduce((s, k) => s + Math.min(SEL_QTY, k.avail) * (k.val || k.price), 0);
    picked.push({ ...x.g, skus, score: x.score, sowQty: x.sow, storeSowQty: x.mine, lyQty: x.ly, recentQty: x.rec, qty: 0, amt: 0, curAmt: 0, consumerAmt: 0 });
    if (used.desk >= cap.desk && used.hanger >= cap.hanger) break;
  }

  // ---- 수량(2026-12-21 소천님): 바코드마다 똑같은 장수가 아니라 과거 판매 비율대로 나눔
  //   바코드 몫 = 품번칼라 점수 × 사이즈 비율(그 품번칼라 판매 6장↑면 자기 사이즈 비율, 아니면 같은 품목 사이즈 비율, 그것도 없으면 똑같이)
  //   투입 목표(행사가 기준)에 맞춰 전체 장수를 정하고, 바코드당 최소(기본 2장) ~ 최대(기본 20장)·창고 가용 안에서 반올림.
  //   기초 = 최소 장수, 추가 = 판매 비율로 더 얹은 장수(화면 파란 +숫자).
  const minQ = Math.max(1, perSku);
  const scores = picked.map((p) => p.score).filter((x) => x > 0).sort((a, b) => a - b);
  const floorScore = scores.length ? scores[Math.floor(scores.length / 2)] * 0.2 : 1; // 기록 없는 품번칼라도 조금은 몫을 받게
  const weights: { k: Sku; w: number; lo: number; hi: number }[] = [];
  for (const p of picked) {
    const key = `${p.style}|${p.color}`;
    const own = p.skus.map((k: Sku) => sizeQty.get(`${key}|${k.size}`) || 0);
    const ownTot = own.reduce((a: number, b: number) => a + b, 0);
    const cat = p.skus.map((k: Sku) => catSize.get(`${up(p.cat)}|${k.size}`) || 0);
    const catTot = cat.reduce((a: number, b: number) => a + b, 0);
    const n = p.skus.length;
    p.sizeBasis = ownTot >= 6 ? "품번칼라" : catTot > 0 ? "품목" : "같게";
    p.skus.forEach((k: Sku, i: number) => {
      const share = ownTot >= 6 ? (own[i] + 0.5) / (ownTot + 0.5 * n) : catTot > 0 ? (cat[i] + 0.5) / (catTot + 0.5 * n) : 1 / n;
      const hi = Math.min(k.avail, maxPerSku);
      weights.push({ k, w: (p.score + floorScore) * share, lo: Math.min(minQ, hi), hi });
    });
  }
  const sumW = weights.reduce((a, x) => a + x.w, 0) || 1;
  const allocAt = (Q: number) => weights.reduce((s, x) => s + Math.max(x.lo, Math.min(x.hi, Math.round((Q * x.w) / sumW))) * (x.k.val || x.k.price), 0);
  let Q = 0;
  if (goalAmt > 0) {
    let lo = 0, hi = weights.reduce((a, x) => a + x.hi, 0) * 4 + 1;
    for (let it = 0; it < 50; it++) { const mid = (lo + hi) / 2; if (allocAt(mid) < goalAmt) lo = mid; else hi = mid; }
    Q = hi;
  } else {
    Q = weights.length * SEL_QTY;
  }
  for (const x of weights) {
    x.k.qty = Math.max(x.lo, Math.min(x.hi, Math.round((Q * x.w) / sumW)));
    x.k.baseQty = x.lo;
  }
  let baseAmt = 0, baseQtySum = 0;
  for (const p of picked) {
    p.qty = p.skus.reduce((s: number, k: Sku) => s + k.qty, 0);
    p.amt = p.skus.reduce((s: number, k: Sku) => s + k.qty * (k.val || k.price), 0);
    p.curAmt = p.skus.reduce((s: number, k: Sku) => s + k.qty * k.price, 0);
    p.consumerAmt = p.skus.reduce((s: number, k: Sku) => s + k.qty * k.consumer, 0);
    amt += p.amt;
    qty += p.qty;
    baseQtySum += p.skus.reduce((s: number, k: Sku) => s + k.baseQty, 0);
    baseAmt += p.skus.reduce((s: number, k: Sku) => s + k.baseQty * (k.val || k.price), 0);
  }
  picked.sort((a, b) => (a.slot === b.slot ? 0 : a.slot === "hanger" ? -1 : 1));
  const store = m;
  // ---- 행사가 제안(품번 단위, 칼라 공통) + 매대·행거 배치(2026-11-24 소천님)
  for (const p of picked) {
    const k0 = p.skus[0] || {};
    const sg = suggestPrice(k0.consumer || 0, k0.price || 0, priceHist.get(p.style));
    p.sowPrice = sg.price;
    p.priceWhy = sg.why;
    p.consumer = k0.consumer || 0;
    p.current = k0.price || 0;
    p.discount = (p.current || p.consumer) ? 1 - p.sowPrice / (p.current || p.consumer) : null; // 현재가 대비
  }
  // 바코드가 아주 적은 가격 단계(3개 미만)는 바로 아래 단계로 합쳐 가격 종류를 줄임(지난 행사가 있는 품번은 그대로)
  for (const slot of ["desk", "hanger"] as const) {
    const cnt = new Map<number, number>();
    for (const p of picked.filter((x) => x.slot === slot)) cnt.set(p.sowPrice, (cnt.get(p.sowPrice) || 0) + p.skus.length);
    const tiers = [...cnt.keys()].sort((a, b) => b - a);
    for (const p of picked.filter((x) => x.slot === slot)) {
      if ((cnt.get(p.sowPrice) || 0) >= 3 || priceHist.has(p.style) || SOW_KEEP_TIERS.has(p.sowPrice)) continue;
      const lower = tiers.find((x) => x < p.sowPrice && (cnt.get(x) || 0) >= 3);
      if (lower) {
        p.sowPrice = lower;
        p.priceWhy += ` → ${lower.toLocaleString("ko-KR")}로 맞춤(가격 종류 줄이기)`;
        p.discount = (p.current || p.consumer) ? 1 - lower / (p.current || p.consumer) : null;
      }
    }
  }
  const byPrice = (a: any, b: any) => b.sowPrice - a.sowPrice || (b.sowQty || 0) - (a.sowQty || 0);
  const layoutMode = o.layoutMode === "price" ? "price" : "sku";
  const tol = o.tol ?? 20;
  const priceMerges: { kind: string; from: number; to: number; n: number }[] = [];
  const lay = (slot: "hanger" | "desk", per: number, cnt: number, kind: "매대" | "행거") => {
    const its = picked.filter((p) => p.slot === slot).sort(byPrice);
    if (layoutMode === "sku") return layoutFixtures(its, per, cnt, kind);
    const r = layoutFixturesByPrice(its, per, cnt, kind, tol);
    priceMerges.push(...r.merged.map((x) => ({ kind, ...x })));
    return r.fx;
  };
  const layout = [...lay("hanger", hangerSku, hangers, "행거"), ...lay("desk", deskSku, desks, "매대")].map((f) => ({ ...f, items: f.items.map((p: any) => ({ style: p.style, color: p.color, name: p.name, colorName: p.colorName, cat: p.cat, bok: p.bok, season: p.season, consumer: p.consumer, current: p.current, sowPrice: p.sowPrice, discount: p.discount, qty: p.qty, sizes: p.skus.map((k: any) => ({ size: k.size, qty: k.qty, barcode: k.barcode })) })) }));
  const priceList = [...new Map(picked.map((p) => [p.style, p])).values()]
    .sort((a, b) => b.sowPrice - a.sowPrice || a.style.localeCompare(b.style))
    .map((p) => ({ style: p.style, name: p.name, consumer: p.consumer, current: p.current, sowPrice: p.sowPrice, discount: p.discount, cat: p.cat, why: p.priceWhy }));
  const sowValue = picked.reduce((s, p) => s + p.sowPrice * p.qty, 0);

  const upload = picked.flatMap((p) => p.skus.map((k: Sku) => ({ 채널: store?.code || "", 바코드: k.barcode, 출고차수: "1", 의뢰수량: k.qty, 대분류: "", 비고: `SOW ${ev.start.slice(5)}~${ev.end.slice(5)} ${p.slot === "hanger" ? "행거" : "매대"}` })));

  return {
    event: ev,
    store,
    forecast: { baseSum, lift, liftAll, sameStoreLifts: sameStore, lifts: lifts.sort((a, b) => (a.start < b.start ? 1 : -1)).slice(0, 30), days, amount: forecast },
    basis, ratio, goalAmt,
    carryShare: { used: useShare, share: useShare ? carryShare : 1, auto: autoShare, manual: o.carryShare !== undefined && o.carryShare !== null, window: shareWindow, all: shareAll, same: shareSame.length ? median(shareSame.map((x) => x.share)) : null, events: sharePool.map(({ same, ...x }) => ({ ...x, same })).slice(0, 20) },
    capacity: { desks, hangers, deskSku, hangerSku, perSku, maxPerSku, desk: cap.desk, hanger: cap.hanger, usedDesk: used.desk, usedHanger: used.hanger },
    plan: { amt, qty, curAmt: picked.reduce((s, p) => s + p.curAmt, 0), baseAmt, baseQty: baseQtySum, addAmt: amt - baseAmt, addQty: qty - baseQtySum, consumerAmt: picked.reduce((s, p) => s + p.consumerAmt, 0), styles: picked.length, ratioToForecast: forecast ? amt / forecast : 0, ratioToTarget: ev.target ? amt / ev.target : 0 },
    picked,
    layout,
    layoutMode,
    tol,
    priceMerges,
    priceList,
    sowValue,
    summary: buildSowSummary(picked, ev, { desks, hangers }, ref.getFullYear()),
    candidates: ranked.length,
    upload,
    inputs: { warehouse: (wh as any).meta?.uploadedAt || "", storeStock: (storeStock as any).meta?.uploadedAt || "", sowHistoryEvents: recentEvents.length, sowStoreDays, mySowDays, lyFrom: lyDates[0] || "", lyTo: lyDates[lyDates.length - 1] || "" },
    ms: Date.now() - t0,
  };
}
