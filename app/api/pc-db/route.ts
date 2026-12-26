import { NextResponse } from "next/server";
import { readPcRegistration, pcDbHealth, pcDbStatus, pcDbGet } from "@/lib/pcDb";
import { readSalesSummarySnapshot, salesSummaryLastSource } from "@/lib/dataBuilder";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// MARK 2026-12-26: PC 데이터 서버 상태 점검. ?bench=1 = 매출탭 일별 매출을 PC·시트로 각각 읽어 시간 비교
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const reg = await readPcRegistration(true).catch(() => null);
  const out: any = { ok: true, registration: reg ? { ...reg, ageMin: Math.round((Date.now() - reg.at) / 60000) } : null, health: await pcDbHealth(), status: pcDbStatus };
  if (sp.get("bench")) {
    const t0 = Date.now();
    const pc = await pcDbGet<any>("sales_summary");
    const pcMs = Date.now() - t0;
    const t1 = Date.now();
    const { getDbSheetId, getSheetValuesById } = await import("@/lib/googleSheets");
    const sheet = await getSheetValuesById(getDbSheetId(), "매출_일별_스냅샷", "A2:H60000").catch(() => []);
    const sheetMs = Date.now() - t1;
    const same = pc ? JSON.stringify(pc.data.rows) === JSON.stringify(sheet) : false;
    const t2 = Date.now();
    const snap = await readSalesSummarySnapshot();
    out.bench = { pcMs, pcRows: pc?.data?.rows?.length || 0, sheetMs, sheetRows: sheet.length, sameAsSheet: same, readSnapshotMs: Date.now() - t2, readSource: salesSummaryLastSource, snapshotRows: snap.rows.length };
  }
  // ?benchArchive=YYYY-MM-DD&days=7 : 판매 보관을 PC·시트로 각각 읽어 시간·합계 비교
  if (sp.get("benchArchive")) {
    const end = sp.get("benchArchive")!;
    const n = Math.min(60, Number(sp.get("days")) || 7);
    const dates: string[] = [];
    for (let i = n - 1; i >= 0; i--) { const d = new Date(end + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - i); dates.push(d.toISOString().slice(0, 10)); }
    const { readArchivedSales, readArchivedSalesFromSheet } = await import("@/lib/pipArchive");
    const sum = (rows: any[]) => rows.reduce((a, r) => ({ q: a.q + r.qty, a: a.a + r.amount, n: a.n + 1 }), { q: 0, a: 0, n: 0 });
    const t0 = Date.now(); const pc = await readArchivedSales(dates); const pcMs = Date.now() - t0;
    const t1 = Date.now(); const sh = await readArchivedSalesFromSheet(dates); const shMs = Date.now() - t1;
    if (sp.get("stock")) {
      const { readArchivedStock } = await import("@/lib/pipArchive");
      const sd = [dates[dates.length - 1], "2026-10-15", "2025-12-10"];
      const t2 = Date.now(); const st = await readArchivedStock(sd); const stMs = Date.now() - t2;
      out.benchStock = { ms: stMs, status: pcDbStatus.lastGet, days: sd.map((d) => { const v = st.get(d); return { d, used: v?.usedDate, rows: v?.rows.length || 0, stock: (v?.rows || []).reduce((a, r) => a + r.stock, 0) }; }) };
    }
    out.benchArchive = { dates: `${dates[0]}~${end}`, pc: { ms: pcMs, found: pc.foundDates.length, ...sum(pc.rows) }, sheet: { ms: shMs, found: sh.foundDates.length, ...sum(sh.rows) }, status: pcDbStatus.lastGet };
  }
  return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
}
