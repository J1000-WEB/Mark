"use client";
// MARK 2026-12-22 소천님: 실시간 탭 맨 아래 — 오늘 배달의민족 매출 상세(위 매장 순위엔 원래 매장에 합쳐져 있음)
import ProductThumb from "@/components/ProductThumb";
import { fmtNum, won } from "@/lib/mark";

type Store = { storeName: string; parentName: string; qty: number; amount: number; returnQty: number; returnAmount: number; styles: number; parentTotal: number; receipts?: number | null };
type Item = { storeName: string; styleCode: string; productName: string; colorCode: string; colorName: string; size: string; qty: number; amount: number };
type Baemin = { totalQty: number; totalAmount: number; returnQty: number; stores: Store[]; items: Item[]; hourly?: { hour: string; amount: number; qty: number }[]; totalReceipts?: number | null; receiptsAt?: string | null };

const HOURS = ["11:00", "12:00", "13:00", "14:00", "15:00", "16:00", "17:00", "18:00", "19:00", "20:00", "21:00", "22:00"];
const short = (n: string) => n.replace(/플래그십/, "").replace(/점$/, "").trim();

function HourlyBars({ hourly, nowAmount }: { hourly: { hour: string; amount: number }[]; nowAmount: number }) {
  // 시간대별 누적 → 그 시간에 늘어난 금액
  const cum = new Map(hourly.map((h) => [h.hour, h.amount]));
  let prev = 0;
  const bars = HOURS.map((h) => {
    const c = cum.get(h);
    if (c == null) return { hour: h, add: null as number | null };
    const add = Math.max(0, c - prev);
    prev = c;
    return { hour: h, add };
  });
  const lastRec = hourly.length ? hourly[hourly.length - 1].amount : 0;
  const pending = Math.max(0, nowAmount - lastRec);
  const max = Math.max(1, ...bars.map((b) => b.add || 0), pending);
  return (
    <div>
      <div className="flex h-28 items-end gap-1.5">
        {bars.map((b) => (
          <div key={b.hour} className="flex flex-1 flex-col items-center justify-end gap-1">
            {b.add ? <span className="text-[9px] font-bold text-teal-700">{Math.round(b.add / 10000)}만</span> : null}
            <div
              className={`w-full rounded-t ${b.add ? "bg-teal-500" : "bg-slate-100"}`}
              style={{ height: b.add ? `${Math.max(6, (b.add / max) * 88)}px` : "4px" }}
              title={b.add != null ? `${b.hour}대 +${won(b.add)}` : `${b.hour} 기록 없음`}
            />
          </div>
        ))}
      </div>
      <div className="mt-1 flex gap-1.5">
        {HOURS.map((h) => (
          <div key={h} className="flex-1 text-center text-[10px] font-bold text-slate-400">{h.slice(0, 2)}</div>
        ))}
      </div>
      {pending > 0 ? <p className="mt-1 text-[11px] text-slate-400">마지막 정시 기록 뒤 +{won(pending)} (다음 정시에 반영)</p> : null}
    </div>
  );
}

