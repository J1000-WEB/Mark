// MARK 2026-12-30 소천님: 재고조사 원인 분석용 — 매장 오픈부터의 창고 출고·반품·RT 이력 보관.
//  출고반품_이력(MARK_DB, 90일)·RT_지시이력(2026-07-07~)은 그대로 두고, 과거 전체는 MARK_PIP_ARCHIVE 시트 "이동_일별" 탭에 하루·구분마다 한 줄:
//  [구분(출고/반품/RT), 날짜, 줄수, 수량, 저장시각, 조각수, 조각…] — 조각 = base64(gzip(JSON)), 칸당 45,000자.
//  JSON(출고·반품) = { d, sh:[[매장코드,매장명]], sk:["스타일|칼라|사이즈"], g:[구분명], s:[[매장i, 품목i, 수량, 구분i]] } (같은 날·매장·SKU·구분은 합침, PC가 만들어 보냄)
//  JSON(RT) = { d, rows:[[지시일, 차수, 보낼코드, 보낼명, 받을코드, 받을명, 스타일, 칼라, 사이즈, 지시량, 이행량, 이행상태, 이행일자, 확정일자, 미이행사유, 지시자, 비고]] }
import zlib from "zlib";
import { ensureSheetExistsById, getSheetValuesById, ensureGridColsById, getSheetsClient } from "@/lib/googleSheets";
import { PIP_ARCHIVE_SHEET_ID } from "@/lib/pipArchive";

const TAB = "이동_일별";
const HEAD = ["구분", "날짜", "줄수", "수량", "저장시각", "조각수"];
const CH = 45000;
const t = (v: any) => (v == null ? "" : String(v).trim());
const stamp = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 16);
const colName = (n: number) => { let s = ""; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

export type MoveArchiveDay = { kind: "출고" | "반품" | "RT" | "이동"; date: string; lines: number; qty: number; b64: string };

async function readIndex() {
  await ensureSheetExistsById(PIP_ARCHIVE_SHEET_ID, TAB, HEAD);
  const col = ((await getSheetValuesById(PIP_ARCHIVE_SHEET_ID, TAB, "A:B")) || []) as any[][];
  const map = new Map<string, number>(); // 구분|날짜 → 행번호
  col.forEach((r, i) => { if (i > 0 && t(r?.[0]) && t(r?.[1])) map.set(`${t(r[0])}|${t(r[1])}`, i + 1); });
  return { map, rows: col.length };
}

/** PC가 만든 하루치 조각들을 저장(같은 구분·날짜는 덮어씀) */
export async function saveMoveArchive(days: MoveArchiveDay[]) {
  for (const d of days as any[]) if (d && d.kind === "MOVE") d.kind = "이동"; // PC run-now 인자는 영문만 돼서
  const ok = days.filter((d) => ["출고", "반품", "RT", "이동"].includes(d.kind) && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && d.b64);
  if (!ok.length) return { saved: 0 };
  const { map } = await readIndex();
  const s = stamp();
  const toRow = (d: MoveArchiveDay) => {
    const parts: string[] = [];
    for (let i = 0; i < d.b64.length; i += CH) parts.push(d.b64.slice(i, i + CH));
    return [d.kind, d.date, d.lines, d.qty, s, parts.length, ...parts];
  };
  const updates: { range: string; values: any[][] }[] = [];
  const appends: any[][] = [];
  let maxCols = 0;
  for (const d of ok) {
    const row = toRow(d);
    maxCols = Math.max(maxCols, row.length);
    const r = map.get(`${d.kind}|${d.date}`);
    if (r) updates.push({ range: `${TAB}!A${r}:${colName(Math.max(row.length, 30) - 1)}${r}`, values: [[...row, ...Array(Math.max(0, 30 - row.length)).fill("")]] });
    else appends.push(row);
  }
  if (maxCols > 26) await ensureGridColsById(PIP_ARCHIVE_SHEET_ID, TAB, Math.max(30, maxCols)).catch(() => {});
  // RAW로 씀(조각이 "+"로 시작하면 수식으로, 날짜는 날짜값으로 바뀌는 것 방지)
  const sheets = await getSheetsClient();
  if (updates.length) await sheets.spreadsheets.values.batchUpdate({ spreadsheetId: PIP_ARCHIVE_SHEET_ID, requestBody: { valueInputOption: "RAW", data: updates } });
  if (appends.length) await sheets.spreadsheets.values.append({ spreadsheetId: PIP_ARCHIVE_SHEET_ID, range: `${TAB}!A1`, valueInputOption: "RAW", insertDataOption: "INSERT_ROWS", requestBody: { values: appends } });
  return { saved: ok.length, updated: updates.length, appended: appends.length };
}

/** 저장된 날짜 목록(구분별) */
export async function moveArchiveCoverage() {
  const { map } = await readIndex();
  const out: Record<string, string[]> = {};
  for (const k of map.keys()) { const [kind, d] = k.split("|"); (out[kind] || (out[kind] = [])).push(d); }
  for (const k of Object.keys(out)) out[k].sort();
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, { from: v[0], to: v[v.length - 1], days: v.length }]));
}

export type MoveLine = { date: string; kind: string; shopCd: string; shopNm: string; style: string; color: string; size: string; qty: number; gb: string };
/** 출고·반품 줄 펼치기 [from,to] (구분 하나) — 매장 코드로 거를 수 있음 */
export async function readMoveArchive(kind: "출고" | "반품" | "이동", from: string, to: string, shop?: string): Promise<MoveLine[]> {
  const { map } = await readIndex();
  const want = [...map.entries()].filter(([k]) => { const [kd, d] = k.split("|"); return kd === kind && d >= from && d <= to; }).map(([, r]) => r).sort((a, b) => a - b);
  const out: MoveLine[] = [];
  for (let i = 0; i < want.length; i += 40) {
    const a = want[i], b = want[Math.min(i + 39, want.length - 1)];
    const vals = ((await getSheetValuesById(PIP_ARCHIVE_SHEET_ID, TAB, `A${a}:AZ${b}`)) || []) as any[][];
    for (const r of vals) {
      if (t(r?.[0]) !== kind) continue;
      const n = Number(r[5]) || 0;
      try {
        const rec = JSON.parse(zlib.gunzipSync(Buffer.from(r.slice(6, 6 + n).join(""), "base64")).toString());
        for (const [si, ki, q, gi] of rec.s as number[][]) {
          const [code, name] = rec.sh[si] || [];
          if (shop && String(code) !== shop) continue;
          const [style, color, size] = String(rec.sk[ki] || "").split("|");
          out.push({ date: rec.d, kind, shopCd: String(code ?? ""), shopNm: String(name ?? ""), style, color, size, qty: Number(q) || 0, gb: String(rec.g?.[gi] ?? "") });
        }
      } catch {}
    }
  }
  return out;
}
