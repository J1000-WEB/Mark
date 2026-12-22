import { NextResponse } from "next/server";
import { renderPage } from "@/lib/reviewPng";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// MARK 2026-12-22: 온라인결품 보고서 PDF(A4 가로 한 장) — /online-stockout/shot 화면을 헤드리스 크롬으로 인쇄
export async function GET(req: Request) {
  const date = new URL(req.url).searchParams.get("date") || "";
  try {
    const pdf = await renderPage(`/online-stockout/shot${date ? `?date=${encodeURIComponent(date)}` : ""}`, { pdf: true });
    return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="online-stockout-${date || "latest"}.pdf"`, "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
