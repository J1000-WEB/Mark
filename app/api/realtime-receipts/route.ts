import { NextResponse } from "next/server";
import { saveRealtimeReceipts, readRealtimeReceipts } from "@/lib/realtimeReceipts";

export const dynamic = "force-dynamic";
const H = { "Cache-Control": "no-store, max-age=0" };
const kstToday = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);

// MARK 2026-12-22: PC fetch-receipts.js가 10분마다 POST {date:"YYYY-MM-DD", rows:[{code,name,qty,amount,receipts}]}
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const date = String(body?.date || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(body?.rows)) return NextResponse.json({ ok: false, error: "date·rows 필요" }, { status: 400, headers: H });
    const rows = body.rows.slice(0, 500).map((r: any) => ({ code: String(r.code || "").trim(), name: String(r.name || "").trim(), qty: Number(r.qty) || 0, amount: Number(r.amount) || 0, receipts: Number(r.receipts) || 0 }));
    return NextResponse.json({ ok: true, ...(await saveRealtimeReceipts(date, rows)) }, { headers: H });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 200, headers: H });
  }
}
export async function GET() {
  return NextResponse.json({ ok: true, data: await readRealtimeReceipts(kstToday()) }, { headers: H });
}
