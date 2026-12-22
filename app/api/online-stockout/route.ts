import { NextResponse } from "next/server";
import { computeOnlineStockout, saveStockoutSnapshot, readStockoutSnapshot, saveStockoutOrders, stockoutPerformance, kstToday } from "@/lib/onlineStockout";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const SITE = (process.env.NEXT_PUBLIC_SITE_URL || process.env.MARK_BASE_URL || "https://mark-khaki.vercel.app").replace(/\/$/, "");
const num = (v: string | null) => (v == null || v === "" ? undefined : Number(v));

// MARK 2026-12-22: 재고CTRL 온라인결품
//  GET            = 가장 최근 저장 결과(?date= 그날)
//  GET ?compute=1 = 지금 계산하고 오늘 날짜로 저장(&keepWeeks&keepMin&slowMax&horizon)
//  GET ?perf=1    = 확정 기록한 반품지시 성과(&from&to)
//  GET ?cron=1    = 월·목 크론: 계산·저장 + 텔레그램(받을알림 "stockout")에 PDF 한 장(&force=1이면 요일 무시)
//  POST {confirm: 날짜} = 그날 저장 결과의 반품지시를 확정 기록(성과에 셈)
export async function GET(req: Request) {
  const sp = new URL(req.url).searchParams;
  try {
    if (sp.get("perf") === "1") return NextResponse.json(await stockoutPerformance(sp.get("from") || undefined, sp.get("to") || undefined));
    if (sp.get("compute") === "1" || sp.get("cron") === "1") {
      const today = kstToday();
      const dow = new Date(`${today}T00:00:00Z`).getUTCDay();
      if (sp.get("cron") === "1" && sp.get("force") !== "1" && dow !== 1 && dow !== 4) return NextResponse.json({ ok: true, skipped: "월·목만" });
      const res = await computeOnlineStockout({ keepWeeks: num(sp.get("keepWeeks")), keepMin: num(sp.get("keepMin")), slowMax: num(sp.get("slowMax")), horizon: num(sp.get("horizon")) } as any);
      await saveStockoutSnapshot(res);
      if (sp.get("cron") === "1") {
        const { telegramReady, sendTgFileAll } = await import("@/lib/telegram");
        let tg: any = null;
        if (telegramReady()) {
          const r = await fetch(`${SITE}/api/online-stockout/pdf?date=${res.date}`, { cache: "no-store" }).catch(() => null);
          const pdf = r && r.ok && String(r.headers.get("content-type") || "").includes("pdf") ? Buffer.from(await r.arrayBuffer()) : null;
          const s = res.summary;
          const cap = `📦 온라인 결품 · 물류반품 지시 ${res.date.slice(5).replace("-", "/")}\n결품 ${s.stockoutSkus} · 2주 안 결품 ${s.riskSkus - s.stockoutSkus} SKU (${s.riskColors}개 품번·컬러)\n2주 예상 로스 ${Math.round(s.loss14 / 10000).toLocaleString()}만원\n반품지시 ${s.retQty}장 · ${s.retStores}개 매장 (분할 ${s.splitQty} · 부진 ${s.slowQty})`;
          tg = await sendTgFileAll("stockout", pdf, `온라인결품_반품지시_${res.date}.pdf`, cap, `${SITE}/inventory?tab=stockout`);
        }
        return NextResponse.json({ ok: true, date: res.date, summary: res.summary, ms: res.ms, telegram: tg });
      }
      return NextResponse.json(res);
    }
    const snap = await readStockoutSnapshot(sp.get("date") || undefined);
    if (!snap) return NextResponse.json({ ok: true, empty: true });
    // 2026-12-22: ERP 반품현황으로 실제 들어온 수량 붙임(지시일~10일, 같은 매장·SKU)
    if (sp.get("actual") !== "0") {
      const { attachActualReturns, RETURN_WINDOW } = await import("@/lib/onlineStockout");
      const a = await attachActualReturns(snap.date, snap.lines || []).catch(() => null);
      if (a?.covered) {
        snap.lines = a.lines;
        snap.actual = { returned: a.lines.reduce((x: number, l: any) => x + (l.returned || 0), 0), lastDate: a.lastDate, savedAt: a.savedAt, window: RETURN_WINDOW };
      }
    }
    return NextResponse.json(snap);
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    if (!body.confirm) return NextResponse.json({ ok: false, error: "confirm(날짜)가 필요해요." }, { status: 400 });
    const snap = await readStockoutSnapshot(String(body.confirm));
    if (!snap) return NextResponse.json({ ok: false, error: "그 날짜 계산 결과가 없어요." }, { status: 404 });
    const only = Array.isArray(body.stores) && body.stores.length ? new Set(body.stores.map(String)) : null;
    const okStyles = Array.isArray(body.styles) ? new Set(body.styles.map((x: any) => String(x).toUpperCase())) : null; // 승인한 품번만
    const lines = (snap.lines || []).filter((l: any) => (!only || only.has(String(l.storeCode))) && (!okStyles || okStyles.has(String(l.style))));
    const meta: Record<string, { rate: number; wh: number }> = {};
    for (const g of snap.groups || []) for (const z of g.sizes || []) meta[`${g.style}|${g.color}|${z.size}`] = { rate: z.rate, wh: z.wh };
    return NextResponse.json({ ok: true, ...(await saveStockoutOrders(snap.date, lines, meta)) });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
