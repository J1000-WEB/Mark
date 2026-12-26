import { NextResponse } from "next/server";
import { pcDbKeyDiag, verifyPcSig, writePcRegistration, pcDbFingerprint, readPcRegistration, pcDbGet } from "@/lib/pcDb";
import { pushSalesSummaryToPc } from "@/lib/dataBuilder";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// MARK 2026-12-26: PC 데이터 서버가 터널 주소를 알려 줌(서명 확인 — 서비스 계정 키로 만든 비밀값을 아는 PC만)
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    const url = String(b.url || "");
    const at = Number(b.at) || 0;
    if (!/^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/.test(url)) return NextResponse.json({ ok: false, error: "주소 형식" }, { status: 400 });
    if (Math.abs(Date.now() - at) > 10 * 60 * 1000) return NextResponse.json({ ok: false, error: "시각이 너무 다름" }, { status: 400 });
    if (!verifyPcSig(url, at, String(b.sig || ""))) return NextResponse.json({ ok: false, error: "서명 불일치", fp: pcDbFingerprint(), got: String(b.fp || ""), diag: pcDbKeyDiag(), gotDiag: b.diag || null }, { status: 401 });
    const prev = await readPcRegistration(true).catch(() => null);
    await writePcRegistration({ url, at, fp: String(b.fp || ""), version: String(b.version || "") });
    // 새로 켠 PC에 매출 데이터가 없으면 바로 보내 둠
    let synced = "";
    if (!prev || prev.url !== url) {
      const has = await pcDbGet("sales_summary", 8000).catch(() => null);
      if (!has) {
        const r: any = await pushSalesSummaryToPc().catch((e) => ({ ok: false, error: String(e?.message || e) }));
        synced = r.ok ? `매출 데이터 보냄(${Math.round((r.bytes || 0) / 1024)}KB, ${r.ms}ms)` : `매출 데이터 보내기 실패: ${r.error}`;
      }
    }
    return NextResponse.json({ ok: true, synced });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
