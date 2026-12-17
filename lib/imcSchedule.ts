/**
 * 2026-12-17 소천님: 캘린더 IMC 줄 = 팀 "IMC_OBT" 시트 IMC 탭(1Z6Oo4G1u9…, gid 625465896)에 입력하는 프로모션.
 * 시트 모양: 프로모션 하나 = 10줄 묶음. 머리 줄(D열 "스타일") C열 = 메인 타이틀, 다음 줄 B = 시작일·C = 설명(○ 타이틀/일자/아이템…), 그다음+2 줄 B = 종료일.
 * 이미지 = M열(VM · POP A3 ①순위)에 붙인 그림 — 그림은 셀 값이 아니라 시트 위에 떠 있는 개체라 API로 못 읽음 →
 *   xlsx로 내보내 그림 위치(drawing1.xml)에서 M열·그 묶음 10줄 안의 그림을 골라 MARK_DB `IMC_이미지`에 base64 조각으로 저장
 *   (서비스 계정은 드라이브 저장 용량이 없어 파일 업로드가 안 됨 — "Service Accounts do not have storage quota").
 *   내보내기는 약 57MB라 12시간에 한 번(또는 새로고침)만.
 */
import { createHash } from "node:crypto";
import { PNG } from "pngjs";
import jpeg from "jpeg-js";
import { google } from "googleapis";
import {
  getSheetsClient, getPrivateKey, getDbSheetId, getSheetValuesById, ensureSheetExistsById, replaceSheetValuesById,
} from "@/lib/googleSheets";

export const IMC_SHEET = "1Z6Oo4G1u9new27PaByw6270BzIAYS5vM_7KlCurhOP4";
const IMC_GID = 625465896;
const IMG_TAB = "IMC_이미지";
const IMG_HEADER = ["머리줄", "타이틀", "해시", "형식", "저장시각", "조각수", "조각…"];
const M_COL = 12; // 0부터: M
// 시트 열 너비(px, 엑셀 너비×7+5) A~K, L부터는 146 — 그림 오프셋이 그 열 너비보다 크면 다음 열에 놓인 것(예: L+160px = M)
const COL_W_PX = [43, 78, 209, 73, 144, 61, 61, 61, 283, 60, 31];

export type ImcEvent = { id: string; row: number; title: string; startDate: string; endDate: string; desc: string; image?: string; dateFixed?: boolean };

const serialToDate = (n: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 864e5).toISOString().slice(0, 10);
const kstNow = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ");

async function tabTitle() {
  const sheets = await getSheetsClient();
  const meta = await sheets.spreadsheets.get({ spreadsheetId: IMC_SHEET, fields: "sheets.properties" });
  return (meta.data.sheets || []).find((s) => s.properties?.sheetId === IMC_GID)?.properties?.title || "IMC";
}

/** 시트 → 프로모션 묶음(시작·종료일 있는 것만) */
async function readBlocks(): Promise<ImcEvent[]> {
  const sheets = await getSheetsClient();
  const tab = await tabTitle();
  const res = await sheets.spreadsheets.values.get({ spreadsheetId: IMC_SHEET, range: `'${tab}'!A1:H1200`, valueRenderOption: "UNFORMATTED_VALUE" });
  const rows = (res.data.values || []) as any[][];
  const out: ImcEvent[] = [];
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i]?.[3] ?? "").trim() !== "스타일") continue;
    const head = i + 1; // 시트 줄 번호(1부터)
    const s = rows[i + 1]?.[1], e = rows[i + 3]?.[1];
    if (typeof s !== "number" || s < 40000) continue;
    const startDate = serialToDate(s);
    let endDate = typeof e === "number" && e > 40000 ? serialToDate(e) : startDate;
    let dateFixed = false;
    // 종료일 해가 잘못 적힌 줄(예: 시작 2026-12-28 · 종료 2024-02-28) — 시작 뒤로 오도록 해를 올림
    while (endDate < startDate) { endDate = `${Number(endDate.slice(0, 4)) + 1}${endDate.slice(4)}`; dateFixed = true; if (Number(endDate.slice(0, 4)) > Number(startDate.slice(0, 4)) + 1) break; }
    const desc = String(rows[i + 1]?.[2] ?? "").trim();
    let title = String(rows[i]?.[2] ?? "").trim();
    if (!title || /^○/.test(title)) title = (desc.match(/타이틀명?\s*:\s*([^\n]+)/)?.[1] || title.replace(/^○\s*/, "")).trim();
    out.push({ id: `imc-${head}`, row: head, title: title || "프로모션", startDate, endDate, desc, dateFixed });
  }
  return out;
}

