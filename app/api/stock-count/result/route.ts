import { NextResponse } from "next/server";
import { SC_STORES, deleteResult, readGifts, readResultDetail, readResults, readSchedule, saveGifts, saveResult, saveSchedule } from "@/lib/stockCountResult";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
const H = { "Cache-Control": "no-store" };

// GET → 매장 목록·일정·결과 요약·사은품 / ?detail=채널코드 → 그 매장 차이 줄
export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const detail = u.searchParams.get("detail");
    if (detail) return NextResponse.json({ ok: true, lines: await readResultDetail(detail) }, { headers: H });
    const schedule = await readSchedule(); const results = await readResults(); const gifts = await readGifts(); // 차례로(동시에 읽으면 한도에 더 잘 걸림)
    return NextResponse.json({ ok: true, stores: SC_STORES, schedule, results, gifts }, { headers: H });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500, headers: H });
  }
}

// POST {action:"result", store, date, fileName, lines} | {action:"schedule", list} | {action:"gifts", styles} | {action:"delete", code}
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    if (b.action === "result") return NextResponse.json({ ok: true, ...(await saveResult(b)) }, { headers: H });
    if (b.action === "schedule") return NextResponse.json({ ok: true, schedule: await saveSchedule(b.list || []) }, { headers: H });
    if (b.action === "gifts") return NextResponse.json({ ok: true, gifts: await saveGifts(b.styles || []) }, { headers: H });
    if (b.action === "delete") { await deleteResult(String(b.code || "")); return NextResponse.json({ ok: true }, { headers: H }); }
    return NextResponse.json({ ok: false, error: "action?" }, { status: 400, headers: H });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500, headers: H });
  }
}
