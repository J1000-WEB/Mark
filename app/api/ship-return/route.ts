import { NextResponse } from "next/server";
import { saveShipReturn, readMoves, readReturnOrders } from "@/lib/shipReturn";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// MARK 2026-12-22: ERP 출고·반품 실적 저장(PC fetch-ship-return.js) / 확인용 GET ?from&to(YYYY-MM-DD)
export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const to = sp.get("to") || new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
    const from = sp.get("from") || to;
    const [o, r, ord] = await Promise.all([readMoves("출고", from, to), readMoves("반품", from, to), readReturnOrders(from, to)]);
    const sum = (rows: any[]) => rows.reduce((a, x) => a + x.qty, 0);
    const byGb = (rows: any[]) => { const m: Record<string, number> = {}; for (const x of rows) m[x.gb || "-"] = (m[x.gb || "-"] || 0) + x.qty; return m; };
    return NextResponse.json({ ok: true, from, to, out: { lines: o.rows.length, qty: sum(o.rows), dates: o.dates, savedAt: o.savedAt, byGb: byGb(o.rows) }, rtn: { lines: r.rows.length, qty: sum(r.rows), dates: r.dates, byGb: byGb(r.rows) }, orders: ord.length });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    return NextResponse.json({ ok: true, ...(await saveShipReturn(body)) });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
