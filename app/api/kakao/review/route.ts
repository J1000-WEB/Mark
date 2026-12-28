import { NextResponse } from "next/server";
import { runSalesReview, sendWeddingWish } from "@/lib/salesReview";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// 매일 8:00 KST 크론(UTC 23:00) = 전일 리뷰, 월요일엔 전주 리뷰도. 카톡 "나에게 보내기".
// 2026-12-07: ?kind=midday = 중간 리뷰(15:10 KST 크론, 15시 기점 오늘 마감 예측)
// 수동: ?kind=daily|weekly&day=YYYY-MM-DD&week=월요일&dryRun=1(안 보내고 글만)&force=1(이미 보낸 날도 다시)
export async function GET(req: Request) {
  const u = new URL(req.url);
  if (u.searchParams.get("log")) {
    // 점검용: 최근 카톡 발송 기록(리뷰)·알림 대기 줄
    const { getDbSheetId, getSheetValuesById } = await import("@/lib/googleSheets");
    const id = getDbSheetId();
    const a = await getSheetValuesById(id, "카톡리뷰_로그", "A:E").catch((e: any) => [[String(e?.message || e)]]);
    const b = await getSheetValuesById(id, "알림_대기", "A:D").catch((e: any) => [[String(e?.message || e)]]);
    return NextResponse.json({ reviewLog: (a || []).slice(-12), digestQueue: (b || []).slice(-8).map((r: any[]) => [r[0], r[1], r[3]]) }, { headers: { "Cache-Control": "no-store" } });
  }
  const k = u.searchParams.get("kind");
  if (k === "wedding") {
    // 2026-12-19 8:01 한선아님께만 결혼 덕담(크론), ?dryRun=1 글만 보기
    const r = await sendWeddingWish({ dryRun: u.searchParams.get("dryRun") === "1", force: u.searchParams.get("force") === "1" }).catch((e: any) => ({ ok: false, error: String(e?.message || e) }));
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
  }
  try {
    const r = await runSalesReview({
      kind: k === "daily" || k === "weekly" || k === "midday" ? k : "auto",
      day: u.searchParams.get("day") || undefined,
      week: u.searchParams.get("week") || undefined,
      dryRun: u.searchParams.get("dryRun") === "1",
      force: u.searchParams.get("force") === "1",
      resend: u.searchParams.get("resend") === "1",
      note: (u.searchParams.get("note") || "").slice(0, 80) || undefined,
    });
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
