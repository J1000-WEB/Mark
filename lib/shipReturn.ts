// MARK 2026-12-22 소천님: ERP 출고·반품 실적(PC fetch-ship-return.js, 9·12·18시 최근 30일) — 출고·RT 제안·온라인결품 반품지시가 실제로 됐는지 확인.
//  MARK_DB "출고반품_이력": 하루·구분(출고/반품)마다 한 줄 [구분, 날짜(YYYY-MM-DD), 줄수, 수량, 저장시각, 조각수, 조각…] — 조각 = base64(gzip(JSON 줄 배열)), 칸당 45,000자
//     줄 = [일자, 작업번호, 구분코드, 매장코드, 매장명, 스타일, 칼라, 사이즈, 수량, 전표, 비고, 등록시각] (하루 출고 4~6천 줄이라 시트에 그대로 펴면 너무 큼)
//  MARK_DB "반품지시_이력": ERP 반품지시(FSSPRO0020) 매장×SKU 그대로 [지시일, 지시번호, 매장코드, 매장명, 스타일, 칼라, 사이즈, 지시수량, 의뢰수량, 확정수량, 반품유형, 비고, 받은시각]
import zlib from "zlib";
import { ensureSheetExistsById, getDbSheetId, getSheetValuesById, safeReplaceSheetValuesById } from "@/lib/googleSheets";

const SHEET = "출고반품_이력";
const HEAD = ["구분", "날짜", "줄수", "수량", "저장시각", "조각수"];
const ORD_SHEET = "반품지시_이력";
const ORD_HEAD = ["지시일", "지시번호", "매장코드", "매장명", "스타일", "칼라", "사이즈", "지시수량", "의뢰수량", "확정수량", "반품유형", "비고", "받은시각"];
const CH = 45000;
const t = (v: any) => (v == null ? "" : String(v).trim());
const n = (v: any) => { const x = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
const stamp = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 16);
export const ymdDash = (v: any) => { const s = t(v).replace(/[^0-9]/g, ""); return s.length >= 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : ""; };
const normSize = (s: any) => t(s).toUpperCase().replace(/^0+(?=[A-Z0-9])/, "");

export type MoveRow = { date: string; wrkNo: string; gb: string; shopCd: string; shopNm: string; style: string; color: string; size: string; qty: number; slip: string; note: string; regi: string };
const toMove = (r: any[]): MoveRow => ({ date: ymdDash(r[0]), wrkNo: t(r[1]), gb: t(r[2]), shopCd: t(r[3]), shopNm: t(r[4]), style: t(r[5]).toUpperCase(), color: t(r[6]).toUpperCase(), size: normSize(r[7]), qty: n(r[8]), slip: t(r[9]), note: t(r[10]), regi: t(r[11]) });

async function readAllRows(): Promise<any[][]> {
  const id = getDbSheetId();
  let last: any = null;
  for (let i = 0; i < 3; i++) {
    try {
      await ensureSheetExistsById(id, SHEET, HEAD);
      return ((await getSheetValuesById(id, SHEET, "A2:ZZ2000")) || []) as any[][];
    } catch (e) { last = e; await new Promise((r) => setTimeout(r, 8000 * (i + 1))); }
  }
  throw new Error(`출고반품_이력 못 읽음: ${String(last?.message || last).slice(0, 100)}`);
}

