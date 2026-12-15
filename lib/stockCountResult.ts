// 2026-12-15 소천님: 재고조사(임시) 결과 탭 — 일정 달력(12/14~12/30, AM/PM, 완료/미완료) + 점포별 재고조사 결과(로스 수량·금액).
// 결과 파일 = ERP 재고조사 결과 엑셀(sheet1: 스타일·칼라·사이즈·전산(I)·실사(J)·차이(K)·원가(M)·TAG가(N)·TAG금액(O)).
// 로스 = 전산 − 실사(차이). 금액 = 차이 × TAG가 / × 원가(보관 시트 상품정보 O열 원가 1순위, 없으면 파일 원가).
// 사은품은 MARK_DB "재고조사_사은품"(스타일)로 빼고 볼 수 있음. 위탁·용인은 재고조사 안 함(목록에서 뺌).
import { gzipSync, gunzipSync } from "zlib";
import { ensureSheetExistsById as ensureRaw, getDbSheetId, getSheetValuesById as getRaw, replaceSheetValuesById } from "@/lib/googleSheets";

// 구글 시트 1분당 읽기 한도(429·Quota exceeded) — 같은 서비스 계정을 PC 작업과 같이 써서 낮에 자주 걸림 → 15·30·45초 뒤 다시
const isQuota = (e: any) => /quota|rate limit|429/i.test(String(e?.message || e));
async function retry<T>(fn: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await fn(); } catch (e) { if (!isQuota(e) || i >= 3) throw e; await new Promise((r) => setTimeout(r, 15000 * (i + 1))); }
  }
}
const getSheetValuesById = (id: string, tab: string, range: string) => retry(() => getRaw(id, tab, range));
const ensured = new Set<string>(); // 탭 확인은 서버당 한 번만(확인도 읽기 한도를 씀)
async function ensureSheetExistsById(id: string, tab: string, head: string[]) {
  if (ensured.has(id + tab)) return;
  await retry(() => ensureRaw(id, tab, head));
  ensured.add(id + tab);
}
import { PIP_ARCHIVE_SHEET_ID } from "@/lib/pipArchive";

export const SC_STORES: { name: string; group: string; code: string }[] = [
  ["신사 플래그십", "로드샵", "21011"], ["한남 플래그십", "로드샵", "21012"], ["성수 플래그십", "로드샵", "21030"], ["서울숲 플래그십", "로드샵", "21034"],
  ["신세계 센텀시티점", "백화점", "31001"], ["현대백화점 신촌점", "백화점", "31031"], ["신세계 의정부점", "백화점", "32005"], ["롯데백화점 평촌점", "백화점", "32033"],
  ["신세계 대전점", "백화점", "34002"], ["신세계 광주점", "백화점", "35002"], ["롯데백화점 광복점", "백화점", "36001"],
  ["아이파크몰 용산점", "쇼핑몰", "51018"], ["타임스퀘어 영등포점", "쇼핑몰", "51024"], ["스타필드 고양점", "쇼핑몰", "52006"], ["스타필드 빌리지 운정점", "쇼핑몰", "52034"],
  ["현대커넥트 청주점", "쇼핑몰", "54001"], ["LF스퀘어 광양점", "쇼핑몰", "55001"],
  ["롯데아울렛 서울역점", "아울렛", "41001"], ["현대아울렛 송도점", "아울렛", "42002"], ["현대아울렛 남양주점", "아울렛", "42004"],
  ["롯데아울렛 김해점", "아울렛", "46003"], ["롯데아울렛 동부산", "아울렛", "46004"],
].map(([name, group, code]) => ({ name, group, code }));

const GIFT_TAB = "재고조사_사은품";
const SCHED_TAB = "재고조사_일정";
const RES_TAB = "재고조사_결과";
// 2026-12-15 소천님이 준 사은품 시트(신사 결과 파일 "사은품" 시트) — 시트가 비었을 때 기본값
const DEFAULT_GIFTS = ["GE4LFG516", "QBE3U98007", "GF4LFG512", "GF4LFG513", "QBD1U98001", "GF3UFG101", "GF2UFG107", "GF4UFG101", "QBD1U98002", "SBD1U98002", "QBE2U98011", "QBE2U98009", "SBE2U98009", "QBD2U98013"];
const t = (v: any) => String(v ?? "").trim();
const now = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19).replace("T", " ");

