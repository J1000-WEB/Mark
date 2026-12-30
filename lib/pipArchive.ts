// MARK 2026-11-17: PIP 과거 보관 시트(MARK_PIP_ARCHIVE, PC erp-agent/pip-archive.js가 채움) 읽기.
// 판매_일별: 하루 1줄 [날짜, 요일, 판매줄수, 오프라인수량, 오프라인금액, 전체금액, 저장시각, 조각수, 조각1..]
// 조각 = base64(gzip(JSON {v,d,sh:[[채널코드,채널명,팀명]],sk:["스타일|칼라|사이즈"],s:[[채널i,품목i,수량,금액]]}))
import { gunzipSync } from "zlib";
import { getSheetValuesById } from "@/lib/googleSheets";
import { pcDbDays } from "@/lib/pcDb";

export const PIP_ARCHIVE_SHEET_ID = process.env.GOOGLE_SHEET_ID_PIP_ARCHIVE || "1P3gzejuFCnGd8nXR946_ttXY9VcqropnS5wokCmWLwA";
const SALES_TAB = "판매_일별";

export type ArchivedSaleRow = {
  date: string;
  channelCode: string;
  storeName: string;
  team: string; // 오프라인팀 / 온라인팀 / 글로벌팀 등(ERP 팀명)
  styleCode: string;
  colorCode: string;
  size: string;
  qty: number;
  amount: number;
};

let dateIndexCache: { at: number; map: Map<string, number> } | null = null;

async function readDateIndex(): Promise<Map<string, number>> {
  if (dateIndexCache && Date.now() - dateIndexCache.at < 10 * 60 * 1000) return dateIndexCache.map;
  // MARK 2026-11-23: 읽기 실패(429 등)를 빈 목록으로 10분 캐시해서 "보관 날짜 없음"이 됐었음 → 3번 재시도, 실패는 캐시 안 함
  let col: any[][] = [];
  for (let i = 0; ; i++) {
    try {
      col = await getSheetValuesById(PIP_ARCHIVE_SHEET_ID, SALES_TAB, "A:A");
      break;
    } catch (e) {
      if (i >= 2) {
        if (dateIndexCache) return dateIndexCache.map; // 예전 목록이라도
        throw e;
      }
      await new Promise((r) => setTimeout(r, 10000 * (i + 1)));
    }
  }
  const map = new Map<string, number>();
  col.forEach((r, i) => {
    const d = String(r?.[0] ?? "").slice(0, 10);
    if (i > 0 && /^\d{4}-\d{2}-\d{2}$/.test(d)) map.set(d, i + 1);
  });
  if (map.size) dateIndexCache = { at: Date.now(), map };
  return map;
}

/** 보관 시트에 있는 날짜 목록 */
export async function archivedSalesDates(): Promise<string[]> {
  return [...(await readDateIndex()).keys()].sort();
}

function decodeRow(row: any[]): ArchivedSaleRow[] {
  const n = Number(row?.[7]) || 0;
  if (!n) return [];
  const b64 = row.slice(8, 8 + n).map((c: any) => String(c ?? "")).join("");
  return decodeSalesGz(Buffer.from(b64, "base64"));
}
function decodeSalesGz(gz: Buffer): ArchivedSaleRow[] {
  const rec = JSON.parse(gunzipSync(gz).toString("utf8"));
  const out: ArchivedSaleRow[] = [];
  for (const [si, ki, q, a] of rec.s as number[][]) {
    const sh = rec.sh[si] || [];
    const [style, color, size] = String(rec.sk[ki] || "").split("|");
    out.push({ date: rec.d, channelCode: String(sh[0] ?? ""), storeName: String(sh[1] ?? ""), team: String(sh[2] ?? ""), styleCode: style || "", colorCode: color || "", size: size || "", qty: Number(q) || 0, amount: Number(a) || 0 });
  }
  return out;
}

