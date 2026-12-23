import { NextResponse } from "next/server";
import { REALTIME_STORE_KEYS, normalizeWhitelistStoreKey } from "@/lib/salesStoreWhitelist";
import { buildBaeminSales, buildBaeminItems } from "@/lib/baeminSales";
import { buildStoreSalesSummary, readSalesSummarySnapshot, fixCopiedClosedDaysInSalesSummary } from "@/lib/dataBuilder";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

// MARK 2026-09-22: 일간 블록 날짜선택(date)과 커스텀 기간비교(rangeStart~rangeEnd) 쿼리
// 파라미터를 받습니다.
// MARK 2026-09-24: rangeStart/rangeEnd를 둘 다 안 보내면 이제 기본으로 "이번주 월요일~어제"
// 기간비교를 계산해서 내려줍니다(예전엔 기간비교 없음이 기본이었음). 사용자가 "기간비교
// 지우기"를 눌러서 진짜로 기간비교를 끄고 싶을 땐 noRange=1을 보냅니다.
export async function GET(req: Request) {
  try {
    const { searchParams } = new URL(req.url);
    // MARK 2026-12-22: 배달의민족 매출 따로(매출탭 맨 아래 카드) — ?baemin=1[&date=YYYY-MM-DD]
    if (searchParams.get("baemin") === "1") {
      if (searchParams.get("items") === "1") {
        return NextResponse.json(await buildBaeminItems(searchParams.get("date") || undefined), { headers: { "Cache-Control": "no-store, max-age=0" } });
      }
      return NextResponse.json(await buildBaeminSales(searchParams.get("date") || undefined), { headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    // MARK 2026-10-20: 점검용 — ?rawDate=YYYY-MM-DD 이면 그 날짜의 원본 스냅샷 행을 그대로 돌려줍니다(중복 확인용).
    // ?checkCopied=1 — 영수건수 1건 이하인데 금액이 바로 앞/뒤 날짜와 "정확히 같은" 행(다른 날 값이 복사된 것으로 의심)
    if (searchParams.get("checkCopied") === "1") {
      const { rows } = await readSalesSummarySnapshot();
      const byStore = new Map<string, any[]>();
      for (const r of rows) {
        if (!byStore.has(r.storeName)) byStore.set(r.storeName, []);
        byStore.get(r.storeName)!.push(r);
      }
      const hits: any[] = [];
      for (const [store, list] of byStore.entries()) {
        if (store.startsWith("오프라인_")) continue; // 위탁/면세는 원래 영수건수가 1로 들어와서 제외
        const m = new Map(list.map((r) => [r.date, r]));
        for (const r of list) {
          if (!(r.amount > 0) || r.receiptCount > 1) continue;
          const d = new Date(`${r.date}T00:00:00Z`);
          const prev = new Date(d.getTime() - 86400000).toISOString().slice(0, 10);
          const next = new Date(d.getTime() + 86400000).toISOString().slice(0, 10);
          const src = [m.get(next), m.get(prev)].find((x: any) => x && x.amount === r.amount && x.receiptCount > 1);
          if (src) hits.push({ store, channelCode: r.channelCode, date: r.date, amount: r.amount, qty: r.qty, receiptCount: r.receiptCount, sameAsDate: src.date, sameAsReceipt: src.receiptCount });
        }
      }
      hits.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      return NextResponse.json({ ok: true, count: hits.length, totalAmount: hits.reduce((s, h) => s + h.amount, 0), hits }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    // ?checkSuspicious=1 — 영수건수 1건 이하인데 금액이 100만원 이상인 행(수기 보정/복사 의심)을 날짜별로 모읍니다.
    if (searchParams.get("checkSuspicious") === "1") {
      const { rows } = await readSalesSummarySnapshot();
      const sus = rows.filter((r) => r.receiptCount <= 1 && r.amount >= 1_000_000);
      const byDate = new Map<string, any[]>();
      for (const r of sus) {
        if (!byDate.has(r.date)) byDate.set(r.date, []);
        byDate.get(r.date)!.push({ store: r.storeName, amount: r.amount, qty: r.qty, receiptCount: r.receiptCount });
      }
      return NextResponse.json({ ok: true, count: sus.length, dates: [...byDate.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([date, list]) => ({ date, stores: list.length, total: list.reduce((s, x) => s + x.amount, 0), list })) }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    // ?checkSameDays=1 — 매장별로 "연속된 두 날짜의 금액·수량·건수가 완전히 같은" 행(복사 붙여넣기 의심)을 찾습니다.
    if (searchParams.get("checkSameDays") === "1") {
      const { rows } = await readSalesSummarySnapshot();
      const byStore = new Map<string, any[]>();
      for (const r of rows) {
        if (!byStore.has(r.storeName)) byStore.set(r.storeName, []);
        byStore.get(r.storeName)!.push(r);
      }
      const hits: any[] = [];
      for (const [store, list] of byStore.entries()) {
        list.sort((a, b) => (a.date < b.date ? -1 : 1));
        for (let i = 1; i < list.length; i++) {
          const p = list[i - 1], c = list[i];
          if (c.amount > 0 && c.amount === p.amount && c.qty === p.qty && c.receiptCount === p.receiptCount) {
            hits.push({ store, dates: [p.date, c.date], amount: c.amount, qty: c.qty, receiptCount: c.receiptCount });
          }
        }
      }
      const byDatePair = new Map<string, number>();
      for (const h of hits) byDatePair.set(h.dates.join("~"), (byDatePair.get(h.dates.join("~")) || 0) + 1);
      return NextResponse.json({ ok: true, hitCount: hits.length, byDatePair: [...byDatePair.entries()].sort((a, b) => b[1] - a[1]), hits: hits.slice(0, 200) }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    // MARK 2026-11-11: 점검용 — ?exportDailyTotals=1 매출탭 점포(화이트리스트) 날짜별 합계 [날짜, 실적, 목표, 매장수] (예측 방식 검증용)
    if (searchParams.get("exportDailyTotals") === "1") {
      const data = await buildStoreSalesSummary({ noRange: true });
      const realtimeOnly = searchParams.get("realtimeOnly") === "1"; // 실시간 탭 대상 매장만(위탁·용인·폐점 제외)
      const keep = new Set(data.stores.map((s) => s.storeName).filter((n) => !realtimeOnly || REALTIME_STORE_KEYS.has(normalizeWhitelistStoreKey(n))));
      const { rows } = await readSalesSummarySnapshot();
      const m = new Map<string, [number, number, number]>();
      for (const r of rows) {
        if (!keep.has(r.storeName)) continue;
        const v = m.get(r.date) || [0, 0, 0];
        v[0] += r.amount; v[1] += r.target; if (r.amount) v[2] += 1;
        m.set(r.date, v);
      }
      const out = [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([d, v]) => [d, Math.round(v[0]), Math.round(v[1]), v[2]]);
      return NextResponse.json({ ok: true, asOfDate: data.asOfDate, rows: out }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    const rawDate = searchParams.get("rawDate");
    if (rawDate) {
      const { rows } = await readSalesSummarySnapshot();
      const dayRows = rows.filter((r) => r.date === rawDate);
      const keyCount = new Map<string, number>();
      for (const r of dayRows) keyCount.set(r.storeName, (keyCount.get(r.storeName) || 0) + 1);
      return NextResponse.json({
        ok: true,
        date: rawDate,
        rowCount: dayRows.length,
        duplicateStores: [...keyCount.entries()].filter(([, c]) => c > 1).map(([name, c]) => ({ name, count: c, rows: dayRows.filter((r) => r.storeName === name) })),
        totalAmount: dayRows.reduce((s, r) => s + r.amount, 0),
        distinctDateFormats: [...new Set(rows.map((r) => (/^\d{4}-\d{2}-\d{2}$/.test(r.date) ? "YYYY-MM-DD" : r.date)))].slice(0, 20),
      }, { headers: { "Cache-Control": "no-store, max-age=0" } });
    }
    const data = await buildStoreSalesSummary({
      dailyDate: searchParams.get("date") || undefined,
      rangeStart: searchParams.get("rangeStart") || undefined,
      rangeEnd: searchParams.get("rangeEnd") || undefined,
      noRange: searchParams.get("noRange") === "1",
    });
    return NextResponse.json({ ok: true, ...data }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error: any) {
    console.error("sales-summary GET failed:", error);
    return NextResponse.json({ ok: false, error: error?.message || "매출탭 계산 실패" }, { status: 500 });
  }
}

// MARK 2026-10-20: 휴점일 복사값 정정 — POST { action: "fixCopiedClosedDays", dryRun?: boolean }
export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.action !== "fixCopiedClosedDays") return NextResponse.json({ ok: false, error: "action이 올바르지 않습니다." }, { status: 400 });
    const result = await fixCopiedClosedDaysInSalesSummary({ dryRun: !!body.dryRun });
    return NextResponse.json(result);
  } catch (error: any) {
    console.error("sales-summary fix failed:", error);
    return NextResponse.json({ ok: false, error: error?.message || "정정 실패" }, { status: 500 });
  }
}