// ── 사은품
export async function readGifts(): Promise<string[]> {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, GIFT_TAB, ["스타일", "메모", "저장시각"]);
  const rows = await getSheetValuesById(id, GIFT_TAB, "A:C");
  const list = rows.slice(1).map((r) => t(r[0]).toUpperCase()).filter(Boolean);
  if (list.length) return [...new Set(list)];
  await replaceSheetValuesById(id, GIFT_TAB, [["스타일", "메모", "저장시각"], ...DEFAULT_GIFTS.map((s) => [s, "2026-12-15 소천님 사은품 시트", now()])], "A:C");
  return DEFAULT_GIFTS;
}
export async function saveGifts(styles: string[]) {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, GIFT_TAB, ["스타일", "메모", "저장시각"]);
  const list = [...new Set(styles.map((s) => t(s).toUpperCase()).filter(Boolean))];
  await replaceSheetValuesById(id, GIFT_TAB, [["스타일", "메모", "저장시각"], ...list.map((s) => [s, "", now()])], "A:C");
  return list;
}

// ── 일정
export type SchedRow = { date: string; slot: string; store: string; code: string; memo: string };
export async function readSchedule(): Promise<SchedRow[]> {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, SCHED_TAB, ["날짜", "시간", "매장", "채널코드", "메모"]);
  const rows = await getSheetValuesById(id, SCHED_TAB, "A:E");
  return rows.slice(1).filter((r) => t(r[0]) && t(r[2])).map((r) => ({ date: t(r[0]), slot: t(r[1]).toUpperCase() || "AM", store: t(r[2]), code: t(r[3]), memo: t(r[4]) }));
}
export async function saveSchedule(list: SchedRow[]) {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, SCHED_TAB, ["날짜", "시간", "매장", "채널코드", "메모"]);
  const rows = list.filter((r) => r.date && r.store).map((r) => {
    const st = SC_STORES.find((s) => s.name === r.store || s.code === r.code);
    return [r.date, (r.slot || "AM").toUpperCase(), st?.name || r.store, st?.code || r.code || "", r.memo || ""];
  });
  rows.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
  await replaceSheetValuesById(id, SCHED_TAB, [["날짜", "시간", "매장", "채널코드", "메모"], ...rows], "A:E");
  return readSchedule();
}

// ── 결과
// 입력 줄: [스타일, 칼라, 사이즈, 품명, 전산, 실사, TAG가, 파일원가]
type InLine = [string, string, string, string, number, number, number, number];
type Agg = { book: number; count: number; short: number; over: number; net: number; bookTag: number; shortTag: number; overTag: number; netTag: number; bookCost: number; shortCost: number; overCost: number; netCost: number; skus: number };
const emptyAgg = (): Agg => ({ book: 0, count: 0, short: 0, over: 0, net: 0, bookTag: 0, shortTag: 0, overTag: 0, netTag: 0, bookCost: 0, shortCost: 0, overCost: 0, netCost: 0, skus: 0 });

let costCache: { at: number; map: Map<string, number>; names: Map<string, string> } | null = null;
async function readStyleInfoForCount() {
  if (costCache && Date.now() - costCache.at < 30 * 60e3) return costCache;
  const vals = await getSheetValuesById(PIP_ARCHIVE_SHEET_ID, "상품정보", "B:O");
  const map = new Map<string, number>(), names = new Map<string, string>();
  for (const r of vals.slice(1)) {
    const st = t(r[0]).toUpperCase();
    const c = Number(String(r[13] ?? "").replace(/,/g, ""));
    if (st && c > 0 && !map.has(st)) map.set(st, c);
    if (st && t(r[1]) && !names.has(st)) names.set(st, t(r[1]));
  }
  costCache = { at: Date.now(), map, names };
  return costCache;
}

