import { NextResponse } from "next/server";
import { pcVerify } from "@/lib/pcDb";
import { pushSalesSummaryToPc, pushWarehouseStockToPc, pushStoreStockToPc } from "@/lib/dataBuilder";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// MARK 2026-12-26: 시트 → PC 데이터 서버로 다시 보내기(PC 스케줄러가 30분마다 서명해서 부름 — 못 보낸 저장분 자가 복구)
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    const at = Number(b.at) || 0;
    if (Math.abs(Date.now() - at) > 10 * 60 * 1000 || !(await pcVerify(`sync|${at}`, String(b.sig || "")))) return NextResponse.json({ ok: false, error: "서명" }, { status: 401 });
    const err = (e: any) => ({ ok: false as const, error: String(e?.message || e) });
    const r = await pushSalesSummaryToPc().catch(err);
    const w = await pushWarehouseStockToPc().catch(err);
    const st = await pushStoreStockToPc().catch(err);
    return NextResponse.json({ ok: r.ok && w.ok && st.ok, sales_summary: r, warehouse_stock: w, store_stock: st });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