/** 지정한 날짜들의 판매 줄(채널×품목). 보관 안 된 날짜는 빠짐. */
// maxGap: 줄 번호가 이만큼 떨어져 있어도 한 번에 읽음(읽기 횟수 줄이기 — 구글 1분당 읽기 한도). 누계처럼 많이 읽을 땐 크게.
export async function readArchivedSales(dates: string[], opts: { maxGap?: number } = {}): Promise<{ rows: ArchivedSaleRow[]; foundDates: string[] }> {
  // 2026-12-26: PC 데이터 서버 먼저(pip-archive.js가 시트와 같이 씀), PC에 없는 날짜만 시트에서
  const pcRows: ArchivedSaleRow[] = [];
  const pcFound = new Set<string>();
  const pc = await pcDbDays("sales-day", dates).catch(() => null);
  if (pc) {
    for (const [d, gz] of pc) {
      try {
        const rs = decodeSalesGz(gz);
        for (const r of rs) pcRows.push(r);
        pcFound.add(d);
      } catch (e) {
        console.error("pc sales decode failed", d, e);
      }
    }
  }
  const rest = dates.filter((d) => !pcFound.has(d));
  if (!rest.length) return { rows: pcRows, foundDates: [...pcFound].sort() };
  const sheet = await readArchivedSalesFromSheet(rest, opts);
  for (const r of sheet.rows) pcRows.push(r);
  return { rows: pcRows, foundDates: [...new Set([...pcFound, ...sheet.foundDates])].sort() };
}
export async function readArchivedSalesFromSheet(dates: string[], opts: { maxGap?: number } = {}): Promise<{ rows: ArchivedSaleRow[]; foundDates: string[] }> {
  const idx = await readDateIndex();
  const rowsNo = dates.map((d) => idx.get(d)).filter((x): x is number => !!x).sort((a, b) => a - b);
  if (!rowsNo.length) return { rows: [], foundDates: [] };
  // 이어진 줄끼리 묶어서 읽음
  const groups: [number, number][] = [];
  for (const r of rowsNo) {
    const last = groups[groups.length - 1];
    if (last && r <= last[1] + (opts.maxGap ?? 3)) last[1] = r;
    else groups.push([r, r]);
  }
  const want = new Set(dates);
  const rows: ArchivedSaleRow[] = [];
  const found = new Set<string>();
  for (const [a, b] of groups) {
    let vals: any[][] = [];
    for (let attempt = 0; ; attempt++) {
      try {
        vals = await getSheetValuesById(PIP_ARCHIVE_SHEET_ID, SALES_TAB, `A${a}:BH${b}`);
        break;
      } catch (e: any) {
        // 1분당 읽기 한도(429) — 잠깐 기다렸다 다시(밤 보관 작업과 같은 계정을 써서 겹칠 수 있음)
        if (attempt >= 3 || !/quota|429|rate/i.test(String(e?.message || e))) throw e;
        await new Promise((res) => setTimeout(res, 15000 * (attempt + 1)));
      }
    }
    for (const v of vals) {
      const d = String(v?.[0] ?? "").slice(0, 10);
      if (!want.has(d)) continue;
      try {
        rows.push(...decodeRow(v));
        found.add(d);
      } catch (e) {
        console.error("pip archive decode failed", d, e);
      }
    }
  }
  return { rows, foundDates: [...found].sort() };
}

// ── 재고(2026-11-21) ──
// 9/1 이후 = MARK_STOCK_ARCHIVE_STOCK(2026) "재고_일별"(매일), 그 전 = 이 보관 시트 "재고_주별"(일요일) — 그 날짜 직전 일요일 값으로 대신(소천님 결정).
// 한 줄 JSON = {v,d,sh:[[채널코드,채널명,팀명]](맨 끝 "9001 물류창고"),sk:["스타일|칼라|사이즈"],s:[[채널i,품목i,재고]]}
export const STOCK_ARCHIVE_SHEET_ID = process.env.GOOGLE_SHEET_ID_STOCK_ARCHIVE || "1aURwa577GjSwDG1J-70BsmyeQS95KEtIU633Ha2rDOg";
// 2026-12-04 소천님: 매일 재고 파일은 연도별 새 파일(한 파일이 1년에 ~175MB라 무거워짐). 그 해 파일이 아직 없으면 2026 파일에 이어서 씀(PC pip-archive.js와 같은 규칙).
//  새 해 파일 ID는 여기(또는 Vercel GOOGLE_SHEET_ID_STOCK_ARCHIVE_<연도>)에 넣으면 됨.
const STOCK_ARCHIVE_SHEET_IDS: Record<string, string> = {
  "2026": STOCK_ARCHIVE_SHEET_ID,
  "2027": process.env.GOOGLE_SHEET_ID_STOCK_ARCHIVE_2027 || "1cJWZM92xw4cejO8pw7vC3MwqqpwhDX2NE32NrH7LAn4", // MARK_STOCK_ARCHIVE_STOCK(2027)
};
export function stockArchiveSheetFor(d: string) {
  return STOCK_ARCHIVE_SHEET_IDS[d.slice(0, 4)] || STOCK_ARCHIVE_SHEET_ID;
}
const DAILY_STOCK_FROM = "2026-09-01";
export type ArchivedStockRow = { date: string; channelCode: string; storeName: string; team: string; styleCode: string; colorCode: string; size: string; stock: number };

const stockIdxCache = new Map<string, { at: number; map: Map<string, number> }>();
async function readTabDateIndex(sheetId: string, tab: string) {
  const key = `${sheetId}|${tab}`;
  const c = stockIdxCache.get(key);
  if (c && Date.now() - c.at < 10 * 60 * 1000) return c.map;
  const col = await getSheetValuesById(sheetId, tab, "A:A").catch(() => [] as any[][]);
  const map = new Map<string, number>();
  col.forEach((r, i) => {
    const d = String(r?.[0] ?? "").slice(0, 10);
    if (i > 0 && /^\d{4}-\d{2}-\d{2}$/.test(d)) map.set(d, i + 1);
  });
  stockIdxCache.set(key, { at: Date.now(), map });
  return map;
}

