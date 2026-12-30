// 2026-12-30 소천님: 매장 하나의 기간 매출 중 이월·당시즌 비중 + 스타일별 판매·재고 (읽기만, 분석용)
// GET /api/store-mix?code=52034&from=2026-10-01&to=2026-12-29[&name=운정]
import { NextResponse } from "next/server";
import { readArchivedSales, archivedSalesDates, archivedStockDates } from "@/lib/pipArchive";
import { readRtOrders } from "@/lib/rtOrders";
import { readMoves } from "@/lib/shipReturn";
import { readSalesSummaryRowsForReports } from "@/lib/dataBuilder";
import { readStoreStockSnapshot, readWarehouseStockSnapshot } from "@/lib/dataBuilder";
import { readStyleInfo } from "@/lib/weeklyTrend";
import { readProductRefs, buildRefMaps } from "@/lib/productRefs";
import { parseStyleCode, isCarryover, isSeasonAppropriateNow, SEASON_LABEL } from "@/lib/productCode";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const up = (v: any) => String(v ?? "").trim().toUpperCase();
function dates(from: string, to: string) {
  const out: string[] = [];
  for (let d = new Date(from + "T00:00:00Z"); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    if (sp.get("coverage")) { // 2026-12-30: 어느 기간 데이터가 저장돼 있는지
      const [sd, rt, out, rtn, sum, stk] = await Promise.all([
        archivedSalesDates(),
        readRtOrders("2020-01-01", "2030-12-31").catch((e) => ({ rows: [], coverFrom: "err " + e?.message, coverTo: "" } as any)),
        readMoves("출고", "2020-01-01", "2030-12-31").catch(() => ({ dates: [] } as any)),
        readMoves("반품", "2020-01-01", "2030-12-31").catch(() => ({ dates: [] } as any)),
        readSalesSummaryRowsForReports().catch(() => [] as any[]),
        archivedStockDates().catch(() => ({ weekly: [], daily: [] } as any)),
      ]);
      let gaps = 0;
      for (let i = 1; i < sd.length; i++) gaps += Math.round((Date.parse(sd[i]) - Date.parse(sd[i - 1])) / 864e5) - 1;
      const firstSale: Record<string, string> = {};
      for (const r of sum as any[]) if (Number(r.amount) > 0) { const k = `${r.channelCode || ""} ${r.storeName}`; if (!firstSale[k] || r.date < firstSale[k]) firstSale[k] = r.date; }
      const rtDates = (rt.rows as any[]).map((r) => r.date).filter(Boolean).sort();
      return NextResponse.json({ ok: true, sales: { from: sd[0], to: sd[sd.length - 1], days: sd.length, gaps }, rt: { coverFrom: rt.coverFrom, coverTo: rt.coverTo, first: rtDates[0], rows: rt.rows.length },
        out: { from: out.dates?.[0], to: out.dates?.[out.dates.length - 1], days: out.dates?.length }, rtn: { from: rtn.dates?.[0], to: rtn.dates?.[rtn.dates.length - 1], days: rtn.dates?.length }, firstSale, stockWeekly: { from: stk.weekly[0], to: stk.weekly[stk.weekly.length - 1], n: stk.weekly.length }, stockDaily: { from: stk.daily[0], to: stk.daily[stk.daily.length - 1], n: stk.daily.length } });
    }
    const code = String(sp.get("code") || "52034");
    const name = String(sp.get("name") || "운정");
    const from = String(sp.get("from") || "2026-10-01");
    const to = String(sp.get("to") || "2026-12-29");
    const focusFrom = String(sp.get("focus") || "2026-12-01");
    const ds = dates(from, to);
    const [sales, info, refs, stock, wh] = await Promise.all([
      readArchivedSales(ds, { maxGap: 400 }),
      readStyleInfo().catch(() => ({} as Record<string, string[]>)),
      readProductRefs().catch(() => [] as any[]),
      readStoreStockSnapshot().catch(() => ({ rows: [] as any[], meta: null })),
      readWarehouseStockSnapshot().catch(() => ({ rows: [] as any[], meta: null })),
    ]);
    const running = new Set<string>(buildRefMaps(refs as any).relaunch);
    for (const [st, v] of Object.entries(info)) {
      const main = up(v[7]);
      if (main && main !== st) { running.add(st); running.add(main); }
    }
    const today = new Date(to + "T12:00:00+09:00");
    const cls = (st: string, ref: Date) => {
      const p = parseStyleCode(st, ref.getFullYear());
      if (!p) return { tier: "기타", label: "기타" };
      if (p.isRunning || running.has(st)) return { tier: "러닝", label: "러닝" };
      if (!isCarryover(p, ref)) return { tier: "당시즌", label: `${String(p.year).slice(2)} ${SEASON_LABEL[p.season]}` };
      return { tier: isSeasonAppropriateNow(p.season, ref) ? "이월(계절맞음)" : "이월(계절밖)", label: `${String(p.year).slice(2)} ${SEASON_LABEL[p.season]}` };
    };
    const daily: Record<string, Record<string, number>> = {};
    const styles: Record<string, any> = {};
    const chain: Record<string, { qty: number; amt: number; stores: Set<string> }> = {};
    for (const r of sales.rows) {
      if (r.team !== "오프라인팀") continue;
      const st = up(r.styleCode);
      if (r.date >= focusFrom) {
        const c = chain[st] || (chain[st] = { qty: 0, amt: 0, stores: new Set() });
        c.qty += r.qty; c.amt += r.amount; if (r.qty > 0) c.stores.add(r.channelCode);
      }
      if (String(r.channelCode) !== code) continue;
      const k = cls(st, new Date(r.date + "T12:00:00+09:00"));
      const d = daily[r.date] || (daily[r.date] = {});
      d.total = (d.total || 0) + r.amount;
      d[k.tier] = (d[k.tier] || 0) + r.amount;
      d["q:" + k.tier] = (d["q:" + k.tier] || 0) + r.qty;
      if (r.date >= focusFrom) {
        const s = styles[st] || (styles[st] = { st, qty: 0, amt: 0, colors: {} as Record<string, number> });
        s.qty += r.qty; s.amt += r.amount;
        s.colors[up(r.colorCode)] = (s.colors[up(r.colorCode)] || 0) + r.qty;
      }
    }
    const storeStock: Record<string, { stock: number; colors: Set<string>; skus: number }> = {};
    let stockStore = "";
    for (const r of stock.rows as any[]) {
      if (!String(r.storeName || "").includes(name)) continue;
      stockStore = r.storeName;
      const st = up(r.styleCode);
      const s = storeStock[st] || (storeStock[st] = { stock: 0, colors: new Set(), skus: 0 });
      s.stock += Number(r.stock || 0);
      if (Number(r.stock) > 0) { s.colors.add(up(r.color)); s.skus++; }
    }
    const whBy: Record<string, number> = {};
    for (const r of wh.rows as any[]) whBy[up(r.styleCode)] = (whBy[up(r.styleCode)] || 0) + Number(r.offlineStock || 0);
    const all = new Set([...Object.keys(styles), ...Object.keys(storeStock).filter((k) => storeStock[k].stock !== 0)]);
    const out = [...all].map((st) => {
      const v = info[st] || [];
      const k = cls(st, today);
      const s = styles[st] || { qty: 0, amt: 0, colors: {} };
      const ss = storeStock[st];
      return {
        st, name: v[5] || "", cat: v[0] || "", gb: v[1] || "", item: v[2] || "", sex: v[4] || "", tier: k.tier, season: k.label,
        qty: s.qty, amt: s.amt, soldColors: Object.keys(s.colors).length,
        stock: ss?.stock || 0, stockColors: ss ? ss.colors.size : 0, stockSkus: ss?.skus || 0,
        wh: whBy[st] || 0, chainQty: chain[st]?.qty || 0, chainAmt: chain[st]?.amt || 0, chainStores: chain[st]?.stores.size || 0,
      };
    });
    return NextResponse.json({ ok: true, code, stockStore, stockAt: (stock as any).meta?.uploadedAt, foundDates: sales.foundDates.length, days: ds.length, daily, styles: out }, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
