import { NextResponse } from "next/server";
import { listOutfits, lookupStyles, mondayOf, outfitTrend, readOutfit, saveOutfit } from "@/lib/vmdOutfit";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// MARK 2026-12-01: VMD 착장 지시 — GET ?style=품번(재고 조회) | ?week=월요일(저장본) | ?list=1 | ?trend=월요일, POST {week, slots, memo}
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const H = { headers: { "Cache-Control": "no-store" } };
  try {
    if (sp.get("style")) return NextResponse.json({ ok: true, ...(await lookupStyles(sp.get("style")!.split(","))) }, H); // 쉼표로 여러 품번
    if (sp.get("list")) return NextResponse.json({ ok: true, items: (await listOutfits()).map((d) => ({ week: d.week, savedAt: d.savedAt, count: Object.values(d.slots).reduce((a, l) => a + l.length, 0) })) }, H);
    if (sp.get("perf")) return NextResponse.json({ ok: true, ...(await outfitTrend(sp.get("perf")!, [0, 1, 2], true)) }, H); // 성과: 지시 주·다음 주·다다음 주
    if (sp.get("trend")) return NextResponse.json({ ok: true, ...(await outfitTrend(sp.get("trend")!)) }, H);
    if (sp.get("week")) return NextResponse.json({ ok: true, doc: await readOutfit(mondayOf(sp.get("week")!)) }, H);
    return NextResponse.json({ ok: false, error: "style·week·list·trend 중 하나가 필요해요" }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(body?.week || ""))) return NextResponse.json({ ok: false, error: "주차가 없어요" }, { status: 400 });
    return NextResponse.json({ ok: true, ...(await saveOutfit(body)) });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
