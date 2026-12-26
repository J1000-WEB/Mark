import { NextResponse } from "next/server";
import { pcVerify } from "@/lib/pcDb";
import { pushSalesSummaryToPc } from "@/lib/dataBuilder";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// MARK 2026-12-26: 시트 → PC 데이터 서버로 다시 보내기(PC 스케줄러가 30분마다 서명해서 부름 — 못 보낸 저장분 자가 복구)
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    const at = Number(b.at) || 0;
    if (Math.abs(Date.now() - at) > 10 * 60 * 1000 || !(await pcVerify(`sync|${at}`, String(b.sig || "")))) return NextResponse.json({ ok: false, error: "서명" }, { status: 401 });
    const r = await pushSalesSummaryToPc();
    return NextResponse.json({ ok: r.ok, sales_summary: r });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
