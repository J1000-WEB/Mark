import { NextResponse } from "next/server";
import { convertCount } from "@/lib/stockCount";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// POST {items: [[바코드, 수량], ...]} → 스타일·칼라·사이즈로 나눈 줄 + 요약 (시트에 쓰지 않음)
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const items = Array.isArray(body?.items) ? body.items : [];
    if (!items.length) return NextResponse.json({ ok: false, error: "바코드가 없어요" }, { status: 400 });
    const r = await convertCount(items.map((x: any) => [String(x?.[0] ?? ""), Number(x?.[1]) || 0]));
    return NextResponse.json({ ok: true, ...r }, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