/** 저장된 그림 표: 머리줄 → 해시, 마지막 갱신 시각 (조각은 안 읽음) */
async function readImageMap() {
  await ensureSheetExistsById(getDbSheetId(), IMG_TAB, IMG_HEADER);
  const rows = await getSheetValuesById(getDbSheetId(), IMG_TAB, "A:F");
  const map = new Map<number, string>();
  let last = "";
  for (const r of rows.slice(1)) {
    const row = Number(r[0]);
    if (row && r[2]) map.set(row, String(r[2]));
    if (String(r[4] || "") > last) last = String(r[4] || "");
  }
  return { map, last };
}

/** 그림 한 장(해시로) */
const imgCache = new Map<string, { buf: Buffer; type: string }>();
export async function readImcImage(hash: string): Promise<{ buf: Buffer; type: string } | null> {
  const hit = imgCache.get(hash);
  if (hit) return hit;
  const col = await getSheetValuesById(getDbSheetId(), IMG_TAB, "C:C");
  const idx = col.findIndex((x) => String(x[0] || "") === hash);
  if (idx < 0) return null;
  const r = (await getSheetValuesById(getDbSheetId(), IMG_TAB, `A${idx + 1}:AZ${idx + 1}`))[0] || [];
  const n = Number(r[5]) || 0;
  const b64 = r.slice(6, 6 + n).join("");
  if (!b64) return null;
  const out = { buf: Buffer.from(b64, "base64"), type: String(r[3] || "image/png") };
  if (imgCache.size > 60) imgCache.clear();
  imgCache.set(hash, out);
  return out;
}

/** xlsx 내보내기 → M열 그림을 묶음별로 골라 드라이브에 저장 */
async function refreshImages(blocks: ImcEvent[]) {
  const skipped: string[] = [];
  const sizes: number[] = [];
  const auth = new google.auth.JWT({ email: process.env.GOOGLE_CLIENT_EMAIL, key: getPrivateKey(), scopes: ["https://www.googleapis.com/auth/drive.readonly"] });
  const t = await auth.authorize();
  const r = await fetch(`https://docs.google.com/spreadsheets/d/${IMC_SHEET}/export?format=xlsx&gid=${IMC_GID}`, { headers: { Authorization: `Bearer ${t.access_token}` } });
  if (!r.ok) throw new Error(`IMC 시트 내보내기 실패 ${r.status}`);
  const JSZip = (await import("jszip")).default;
  const zip = await JSZip.loadAsync(Buffer.from(await r.arrayBuffer()));
  // 내보낸 파일의 첫 시트 = IMC 탭(gid 지정). 그림 위치
  const relsPath = "xl/worksheets/_rels/sheet1.xml.rels";
  const sheetRels = (await zip.file(relsPath)?.async("string")) || "";
  const drawingPath = "xl/drawings/" + ((sheetRels.match(/Target="\.\.\/drawings\/([^"]+)"/) || [])[1] || "drawing1.xml");
  const d = (await zip.file(drawingPath)?.async("string")) || "";
  const dRels = (await zip.file(drawingPath.replace("drawings/", "drawings/_rels/") + ".rels")?.async("string")) || "";
  const relMap: Record<string, string> = {};
  for (const m of dRels.matchAll(/Id="([^"]+)"[^>]*Target="([^"]+)"/g)) relMap[m[1]] = m[2].replace(/^\.\.\//, "xl/");
  const anchors = [...d.matchAll(/<xdr:from><xdr:col>(\d+)<\/xdr:col><xdr:colOff>(-?\d+)<\/xdr:colOff><xdr:row>(\d+)<\/xdr:row><xdr:rowOff>-?\d+<\/xdr:rowOff><\/xdr:from><xdr:ext cx="(\d+)" cy="(\d+)"[\s\S]*?r:embed="([^"]+)"/g)].map((m) => {
    // 왼쪽 위 x(px)로 실제 열 계산 — L열이 좁아 오프셋이 크면 M으로 넘어간 것
    let col = +m[1];
    let off = Math.round(+m[2] / 9525);
    while (col < 40 && off >= (COL_W_PX[col] ?? 146)) { off -= COL_W_PX[col] ?? 146; col++; }
    return { col, row: +m[3] + 1, w: Math.round(+m[4] / 9525), h: Math.round(+m[5] / 9525), file: relMap[m[6]] };
  }).filter((a) => a.file);
  const rows: any[][] = [];
  const now = kstNow();
  for (const b of blocks) {
    const cands = anchors.filter((a) => a.col === M_COL && a.row >= b.row && a.row <= b.row + 9).sort((x, y) => y.w * y.h - x.w * x.h);
    const a = cands[0];
    if (!a) continue;
    const buf = await zip.file(a.file)?.async("nodebuffer");
    if (!buf) continue;
    const hash = createHash("sha1").update(buf).digest("hex").slice(0, 16);
    const ext = (a.file.split(".").pop() || "png").toLowerCase();
    const sm = shrink(buf, ext);
    if (sm.buf.length > 1_500_000) { skipped.push(`${b.row} ${Math.round(sm.buf.length / 1024)}KB`); continue; }
    const b64 = sm.buf.toString("base64");
    const parts: string[] = [];
    for (let k = 0; k < b64.length; k += 45000) parts.push(b64.slice(k, k + 45000));
    rows.push([b.row, b.title, hash, sm.type, now, parts.length, ...parts]);
    sizes.push(Math.round(sm.buf.length / 1024));
  }
  await ensureSheetExistsById(getDbSheetId(), IMG_TAB, IMG_HEADER);
  // 이번에 그림이 없던 묶음도 갱신 시각은 남게 첫 줄 메모
  if (!rows.length) rows.push([0, "(그림 없음)", "", "", now, 0]);
  await replaceSheetValuesById(getDbSheetId(), IMG_TAB, [IMG_HEADER, ...rows], "A:AZ");
  return { count: rows.length, anchors: anchors.length, sizesKB: sizes, skipped };
}


