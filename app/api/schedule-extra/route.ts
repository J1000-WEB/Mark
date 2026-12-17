import { NextResponse } from "next/server";
import { readIntakeSchedule } from "@/lib/intakeSchedule";
import { readCalendarEvents, readCalendarSettings, saveCalendarSettings, serviceAccountEmail } from "@/lib/googleCalendar";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** 2026-12-17: 판매전체상 추가 줄 — 기획생산팀 입고 스케줄 + 구글캘린더. GET ?from=YYYY-MM-DD&to=YYYY-MM-DD[&fresh=1] */
export async function GET(req: Request) {
  const u = new URL(req.url);
  const from = u.searchParams.get("from") || "";
  const to = u.searchParams.get("to") || "";
  const fresh = u.searchParams.get("fresh") === "1";
  const [intake, gcal] = await Promise.all([
    readIntakeSchedule({ fresh }).catch((e: any) => ({ ok: false, events: [], errors: [String(e?.message || e)] })),
    from && to ? readCalendarEvents(from, to).catch((e: any) => ({ events: [], calendars: [], error: String(e?.message || e) })) : Promise.resolve({ events: [], calendars: [] }),
  ]);
  return NextResponse.json({ ok: true, intake, gcal, serviceEmail: serviceAccountEmail() }, { headers: { "Cache-Control": "no-store" } });
}

/** POST {calendars:[{id,name}]} — 읽을 구글캘린더 목록 저장(통째로 교체) */
export async function POST(req: Request) {
  try {
    const body = await req.json();
    if (Array.isArray(body?.calendars)) await saveCalendarSettings(body.calendars);
    return NextResponse.json({ ok: true, calendars: await readCalendarSettings() });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 200 });
  }
}
