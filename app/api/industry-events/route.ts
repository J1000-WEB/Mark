import { NextResponse } from "next/server";
import { readIndustryEvents, upsertIndustryEvents, editIndustryEvent, INDUSTRY_BRANDS, INDUSTRY_PLATFORMS } from "@/lib/industryEvents";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
const H = { "Cache-Control": "no-store, max-age=0" };

// GET ?from=YYYY-MM-DD&to=YYYY-MM-DD[&all=1] — 판매전체상 "업계" 줄(숨김 제외, all=1이면 숨김도)
export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const from = sp.get("from") || "0000-00-00", to = sp.get("to") || "9999-99-99";
    const all = sp.get("all") === "1";
    const list = (await readIndustryEvents()).filter((e) => e.end >= from && e.start <= to && (all || e.status !== "숨김"));
    return NextResponse.json({ ok: true, events: list, platforms: INDUSTRY_PLATFORMS, brands: INDUSTRY_BRANDS }, { headers: H });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500, headers: H });
  }
}

// POST {items:[{kind,target,type,title,start,end,place,url,status,memo}]} — 합쳐 넣기(예약 작업)
// POST {id, status?|memo?|start?|end?|remove?} — 화면에서 고치기
export async function POST(req: Request) {
  try {
    const b = await req.json();
    if (Array.isArray(b.items)) return NextResponse.json({ ok: true, ...(await upsertIndustryEvents(b.items)) }, { headers: H });
    if (b.id) return NextResponse.json(await editIndustryEvent(String(b.id), b), { headers: H });
    return NextResponse.json({ ok: false, error: "items 또는 id가 필요해요" }, { status: 400, headers: H });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500, headers: H });
  }
}
