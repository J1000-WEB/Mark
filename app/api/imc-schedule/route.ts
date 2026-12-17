import { NextResponse } from "next/server";
import { readImcSchedule, readImcImage } from "@/lib/imcSchedule";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** 2026-12-17: 캘린더 IMC 줄 — GET [?fresh=1] = IMC 시트 프로모션 목록(+그림), ?img=파일ID = 그림 */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const img = u.searchParams.get("img");
  if (img) {
    if (!/^[0-9a-f]{16}$/.test(img)) return new NextResponse("bad id", { status: 400 });
    try {
      const f = await readImcImage(img);
      if (!f) return new NextResponse("not found", { status: 404 });
      return new NextResponse(new Uint8Array(f.buf), { headers: { "Content-Type": f.type, "Cache-Control": "public, max-age=604800, immutable" } });
    } catch {
      return new NextResponse("not found", { status: 404 });
    }
  }
  try {
    return NextResponse.json(await readImcSchedule({ fresh: u.searchParams.get("fresh") === "1" }), { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e), events: [] });
  }
}
