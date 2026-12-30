import { NextResponse } from "next/server";
import { readSalesSummaryRowsForReports } from "@/lib/dataBuilder";
import { SC_STORES, deleteResult, readGifts, readResultDetail, readResults, readSchedule, saveGifts, saveResult, saveSchedule } from "@/lib/stockCountResult";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
const H = { "Cache-Control": "no-store" };

// GET → 매장 목록·일정·결과 요약·사은품 / ?detail=채널코드 → 그 매장 차이 줄
export async function GET(req: Request) {
  try {
    const u = new URL(req.url);
    const detail = u.searchParams.get("detail");
    if (u.searchParams.get("debugSales")) { // 점검: 매출탭 원본 행 범위
      const { readSalesSummarySnapshot } = await import("@/lib/dataBuilder");
      const { rows } = await readSalesSummarySnapshot();
      const code = u.searchParams.get("debugSales")!;
      const mine = rows.filter((r) => r.channelCode === code);
      const byYear: Record<string, number> = {};
      mine.forEach((r) => (byYear[r.date.slice(0, 4)] = (byYear[r.date.slice(0, 4)] || 0) + r.amount));
      const names = [...new Set(mine.map((r) => r.storeName))];
      return NextResponse.json({ total: rows.length, minDate: rows.reduce((m, r) => (r.date < m ? r.date : m), "9999"), lastRow: rows[rows.length - 1], byYear, names, first: mine.sort((a, b) => a.date.localeCompare(b.date))[0] }, { headers: H });
    }
    if (u.searchParams.get("compareStock")) { // 2026-12-30 점검: 결과 파일 전산 합 vs PIP 보관 매장 재고(조사 전날·당일·다음 날 마감)
      const { readArchivedStock } = await import("@/lib/pipArchive");
      const results = await readResults();
      const add = (d: string, k: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };
      const dates = [...new Set(results.flatMap((r) => [add(r.date, -1), r.date, add(r.date, 1)]))].filter((d) => d < new Date().toISOString().slice(0, 10)).sort();
      const st = await readArchivedStock(dates);
      const tot = new Map<string, number>();
      for (const [d, v] of st) for (const row of v.rows) tot.set(`${d}|${row.channelCode}`, (tot.get(`${d}|${row.channelCode}`) || 0) + row.stock);
      const out = results.map((r) => ({ code: r.code, store: r.store, date: r.date, fileName: r.fileName, book: r.summary.all.book, count: r.summary.all.count,
        prev: tot.get(`${add(r.date, -1)}|${r.code}`) ?? null, same: tot.get(`${r.date}|${r.code}`) ?? null, next: tot.get(`${add(r.date, 1)}|${r.code}`) ?? null }));
      return NextResponse.json({ ok: true, out }, { headers: H });
    }
    if (detail) return NextResponse.json({ ok: true, lines: await readResultDetail(detail) }, { headers: H });
    const schedule = await readSchedule(); const results = await readResults(); const gifts = await readGifts(); // 차례로(동시에 읽으면 한도에 더 잘 걸림)
    // 2026-12-15 소천님: 로스율 = 순 로스금액 ÷ 오픈부터 누적 매출 — 매장마다 처음 하는 재고조사라 매출탭(매출_일별_스냅샷) 그 채널코드의 첫 매출일 ~ 조사 전날 합계
    const sales: Record<string, { amt: number; from: string; to: string; days: number }> = {};
    try {
      const want = new Map(results.map((r) => [r.code, r.date]));
      for (const row of await readSalesSummaryRowsForReports()) {
        const code = String(row.channelCode || "").trim(), until = want.get(code);
        if (!until || !row.amount || row.date >= until) continue;
        const s = (sales[code] ||= { amt: 0, from: row.date, to: row.date, days: 0 });
        s.amt += row.amount; s.days++;
        if (row.date < s.from) s.from = row.date;
        if (row.date > s.to) s.to = row.date;
      }
    } catch (e) { console.error("[stock-count] 누적 매출 읽기 실패", e); }
    return NextResponse.json({ ok: true, stores: SC_STORES, schedule, results, gifts, sales }, { headers: H });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500, headers: H });
  }
}

// POST {action:"result", store, date, fileName, lines} | {action:"schedule", list} | {action:"gifts", styles} | {action:"delete", code}
export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    if (b.action === "result") return NextResponse.json({ ok: true, ...(await saveResult(b)) }, { headers: H });
    if (b.action === "schedule") return NextResponse.json({ ok: true, schedule: await saveSchedule(b.list || []) }, { headers: H });
    if (b.action === "gifts") return NextResponse.json({ ok: true, gifts: await saveGifts(b.styles || []) }, { headers: H });
    if (b.action === "delete") { await deleteResult(String(b.code || "")); return NextResponse.json({ ok: true }, { headers: H }); }
    return NextResponse.json({ ok: false, error: "action?" }, { status: 400, headers: H });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500, headers: H });
  }
}
