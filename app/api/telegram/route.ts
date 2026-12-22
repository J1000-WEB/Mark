import { NextResponse } from "next/server";
import { getDbSheetId, updateValuesById } from "@/lib/googleSheets";
import { discoverTgChats, readTgChats, sendTgPhoto, sendTgText, telegramReady } from "@/lib/telegram";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// MARK 2026-12-21: 텔레그램 연결 — GET ?setup=1(봇에게 온 메시지로 대화방 찾아 저장) / GET(목록) / POST {test:"글"}(모든 대화방에 시험 발송)
export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    if (!telegramReady()) return NextResponse.json({ ok: false, error: "TELEGRAM_BOT_TOKEN이 Vercel 환경변수에 없어요(넣은 뒤 다시 배포돼야 적용)." });
    // 토큰 모양만 점검(값은 안 보여줌)
    if (sp.get("diag") === "1") {
      const t = String(process.env.TELEGRAM_BOT_TOKEN || "");
      return NextResponse.json({ ok: true, length: t.length, trimmedLength: t.trim().length, shapeOk: /^\d{6,12}:[A-Za-z0-9_-]{30,}$/.test(t.trim()), startsWithBot: /^bot/i.test(t.trim()), hasQuote: /["'`]/.test(t), hasSpaceInside: /\s/.test(t.trim()), colonCount: (t.match(/:/g) || []).length });
    }
    if (sp.get("setup") === "1") return NextResponse.json({ ok: true, ...(await discoverTgChats()) });
    return NextResponse.json({ ok: true, chats: await readTgChats() });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const chats = await readTgChats();
    // 받을 알림 바꾸기 {id, kinds:"daily,weekly,midday,digest"}
    if (body.id && typeof body.kinds === "string") {
      const c = chats.find((x) => x.id === String(body.id));
      if (!c) return NextResponse.json({ ok: false, error: "대화방 없음" });
      await updateValuesById(getDbSheetId(), `'텔레그램_수신'!D${c.row}`, [[body.kinds]]);
      return NextResponse.json({ ok: true, name: c.name, kinds: body.kinds });
    }
    // 2026-12-22: PC 알림 {notify:"rtnconfirm", text, link} → 그 알림을 받기로 한 방에만
    if (body.notify && body.text) {
      const { sendTgAll } = await import("@/lib/telegram");
      const base = (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://mark-khaki.vercel.app").replace(/\/$/, "");
      const link = body.link ? (String(body.link).startsWith("/") ? base + String(body.link) : String(body.link)) : undefined; // 텔레그램 버튼은 전체 주소만 받음
      const r: any = await sendTgAll(String(body.notify), String(body.text), link);
      return NextResponse.json({ ok: Array.isArray(r) && r.length > 0 && r.every((x: any) => x.ok), result: r });
    }
    // 리뷰 이미지 시험 {id, review:{kind,key}}
    const png = body.review ? await (await import("@/lib/reviewPngFetch")).fetchReviewPng(body.review.kind, body.review.key) : null;
    const out: any[] = [];
    for (const c of chats) {
      if (body.id && String(body.id) !== c.id) continue;
      try {
        if (png) await sendTgPhoto(c.id, png, String(body.test || "리뷰 이미지 시험"), body.link);
        else await sendTgText(c.id, String(body.test || "MARK 텔레그램 연결 시험이에요 ✅"), body.link);
        out.push({ name: c.name, ok: true });
      } catch (e: any) {
        out.push({ name: c.name, ok: false, error: e?.message || String(e) });
      }
    }
    return NextResponse.json({ ok: out.every((x) => x.ok), out });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
