import { NextResponse } from "next/server";
import { pcDbKeyDiag, readPcRegistration, pcDbHealth, pcDbFingerprint, pcDbStatus, pcDbGet } from "@/lib/pcDb";
import { readSalesSummarySnapshot, salesSummaryLastSource } from "@/lib/dataBuilder";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// MARK 2026-12-26: PC 데이터 서버 상태 점검. ?bench=1 = 매출탭 일별 매출을 PC·시트로 각각 읽어 시간 비교
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const reg = await readPcRegistration(true).catch(() => null);
  const out: any = { ok: true, fp: pcDbFingerprint(), diag: pcDbKeyDiag(), registration: reg ? { ...reg, ageMin: Math.round((Date.now() - reg.at) / 60000) } : null, health: await pcDbHealth(), status: pcDbStatus };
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
  return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
}