export async function saveResult(p: { store: string; date: string; fileName: string; lines: InLine[] }) {
  const st = SC_STORES.find((s) => s.name === p.store || s.code === p.store);
  if (!st) throw new Error("매장을 골라 주세요");
  const [gifts, info] = await Promise.all([readGifts(), readStyleInfoForCount()]);
  const costs = info.map;
  const giftSet = new Set(gifts);
  const all = emptyAgg(), noGift = emptyAgg();
  let costFromInfo = 0, costFromFile = 0, costNone = 0;
  const diffLines: any[] = [];
  for (const l of p.lines) {
    const [style0, color, size, name, book, count, tag, fileCost] = l;
    const style = t(style0).toUpperCase();
    if (!style) continue;
    const infoCost = costs.get(style) || 0;
    const cost = infoCost || Number(fileCost) || 0;
    if (infoCost) costFromInfo++; else if (Number(fileCost) > 0) costFromFile++; else costNone++;
    const diff = (Number(book) || 0) - (Number(count) || 0);
    const isGift = giftSet.has(style);
    for (const a of isGift ? [all] : [all, noGift]) {
      a.book += book; a.count += count; a.net += diff; a.skus++;
      a.bookTag += book * tag; a.bookCost += book * cost; a.netTag += diff * tag; a.netCost += diff * cost;
      if (diff > 0) { a.short += diff; a.shortTag += diff * tag; a.shortCost += diff * cost; }
      if (diff < 0) { a.over += -diff; a.overTag += -diff * tag; a.overCost += -diff * cost; }
    }
    if (diff) diffLines.push([style, t(color), t(size), t(name) || info.names.get(style) || "", book, count, tag, cost, isGift ? 1 : 0]);
  }
  const summary = { all, noGift, cost: { info: costFromInfo, file: costFromFile, none: costNone }, lines: p.lines.length, diffLines: diffLines.length };
  const b64 = gzipSync(Buffer.from(JSON.stringify(diffLines))).toString("base64");
  const parts: string[] = [];
  for (let i = 0; i < b64.length; i += 45000) parts.push(b64.slice(i, i + 45000));
  const id = getDbSheetId();
  const header = ["채널코드", "매장", "구분", "조사일", "저장시각", "파일명", "요약", "조각수"];
  await ensureSheetExistsById(id, RES_TAB, header);
  // 매장당 한 줄(다시 올리면 바꿈) — 조각 칸까지 다시 씀
  const full = await getSheetValuesById(id, RES_TAB, "A:AZ");
  const keep = full.slice(1).filter((r) => t(r[0]) && t(r[0]) !== st.code);
  const out = [header, ...keep, [st.code, st.name, st.group, p.date, now(), p.fileName, JSON.stringify(summary), parts.length, ...parts]];
  await replaceSheetValuesById(id, RES_TAB, out, "A:AZ");
  return { store: st, date: p.date, summary };
}

export async function readResults() {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, RES_TAB, ["채널코드", "매장", "구분", "조사일", "저장시각", "파일명", "요약", "조각수"]);
  const rows = await getSheetValuesById(id, RES_TAB, "A:G");
  return rows.slice(1).filter((r) => t(r[0])).map((r) => {
    let summary: any = null;
    try { summary = JSON.parse(t(r[6])); } catch {}
    return { code: t(r[0]), store: t(r[1]), group: t(r[2]), date: t(r[3]), savedAt: t(r[4]), fileName: t(r[5]), summary };
  });
}

export async function readResultDetail(code: string) {
  const id = getDbSheetId();
  const rows = await getSheetValuesById(id, RES_TAB, "A:AZ");
  const r = rows.slice(1).find((x) => t(x[0]) === code);
  if (!r) return [];
  const n = Number(r[7]) || 0;
  const b64 = r.slice(8, 8 + n).map((c: any) => t(c)).join("");
  return JSON.parse(gunzipSync(Buffer.from(b64, "base64")).toString("utf8"));
}

export async function deleteResult(code: string) {
  const id = getDbSheetId();
  const full = await getSheetValuesById(id, RES_TAB, "A:AZ");
  await replaceSheetValuesById(id, RES_TAB, [full[0], ...full.slice(1).filter((r) => t(r[0]) && t(r[0]) !== code)], "A:AZ");
}