/** 큰 그림은 긴 변 700px JPEG로 줄임(툴팁용 — 시트 칸에 넣을 수 있게). 실패하면 원본 */
function shrink(buf: Buffer, ext: string): { buf: Buffer; type: string } {
  const type = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : "image/png";
  if (buf.length < 250_000) return { buf, type };
  try {
    let w = 0, h = 0, data: Uint8Array;
    if (type === "image/png") { const p = PNG.sync.read(buf); w = p.width; h = p.height; data = p.data; }
    else { const j = jpeg.decode(buf, { useTArray: true, maxMemoryUsageInMB: 1024 }); w = j.width; h = j.height; data = j.data; }
    const k = Math.min(1, 700 / Math.max(w, h));
    const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
    const out = Buffer.alloc(W * H * 4);
    const step = 1 / k;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        // 작은 박스 평균(계단 줄이기)
        let r = 0, g = 0, b = 0, n = 0;
        const sx0 = Math.floor(x * step), sy0 = Math.floor(y * step), sx1 = Math.min(w, Math.floor((x + 1) * step)), sy1 = Math.min(h, Math.floor((y + 1) * step));
        for (let sy = sy0; sy < Math.max(sy0 + 1, sy1); sy += 2) for (let sx = sx0; sx < Math.max(sx0 + 1, sx1); sx += 2) {
          const i = (sy * w + sx) * 4; const a = data[i + 3] / 255;
          r += data[i] * a + 255 * (1 - a); g += data[i + 1] * a + 255 * (1 - a); b += data[i + 2] * a + 255 * (1 - a); n++;
        }
        const o = (y * W + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
      }
    }
    return { buf: Buffer.from(jpeg.encode({ data: out, width: W, height: H }, 82).data), type: "image/jpeg" };
  } catch {
    return { buf, type };
  }
}

let cache: { at: number; data: any } | null = null;
export async function readImcSchedule(opts: { fresh?: boolean } = {}) {
  if (!opts.fresh && cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.data;
  const blocks = await readBlocks();
  let img = await readImageMap();
  let imageRefresh: any = null;
  const stale = !img.last || Date.parse(img.last.replace(" ", "T") + ":00+09:00") < Date.now() - 12 * 3600e3;
  if (opts.fresh || stale) {
    try {
      imageRefresh = await refreshImages(blocks);
      img = await readImageMap();
    } catch (e: any) {
      imageRefresh = { error: String(e?.message || e).slice(0, 200) };
    }
  }
  const events = blocks.map((b) => ({ ...b, image: img.map.get(b.row) ? `/api/imc-schedule?img=${img.map.get(b.row)}` : undefined }));
  const data = { ok: true, events, imagesUpdated: img.last, imageRefresh, source: `https://docs.google.com/spreadsheets/d/${IMC_SHEET}/edit#gid=${IMC_GID}` };
  cache = { at: Date.now(), data };
  return data;
}
