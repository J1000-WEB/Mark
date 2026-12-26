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
  // ?benchStock=1 : 창고 가용·매장 재고를 PC·시트로 각각 읽어 비교
  if (sp.get("benchStock")) {
    const db = await import("@/lib/dataBuilder");
    const t0 = Date.now(); const wPc = await db.readWarehouseStockSnapshot(); const wPcMs = Date.now() - t0;
    const t1 = Date.now(); const [wSh] = await db.readWarehouseStockFromSheet(); const wShMs = Date.now() - t1;
    const t2 = Date.now(); const sPc = await db.readStoreStockSnapshot(); const sPcMs = Date.now() - t2;
    const t3 = Date.now(); const [sSh] = await db.readStoreStockFromSheet(); const sShMs = Date.now() - t3;
    const n = (v: any) => Number(String(v ?? "").replace(/,/g, "")) || 0;
    const ok = (r: any[]) => r && String(r[0] || "").trim();
    out.benchStock = {
      warehouse: { pcMs: wPcMs, pcRows: wPc.rows.length, pcSum: wPc.rows.reduce((a, r) => a + r.offlineStock, 0), pcAt: wPc.meta?.uploadedAt, sheetMs: wShMs, sheetRows: wSh.filter(ok).length, sheetSum: wSh.filter(ok).reduce((a, r) => a + n(r[3]), 0) },
      store: { pcMs: sPcMs, pcRows: sPc.rows.length, pcSum: sPc.rows.reduce((a, r) => a + r.stock, 0), pcAt: sPc.meta?.uploadedAt, sheetMs: sShMs, sheetRows: sSh.filter(ok).length, sheetSum: sSh.filter(ok).reduce((a, r) => a + n(r[6]), 0) },
      status: pcDbStatus.lastGet,
    };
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
  // MARK 2026-12-27: ?pushRt=1 / ?pushDsh=YYYY-MM-DD,… = 시트 → PC 지금 보내기, ?benchRt=1 / ?benchDsh=YYYY-MM-DD = PC·시트 비교
  if (sp.get("pushRt")) out.pushRt = await (await import("@/lib/rtOrders")).pushRtOrdersToPc().catch((e: any) => ({ ok: false, error: String(e?.message || e) }));
  if (sp.get("pushDsh")) {
    const ds = await import("@/lib/dailySales");
    out.pushDsh = {};
    for (const d of sp.get("pushDsh")!.split(",").slice(0, 10)) out.pushDsh[d] = await ds.resyncDshDayToPc(d).catch((e: any) => ({ ok: false, error: String(e?.message || e) }));
  }
  if (sp.get("benchRt")) {
    const { getDbSheetId, getSheetValuesById } = await import("@/lib/googleSheets");
    const t0 = Date.now(); const pc = await pcDbGet<any[][]>("rt_orders"); const pcMs = Date.now() - t0;
    const t1 = Date.now(); const sh = (await getSheetValuesById(getDbSheetId(), "RT_지시이력", "A2:R200000").catch(() => [])) || []; const shMs = Date.now() - t1;
    out.benchRt = { pcMs, pcRows: pc?.data?.length || 0, sheetMs: shMs, sheetRows: sh.length, same: pc ? JSON.stringify(pc.data) === JSON.stringify(sh) : false };
  }
  if (sp.get("benchDsh")) {
    const d = sp.get("benchDsh")!;
    const sum = (rows: any[]) => rows.reduce((a, r) => ({ n: a.n + 1, q: a.q + (Number(r.qty) || 0), a: a.a + (Number(r.amount) || 0) }), { n: 0, q: 0, a: 0 });
    const t0 = Date.now(); const pc = await pcDbGet<any[]>(`dsh-${d}`); const pcMs = Date.now() - t0;
    const ds = await import("@/lib/dailySales");
    const t1 = Date.now(); const sh = await ds.readDailyHistoryRowsForExactDates([d]); const shMs = Date.now() - t1;
    out.benchDsh = { date: d, pc: { ms: pcMs, ...sum(pc?.data || []), savedAt: pc?.savedAt }, sheet: { ms: shMs, ...sum(sh.filter((r: any) => String(r.date).slice(0, 10) === d)) } };
  }
  return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
}
