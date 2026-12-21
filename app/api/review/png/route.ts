import { NextResponse } from "next/server";
import { renderReviewPng } from "@/lib/reviewPng";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// MARK 2026-12-21: 저장된 리뷰 → PNG(텔레그램 발송용). GET ?kind=daily|midday|weekly&key=
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const kind = sp.get("kind") || "daily";
  const key = sp.get("key") || "";
  try {
    const png = await renderReviewPng(kind, key);
    return new NextResponse(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
