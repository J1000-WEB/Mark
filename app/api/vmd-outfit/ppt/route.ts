import { NextResponse } from "next/server";
import { buildVmdGuidePpt, weekName } from "@/lib/vmdPpt";
import { mondayOf, readOutfit } from "@/lib/vmdOutfit";

// MARK 2026-12-02: VMD 가이드 PPT — POST {week, slots, slotInfo, meta, memo}(지금 화면) 또는 GET ?week=(저장본)
export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function make(doc: any) {
  if (!doc?.week || !doc?.slots) return NextResponse.json({ ok: false, error: "착장 내용이 없어요" }, { status: 400 });
  doc.week = mondayOf(doc.week);
  const { buf, kinds } = await buildVmdGuidePpt(doc);
  const name = encodeURIComponent(`VM가이드_${weekName(doc.week).replace(/\s/g, "")}.pptx`);
  return new NextResponse(new Uint8Array(buf), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "Content-Disposition": `attachment; filename*=UTF-8''${name}`,
      "X-Pic-Kinds": encodeURIComponent(JSON.stringify(kinds)),
      "Cache-Control": "no-store",
    },
  });
}
export async function POST(req: Request) {
  try {
    return await make(await req.json());
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
export async function GET(req: Request) {
  try {
    const week = new URL(req.url).searchParams.get("week") || "";
    const doc = week ? await readOutfit(mondayOf(week)) : null;
    if (!doc) return NextResponse.json({ ok: false, error: "저장된 착장이 없어요" }, { status: 404 });
    return await make(doc);
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
