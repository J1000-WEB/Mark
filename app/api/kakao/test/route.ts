import { NextResponse } from "next/server";
import { kakaoAccess, kakaoDiag, kakaoStatus, sendKakaoMemo } from "@/lib/kakao";

export const dynamic = "force-dynamic";

// GET = 연결 상태, POST {text} = 테스트 발송, POST {digest:true} = 아침 알림 지금 한 번(쌓인 알림도 보낸 걸로 표시)
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  // ?diag=1 = 저장된 토큰을 카카오에 확인, ?diag=refresh = 새로 받은 직후도 확인(2026-12-01 발송 실패 원인 찾기)
  // ?warm=1 = 아침 첫 발송 전에 토큰 미리 새로 받기(크론 KST 7:20). 밤새 끊긴 토큰을 7:50에 처음 새로 받으면 몇 분간 "만료" 거절이 났음(11/29·11/30·12/1)
  if (sp.get("warm")) {
    // 2026-12-09: 15시 리뷰가 이틀 연속 -401(13:20쯤 만료된 토큰을 15:05에 처음 새로 받음) → 12:50·14:35에도 만료 전에 미리 새로 받고, 받는 분 토큰도 같이
    try {
      await kakaoAccess(true);
      const others = await (await import("@/lib/kakaoRecipients")).warmRecipients().catch((e: any) => [{ name: "?", ok: false, error: String(e?.message || e) }]);
      return NextResponse.json({ ok: true, ...(await kakaoStatus()), recipients: others });
    } catch (e: any) { return NextResponse.json({ ok: false, error: String(e?.message || e) }); }
  }
  if (sp.get("diag")) return NextResponse.json(await kakaoDiag(sp.get("diag") === "refresh").catch((e: any) => ({ ok: false, error: String(e?.message || e) })), { headers: { "Cache-Control": "no-store" } });
  return NextResponse.json({ ok: true, ...(await kakaoStatus()) }, { headers: { "Cache-Control": "no-store" } });
}
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  if (body?.digest) {
    const { checkLateStores } = await import("@/lib/salesSummaryRefreshStatus");
    const { sendDailyDigest } = await import("@/lib/dailyDigest");
    const check = await checkLateStores().catch(() => null);
    return NextResponse.json(await sendDailyDigest(check));
  }
  const r = await sendKakaoMemo(String(body?.text || "[MARK] 테스트 메시지예요."), undefined, body?.noButton ? { button: false } : {});
  return NextResponse.json(r);
}
