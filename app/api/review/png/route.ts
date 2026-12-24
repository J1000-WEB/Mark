import { NextResponse } from "next/server";
import { renderReviewPng, renderPage } from "@/lib/reviewPng";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// MARK 2026-12-21: 저장된 리뷰 → PNG(텔레그램 발송용). GET ?kind=daily|midday|weekly&key=
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const kind = sp.get("kind") || "daily";
  const key = sp.get("key") || "";
  try {
    // 2026-12-24: &baemin=1 → 배민 한 장(/review/baemin-shot)
    const png = sp.get("baemin") ? await renderPage(`/review/baemin-shot?kind=${encodeURIComponent(kind)}&key=${encodeURIComponent(key)}`, { width: 544 }) : await renderReviewPng(kind, key);
    return new NextResponse(new Uint8Array(png), { headers: { "Content-Type": "image/png", "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
