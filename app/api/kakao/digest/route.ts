import { NextResponse } from "next/server";
import { checkLateStores } from "@/lib/salesSummaryRefreshStatus";
import { sendDailyDigest } from "@/lib/dailyDigest";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// 매일 7:50 KST(UTC 22:50) 카톡 아침 점검 알림 — 새벽 4:00 매출탭 갱신 결과 기준(무신사는 전날 밤에 올림, 2026-11-27 소천님)
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  const dryRun = sp.get("dryRun") === "1"; // 안 보내고 글만
  try {
    // 8:05 재시도(?retry=1): 7:50에 이미 잘 갔으면 건너뜀
    if (sp.get("retry") === "1" && !dryRun) {
      const { getDbSheetId, getSheetValuesById } = await import("@/lib/googleSheets");
      const today = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
      const v = await getSheetValuesById(getDbSheetId(), "카톡리뷰_로그", "A:D").catch(() => [] as any[][]);
      if ((v || []).some((r: any[]) => r?.[1] === "digest" && r?.[2] === today && r?.[3] === "ok")) return NextResponse.json({ ok: true, skipped: "이미 보냄" });
    }
    const check = await checkLateStores().catch(() => null);
    return NextResponse.json(await sendDailyDigest(check, { dryRun }), { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
