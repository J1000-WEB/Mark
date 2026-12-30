// 2026-12-30: 매장 오픈부터 창고 출고·반품·RT 이력 보관(lib/moveArchive.ts). POST {days:[{kind,date,lines,qty,b64}]} = PC 백필, GET ?coverage=1 / ?kind=출고&from&to[&shop]
import { NextResponse } from "next/server";
import { saveMoveArchive, moveArchiveCoverage, readMoveArchive } from "@/lib/moveArchive";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const r = await saveMoveArchive(Array.isArray(body?.days) ? body.days : []);
    return NextResponse.json({ ok: true, ...r });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}

export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    if (sp.get("coverage")) return NextResponse.json({ ok: true, coverage: await moveArchiveCoverage() }, { headers: { "Cache-Control": "no-store" } });
    const kind = (["반품", "이동"].includes(String(sp.get("kind"))) ? sp.get("kind") : "출고") as any;
    const rows = await readMoveArchive(kind, String(sp.get("from") || "2024-01-01"), String(sp.get("to") || "2099-12-31"), sp.get("shop") || undefined);
    const qty = rows.reduce((a, r) => a + r.qty, 0);
    return NextResponse.json({ ok: true, kind, lines: rows.length, qty, rows: sp.get("rows") ? rows.slice(0, Number(sp.get("rows")) || 1000) : undefined }, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
