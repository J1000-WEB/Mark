import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: Request) {
  try {
    const secret = process.env.CRON_SECRET;
    if (secret) {
      const auth = req.headers.get("authorization") || "";
      if (auth !== `Bearer ${secret}`) {
        return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
      }
    }

    // MARK 2026-12-15: 크론은 배포 고유 주소(배포 보호 걸림)로 들어와 내부 fetch가 로그인 화면을 받음 → 운영 주소로 부름(주간 스냅샷과 같은 문제)
    const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const origin = prod ? `https://${prod}` : new URL(req.url).origin;
    const res = await fetch(`${origin}/api/snapshots`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify({ type: "monthly-auto" }),
    });

    const json = await res.json();
    return NextResponse.json(json, {
      status: res.status,
      headers: { "Cache-Control": "no-store, max-age=0" },
    });
  } catch (error: any) {
    return NextResponse.json(
      { ok: false, error: error?.message || "Monthly Snapshot 자동 저장 실패" },
      { status: 500, headers: { "Cache-Control": "no-store, max-age=0" } }
    );
  }
}