export default function RealtimeBaeminCard({ data }: { data: Baemin | null | undefined }) {
  const b = data;
  const has = Boolean(b && (b.totalQty || b.totalAmount));
  const parentSum = (b?.stores || []).reduce((x, s) => x + s.parentTotal, 0);
  const maxStore = Math.max(1, ...(b?.stores || []).map((s) => s.amount));
  // 상품은 품번+컬러로 묶음(사이즈·매장은 아래 작은 글씨)
  const grouped = new Map<string, { styleCode: string; productName: string; colorCode: string; colorName: string; qty: number; amount: number; sizes: string[]; stores: Set<string> }>();
  for (const it of b?.items || []) {
    const k = `${it.styleCode}|${it.colorCode}`;
    const g = grouped.get(k) || { styleCode: it.styleCode, productName: it.productName, colorCode: it.colorCode, colorName: it.colorName, qty: 0, amount: 0, sizes: [], stores: new Set<string>() };
    g.qty += it.qty;
    g.amount += it.amount;
    if (it.size && it.qty) g.sizes.push(it.qty === 1 ? it.size : `${it.size}×${it.qty}`);
    g.stores.add(short(it.storeName));
    grouped.set(k, g);
  }
  const products = [...grouped.values()].sort((a, b2) => b2.amount - a.amount);

  return (
    <section className="overflow-hidden rounded-3xl border border-teal-100 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-teal-600 to-teal-500 px-5 py-4 text-white">
        <div>
          <p className="text-[11px] font-black tracking-widest text-teal-100">BAEMIN · 실시간</p>
          <h2 className="mt-0.5 text-lg font-black">🛵 배달의민족 오늘 매출</h2>
        </div>
        <div className="text-right">
          <p className="text-3xl font-black tabular-nums">{won(b?.totalAmount || 0)}</p>
          <p className="text-xs font-bold text-teal-100">
            {b?.totalReceipts != null ? `주문 ${fmtNum(b.totalReceipts)}건 · ` : ""}
            {fmtNum(b?.totalQty || 0)}개 판매{b?.returnQty ? ` · 반품 ${fmtNum(b.returnQty)}개` : ""}
          </p>
        </div>
      </div>

      {!has ? (
        <p className="px-5 py-8 text-center text-sm font-bold text-slate-400">아직 오늘 배민 매출이 없어요 · ERP에 들어오면 10분 안에 여기 떠요</p>
      ) : (
        <div className="space-y-5 p-5">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <div className="rounded-2xl bg-teal-50 p-3">
              <p className="text-[11px] font-bold text-teal-700">주문 건수</p>
              <p className="mt-1 text-xl font-black text-slate-900">{b!.totalReceipts != null ? `${fmtNum(b!.totalReceipts)}건` : "—"}</p>
              <p className="text-[10px] text-slate-400">{b!.stores.length}개 매장{b!.receiptsAt ? ` · ${new Date(b!.receiptsAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })} 기준` : ""}</p>
            </div>
            <div className="rounded-2xl bg-teal-50 p-3">
              <p className="text-[11px] font-bold text-teal-700">판매 상품</p>
              <p className="mt-1 text-xl font-black text-slate-900">{products.length}종</p>
            </div>
            <div className="rounded-2xl bg-teal-50 p-3">
              <p className="text-[11px] font-bold text-teal-700">{b!.totalReceipts ? "객단가" : "개당 평균"}</p>
              <p className="mt-1 text-xl font-black text-slate-900">
                {b!.totalReceipts ? won(Math.round(b!.totalAmount / b!.totalReceipts)) : b!.totalQty > 0 ? won(Math.round(b!.totalAmount / b!.totalQty)) : "—"}
              </p>
            </div>
            <div className="rounded-2xl bg-teal-50 p-3">
              <p className="text-[11px] font-bold text-teal-700">그 매장들 매출 중 배민</p>
              <p className="mt-1 text-xl font-black text-slate-900">{parentSum > 0 ? `${((b!.totalAmount / parentSum) * 100).toFixed(1)}%` : "—"}</p>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <div>
              <p className="mb-2 text-xs font-black text-slate-500">매장별</p>
              <div className="space-y-2.5">
                {b!.stores.map((s) => (
                  <div key={s.storeName}>
                    <div className="flex items-baseline justify-between text-sm">
                      <span className="font-black text-slate-800">{short(s.parentName)}</span>
                      <span className="font-black tabular-nums text-slate-900">
                        {won(s.amount)} <span className="text-xs font-bold text-slate-400">· {s.receipts != null ? `${fmtNum(s.receipts)}건 · ` : ""}{fmtNum(s.qty)}개</span>
                      </span>
                    </div>
                    <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-100">
                      <div className="h-full rounded-full bg-teal-500" style={{ width: `${Math.max(3, (s.amount / maxStore) * 100)}%` }} />
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      매장 오늘 {won(s.parentTotal)} 중 {s.parentTotal > 0 ? `${((s.amount / s.parentTotal) * 100).toFixed(1)}%` : "—"}
                      {s.returnQty ? ` · 반품 ${s.returnQty}개` : ""}
                    </p>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-xs font-black text-slate-500">시간대별 (정시 기록 기준)</p>
              <HourlyBars hourly={b!.hourly || []} nowAmount={b!.totalAmount} />
            </div>
          </div>

          <div>
            <p className="mb-2 text-xs font-black text-slate-500">팔린 상품</p>
            <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {products.map((p) => (
                <div key={`${p.styleCode}|${p.colorCode}`} className={`flex items-center gap-3 rounded-2xl border p-2.5 ${p.qty < 0 ? "border-rose-100 bg-rose-50/40" : "border-slate-100"}`}>
                  <ProductThumb styleCode={p.styleCode} color={p.colorCode} size={56} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-black text-slate-900">{p.productName || p.styleCode}</p>
                    <p className="truncate text-[11px] font-bold text-slate-400">
                      {p.styleCode} · {p.colorName || p.colorCode}
                      {p.sizes.length ? ` · ${p.sizes.join(", ")}` : ""}
                    </p>
                    <p className="truncate text-[11px] text-teal-700">{[...p.stores].join(" · ")}</p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-black tabular-nums text-slate-900">{won(p.amount)}</p>
                    <p className={`text-[11px] font-bold ${p.qty < 0 ? "text-rose-600" : "text-slate-400"}`}>{p.qty < 0 ? `반품 ${-p.qty}개` : `${p.qty}개`}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <p className="text-[11px] text-slate-400">위 "매장별 오늘 매출 순위"·KPI에는 원래 매장에 합쳐져 있어요 · 이번달·오픈 이후 누계는 매출탭 맨 아래 배민 카드</p>
        </div>
      )}
    </section>
  );
}
