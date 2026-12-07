import { NextResponse } from "next/server";
import { kakaoKey, kakaoLoginUrl } from "@/lib/kakao";

export const dynamic = "force-dynamic";

// 카카오 로그인(나에게 보내기 허락) — 소천님이 브라우저로 한 번 열면 됨
// 2026-12-07: ?r=<이름> = 다른 사람(팀장님 등) 연결 — 그 사람 카톡으로 로그인하면 그 사람 "나와의 채팅"으로도 알림(lib/kakaoRecipients.ts)
export async function GET(req: Request) {
  const r = new URL(req.url).searchParams.get("r");
  if (r && kakaoKey()) return NextResponse.redirect((await import("@/lib/kakaoRecipients")).recipientLoginUrl(r.trim().slice(0, 30)));
  if (!kakaoKey()) return new NextResponse("KAKAO_REST_KEY 환경변수가 아직 없어요(Vercel에 넣고 다시 배포).", { status: 500, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return NextResponse.redirect(kakaoLoginUrl());
}