/** 재고 보관 시트(재고_일별)에 그 날짜가 저장됐는지 — 아침 점검 알림용 */
/** 재고 보관 날짜 목록(주별 = 일요일, 일별 = 9/1 이후) */
export async function archivedStockDates() {
  const wk = [...(await readTabDateIndex(PIP_ARCHIVE_SHEET_ID, "재고_주별")).keys()].sort();
  const dy = [...(await readTabDateIndex(stockArchiveSheetFor("2026-12-01"), "재고_일별")).keys()].sort();
  return { weekly: wk, daily: dy };
}
export async function archivedStockHasDate(d: string) {
  const sid = stockArchiveSheetFor(d);
  stockIdxCache.delete(`${sid}|재고_일별`);
  return (await readTabDateIndex(sid, "재고_일별")).has(d);
}

function prevSunday(ymd: string) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

function decodeStockGz(gz: Buffer, src: string): ArchivedStockRow[] {
  const rec = JSON.parse(gunzipSync(gz).toString("utf8"));
  const out: ArchivedStockRow[] = [];
  for (const [si, ki, q] of rec.s as number[][]) {
    const sh = rec.sh[si] || [];
    const [style, color, size] = String(rec.sk[ki] || "").split("|");
    out.push({ date: src, channelCode: String(sh[0] ?? ""), storeName: String(sh[1] ?? ""), team: String(sh[2] ?? ""), styleCode: style || "", colorCode: color || "", size: size || "", stock: Number(q) || 0 });
  }
  return out;
}

/** 날짜별 재고. 9/1 이후는 그날, 그 전은 직전 일요일(없으면 빈 값). 결과 키는 요청한 날짜, usedDate에 실제로 쓴 날짜. */
export async function readArchivedStock(dates: string[]): Promise<Map<string, { usedDate: string; rows: ArchivedStockRow[] }>> {
  const want = new Map<string, { sheet: string; tab: string; src: string }>(); // 요청 날짜 → 원본 위치
  for (const d of dates) {
    if (d >= DAILY_STOCK_FROM) want.set(d, { sheet: stockArchiveSheetFor(d), tab: "재고_일별", src: d });
    else want.set(d, { sheet: PIP_ARCHIVE_SHEET_ID, tab: "재고_주별", src: prevSunday(d) });
  }
  const bySrc = new Map<string, ArchivedStockRow[]>();
  const groups = new Map<string, Set<string>>(); // sheet|tab → src dates
  for (const w of want.values()) (groups.get(`${w.sheet}|${w.tab}`) || groups.set(`${w.sheet}|${w.tab}`, new Set()).get(`${w.sheet}|${w.tab}`)!).add(w.src);
  // 2026-12-26: PC 데이터 서버 먼저(재고_일별 = stock-day, 재고_주별 = stock-week), PC에 없는 날짜만 시트에서
  for (const [gk, srcs] of groups) {
    const kind = gk.endsWith("|재고_일별") ? "stock-day" : "stock-week";
    const pc = await pcDbDays(kind, [...srcs]).catch(() => null);
    if (!pc) continue;
    for (const [d, gz] of pc) {
      try {
        bySrc.set(d, decodeStockGz(gz, d));
        srcs.delete(d);
      } catch (e) {
        console.error("pc stock decode failed", d, e);
      }
    }
  }
  for (const [gk, srcs] of groups) {
    if (!srcs.size) continue;
    const [sheet, tab] = gk.split("|");
    const idx = await readTabDateIndex(sheet, tab);
    const rowNos = [...srcs].map((d) => idx.get(d)).filter((x): x is number => !!x).sort((a, b) => a - b);
    // 붙어 있는 줄은 최대 8줄씩 한 번에 읽음(1분당 읽기 한도 — 하루 재고 ≈ 480KB라 너무 크게 묶지는 않음)
    const ranges: [number, number][] = [];
    for (const r of rowNos) {
      const last = ranges[ranges.length - 1];
      if (last && r <= last[1] + 2 && r - last[0] < 8) last[1] = r;
      else ranges.push([r, r]);
    }
    for (const [a, b] of ranges) {
      let vals: any[][] = [];
      for (let attempt = 0; ; attempt++) {
        try {
          vals = await getSheetValuesById(sheet, tab, `A${a}:BH${b}`);
          break;
        } catch (e: any) {
          if (attempt >= 3 || !/quota|429|rate/i.test(String(e?.message || e))) throw e;
          await new Promise((res) => setTimeout(res, 15000 * (attempt + 1)));
        }
      }
      for (const row of vals) {
        const src = String(row?.[0] ?? "").slice(0, 10);
        if (!srcs.has(src)) continue;
        const n = Number(row[7]) || 0;
        if (!n) continue;
        bySrc.set(src, decodeStockGz(Buffer.from(row.slice(8, 8 + n).map((c: any) => String(c ?? "")).join(""), "base64"), src));
      }
    }
  }
  const res = new Map<string, { usedDate: string; rows: ArchivedStockRow[] }>();
  for (const [d, w] of want) {
    const rows = bySrc.get(w.src);
    if (rows) res.set(d, { usedDate: w.src, rows });
  }
  return res;
}