/** PC가 보낸 기간 [from,to]의 출고·반품을 날짜별로 통째로 바꿈 + 반품지시 [ordFrom,to] 교체. 90일 지난 날은 지움. */
export async function saveShipReturn(body: { from: string; to: string; ordFrom?: string; ordTo?: string; outRows: any[][]; rtnRows: any[][]; ordRows: any[][] }) {
  const from = ymdDash(body.from), to = ymdDash(body.to);
  if (!from || !to) throw new Error("기간(from/to)이 없어요.");
  const id = getDbSheetId();
  const cur = await readAllRows();
  const cutoff = new Date(Date.now() + 9 * 3600 * 1000 - 90 * 86400000).toISOString().slice(0, 10);
  const keep = cur.filter((r) => { const d = t(r?.[1]); return d && d >= cutoff && (d < from || d > to); });
  const fresh: any[][] = [];
  const s = stamp();
  const saved: Record<string, number> = {};
  for (const [kind, rows] of [["출고", body.outRows || []], ["반품", body.rtnRows || []]] as [string, any[][]][]) {
    const byDate = new Map<string, any[][]>();
    for (const r of rows) { const d = ymdDash(r?.[0]); if (d && d >= from && d <= to) (byDate.get(d) || byDate.set(d, []).get(d)!).push(r); }
    for (const [d, rs] of byDate) {
      const b64 = zlib.gzipSync(Buffer.from(JSON.stringify(rs))).toString("base64");
      const parts: string[] = [];
      for (let i = 0; i < b64.length; i += CH) parts.push(b64.slice(i, i + CH));
      fresh.push([kind, d, rs.length, rs.reduce((a, r) => a + n(r[8]), 0), s, parts.length, ...parts]);
    }
    saved[kind] = rows.length;
  }
  const all = [...keep, ...fresh].sort((a, b) => t(a[1]).localeCompare(t(b[1])) || t(a[0]).localeCompare(t(b[0])));
  await safeReplaceSheetValuesById(id, SHEET, [HEAD, ...all]);

  // 반품지시(보낸 때만 — 7일씩 나눠 보낼 때 첫 번에만 옴)
  if (!Array.isArray(body.ordRows)) return { saved, days: fresh.length, total: all.length };
  const oFrom = ymdDash(body.ordFrom || body.from);
  const oTo = ymdDash(body.ordTo || body.to);
  await ensureSheetExistsById(id, ORD_SHEET, ORD_HEAD);
  const oc = ((await getSheetValuesById(id, ORD_SHEET, "A2:M50000").catch(() => [])) || []) as any[][];
  const oKeep = oc.filter((r) => { const d = ymdDash(r?.[0]); return d && (d < oFrom || d > oTo); });
  const oFresh = (body.ordRows || []).map((r) => [ymdDash(r[0]), t(r[1]), t(r[2]), t(r[3]), t(r[4]).toUpperCase(), t(r[5]).toUpperCase(), normSize(r[6]), n(r[7]), n(r[8]), n(r[9]), t(r[10]), t(r[11]), s]).filter((r) => r[0] && r[4]);
  await safeReplaceSheetValuesById(id, ORD_SHEET, [ORD_HEAD, ...[...oKeep, ...oFresh].sort((a, b) => t(a[0]).localeCompare(t(b[0])))]);
  saved["반품지시"] = oFresh.length;
  return { saved, days: fresh.length, total: all.length };
}

const cache = new Map<string, { at: number; rows: MoveRow[] }>();
/** 출고 또는 반품 [from,to](YYYY-MM-DD) — 5분 메모리 캐시 */
export async function readMoves(kind: "출고" | "반품", from: string, to: string): Promise<{ rows: MoveRow[]; dates: string[]; savedAt: string }> {
  const all = await readAllRows();
  const rows: MoveRow[] = [];
  const dates: string[] = [];
  let savedAt = "";
  for (const r of all) {
    if (t(r[0]) !== kind) continue;
    const d = t(r[1]);
    if (!d || d < from || d > to) continue;
    dates.push(d);
    if (t(r[4]) > savedAt) savedAt = t(r[4]);
    const key = `${kind}|${d}|${t(r[4])}`;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 5 * 60 * 1000) { rows.push(...hit.rows); continue; }
    const k = n(r[5]);
    try {
      const arr = JSON.parse(zlib.gunzipSync(Buffer.from(r.slice(6, 6 + k).join(""), "base64")).toString()) as any[][];
      const mv = arr.map(toMove);
      cache.set(key, { at: Date.now(), rows: mv });
      for (const m of mv) rows.push(m);
    } catch {}
  }
  return { rows, dates: dates.sort(), savedAt };
}

export type RtnOrder = { date: string; ordNo: string; shopCd: string; shopNm: string; style: string; color: string; size: string; ordQty: number; rqstQty: number; confQty: number; rtnTp: string; note: string };
export async function readReturnOrders(from: string, to: string): Promise<RtnOrder[]> {
  const id = getDbSheetId();
  const oc = ((await getSheetValuesById(id, ORD_SHEET, "A2:M50000").catch(() => [])) || []) as any[][];
  return oc.map((r) => ({ date: t(r[0]), ordNo: t(r[1]), shopCd: t(r[2]), shopNm: t(r[3]), style: t(r[4]), color: t(r[5]), size: t(r[6]), ordQty: n(r[7]), rqstQty: n(r[8]), confQty: n(r[9]), rtnTp: t(r[10]), note: t(r[11]) })).filter((r) => r.date && r.date >= from && r.date <= to);
}
