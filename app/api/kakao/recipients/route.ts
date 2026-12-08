import { NextResponse } from "next/server";
import { listRecipients, setRecipientKinds, removeRecipient, sendToRecipients } from "@/lib/kakaoRecipients";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// MARK 2026-12-07: 카톡 알림 받는 사람 관리 — GET 목록(연결 여부·받을 알림·연결 링크, 토큰은 안 돌려줌)
// POST {name, kinds:"daily,weekly,midday"} 받을 알림 바꾸기 / {name, remove:true} 빼기 / {name, test:"글"} 그 사람에게 시험 발송
export async function GET(req: Request) {
  try {
    const dn = new URL(req.url).searchParams.get("diag");
    if (dn) return NextResponse.json(await (await import("@/lib/kakaoRecipients")).diagRecipient(dn), { headers: { "Cache-Control": "no-store" } });
    return NextResponse.json({ ok: true, recipients: await listRecipients() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
export async function POST(req: Request) {
  try {
    const b = await req.json();
    const name = String(b?.name || "").trim();
    if (!name) return NextResponse.json({ ok: false, error: "name 필요" }, { status: 400 });
    if (b.remove) return NextResponse.json({ ok: await removeRecipient(name) });
    // link(우리 사이트 주소만)를 주면 "자세히 보기" 버튼으로 그 화면(예: 리뷰 다시 보내기)
    if (b.test) {
      const link = typeof b.link === "string" && /^\/[\w\-/?=&%.]*$/.test(b.link) ? new URL(b.link, req.url).toString() : undefined;
      return NextResponse.json({ ok: true, result: await sendToRecipients("test", String(b.test), link, { only: name, button: link ? "자세히 보기" : "대시보드 열기" }) });
    }
    if (typeof b.kinds === "string") { await setRecipientKinds(name, b.kinds); return NextResponse.json({ ok: true }); }
    return NextResponse.json({ ok: false, error: "할 일이 없어요" }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: String(e?.message || e) }, { status: 500 });
  }
}
