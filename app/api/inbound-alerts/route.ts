import { NextResponse } from "next/server";
import { listInboundAlerts, markInbound, probeInbound } from "@/lib/inboundShipAlerts";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// MARK 2026-12-07: 출고 화면 "입고 알림" — GET 목록(열 때마다 전일·금일 PIP 물류재고 비교로 갱신) / POST {style,color,action:"skip"|"undo"}
export async function GET(req: Request) {
  try {
    if (new URL(req.url).searchParams.get("probe")) return NextResponse.json({ ok: true, pairs: await probeInbound() }, { headers: { "Cache-Control": "no-store" } });
    // ?from=YYYY-MM-DD = 그 다음 이력 날짜부터 다시 비교(처음 채울 때)
    const from = new URL(req.url).searchParams.get("from");
    return NextResponse.json({ ok: true, ...(await listInboundAlerts(from && /^\d{4}-\d{2}-\d{2}$/.test(from) ? from : undefined)) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
export async function POST(req: Request) {
  try {
    const b = await req.json();
    const ok = await markInbound(String(b?.style || ""), String(b?.color || ""), b?.action === "undo" ? "대기" : "출고X");
    return NextResponse.json({ ok });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
