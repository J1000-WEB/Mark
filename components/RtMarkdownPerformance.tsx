"use client";
// MARK 2026-12-08 소천님: 재고CTRL 성과 = RT(기회로스 회수) + 점포 가격조정(조정 뒤 14일 판매) 같이.
//  위: 합계 카드(RT 분석을 돌리면 RT 숫자가 들어옴) / 가운데: RT 성과(RtRecoveryPanel) / 아래: 가격조정 성과(점포가격조정_이력).
import { useEffect, useMemo, useState } from "react";
import RtRecoveryPanel from "@/components/RtRecoveryPanel";
import ProductThumb from "@/components/ProductThumb";

const man = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "-" : `${Math.round(n / 10000).toLocaleString("ko-KR")}만`);
const num = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? "-" : Math.round(n).toLocaleString("ko-KR"));
const pct = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "-" : `${Math.round(v * 100)}%`);

function Card({ label, value, sub, tone = "" }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3">
      <div className="text-[11px] font-bold text-slate-500">{label}</div>
      <div className={`text-xl font-black ${tone}`}>{value}</div>
      {sub && <div className="text-[11px] font-semibold text-slate-400">{sub}</div>}
    </div>
  );
}

export default function RtMarkdownPerformance() {
  const [rt, setRt] = useState<{ from: string; to: string; summary: any } | null>(null);
  const [md, setMd] = useState<any>(null);
  const [mdErr, setMdErr] = useState("");
  const [mdOpen, setMdOpen] = useState(false);

  async function loadMd(from?: string, to?: string) {
    setMdErr("");
    try {
      const q = new URLSearchParams({ markdownPerf: "1", ...(from ? { from } : {}), ...(to ? { to } : {}) });
      const j = await fetch(`/api/ship-rt?${q}`, { cache: "no-store" }).then((r) => r.json());
      if (!j.ok) throw new Error(j.error || "가격조정 성과 계산 실패");
      setMd(j);
    } catch (e: any) { setMdErr(e?.message || "가격조정 성과 계산 실패"); }
  }
  useEffect(() => { loadMd(); loadOs(); }, []);
  // 2026-12-22 소천님: 온라인결품 물류반품(확정 기록분)도 성과에 같이 셈
  const [os, setOs] = useState<any>(null);
  async function loadOs(from?: string, to?: string) {
    const q = new URLSearchParams({ perf: "1", ...(from ? { from } : {}), ...(to ? { to } : {}) });
    const j = await fetch(`/api/online-stockout?${q}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
    setOs(j?.ok ? j : null);
  }
  // RT 분석 기간을 바꾸면 가격조정도 같은 기간(조정일 기준)으로
  useEffect(() => { if (rt) { loadMd(rt.from, rt.to); loadOs(rt.from, rt.to); } }, [rt?.from, rt?.to]);

  const s = md?.summary;
  const r = rt?.summary;
  const o = os?.summary;
  const combined = useMemo(() => {
    if (!r && !s && !o) return null;
    const sales = (r?.gainAmt || 0) + (s?.soldAmt || 0) + (o?.gainAmt || 0);
    const cost = (r?.forgoneAmt || 0) + (s?.discountCost || 0) + (o?.forgoneAmt || 0);
    return { sales, cost, net: sales - cost };
  }, [r, s, o]);

  return (
    <div className="space-y-4">
      <section className="rounded-3xl border border-slate-200 bg-slate-50 p-4">
        <h2 className="text-base font-black text-slate-900">📊 재고 액션 성과 = RT + 가격조정 + 온라인결품 반품 {rt ? <span className="text-xs font-semibold text-slate-500">({rt.from} ~ {rt.to} 지시·조정분)</span> : null}</h2>
        <p className="mt-1 text-[11px] font-semibold text-slate-500">
          RT = 안 옮겼으면 놓쳤을 매출을 얼마나 되찾았나(받은 매장 18일) · 가격조정 = RT로 옮길 데 없는 잔여상품을 그 매장에서 소화(조정 뒤 {md?.evalDays || 14}일).
          온라인결품 = 매장에서 창고로 돌린 재고로 온라인이 판 매출(반품 뒤 14일, 확정 기록분 — 온라인결품 탭).
          RT 숫자는 아래 RT 성과에서 "분석"을 누르면 들어와요.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
          <Card label="액션으로 만든 매출" value={combined ? man(combined.sales) : "-"} sub={`RT ${man(r?.gainAmt)} + 가격조정 ${man(s?.soldAmt)} + 온라인 회수 ${man(o?.gainAmt)}`} />
          <Card label="비용" value={combined ? man(combined.cost) : "-"} sub={`RT 포기 ${man(r?.forgoneAmt)} + 할인 ${man(s?.discountCost)} + 반품 매장 포기 ${man(o?.forgoneAmt)}`} tone="text-rose-600" />
          <Card label="순효과" value={combined ? man(combined.net) : "-"} tone={combined && combined.net >= 0 ? "text-emerald-600" : "text-rose-600"} />
          <Card label="RT 회수율 · 가격조정 소진율" value={`${pct(r?.recovery)} · ${pct(s?.sellThrough)}`} sub={`RT ${num(r?.rtQty)}장 · 가격조정 ${num(s?.soldQty)}/${num(s?.stock)}장 판매`} />
        </div>
      </section>

      <RtRecoveryPanel onResult={setRt} />

      <section className="rounded-3xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-black text-slate-900">🏷 점포 가격조정 성과</h2>
          <button type="button" onClick={() => setMdOpen((v) => !v)} className="rounded-full border border-slate-200 px-3 py-1 text-xs font-black text-slate-600">{mdOpen ? "접기" : "상세 보기"}</button>
        </div>
        {mdErr && <p className="mt-2 text-xs font-bold text-rose-600">{mdErr}</p>}
        {!md ? (
          <p className="mt-2 text-xs font-semibold text-slate-400">불러오는 중…</p>
        ) : !md.rows?.length ? (
          <p className="mt-2 text-xs font-semibold text-slate-500">아직 기록된 가격조정이 없어요. 출고·RT → 🔁 RT → "가격조정 제안"에서 ERP에 바꾼 것을 "가격조정 확정 기록"으로 남기면 여기서 성과가 나와요.</p>
        ) : (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-5">
              <Card label="조정 건수" value={`${num(s.lines)}건`} sub={s.inProgress ? `${s.inProgress}건 아직 ${md.evalDays}일 안 됨` : "모두 평가 끝"} />
              <Card label="조정 때 재고" value={`${num(s.stock)}장`} sub={`조정 전 가격으로 ${man(s.stockValueBefore)}`} />
              <Card label="팔린 장수 · 소진율" value={`${num(s.soldQty)}장`} sub={pct(s.sellThrough)} />
              <Card label="판매 매출" value={man(s.soldAmt)} />
              <Card label="할인 비용" value={man(s.discountCost)} sub="(조정 전 가격 − 실판매가) × 판매" tone="text-rose-600" />
            </div>
            {mdOpen && (
              <div className="mt-3 max-h-[480px] overflow-auto">
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-white">
                    <tr className="text-left text-[11px] text-slate-500">
                      <th className="py-1.5 pr-2">조정일</th><th className="pr-2">매장</th><th className="pr-2">상품</th><th className="pr-2 text-right">조정 전→후</th>
                      <th className="pr-2 text-right">재고</th><th className="pr-2 text-right">판매</th><th className="pr-2 text-right">소진율</th><th className="pr-2 text-right">매출</th><th className="text-right">할인비용</th>
                    </tr>
                  </thead>
                  <tbody>
                    {md.rows.map((x: any, i: number) => (
                      <tr key={i} className="border-t border-slate-100">
                        <td className="py-1.5 pr-2 whitespace-nowrap">{x.date.slice(5)}{!x.done && <span className="ml-1 text-[10px] text-amber-600">진행중</span>}</td>
                        <td className="pr-2 whitespace-nowrap">{x.storeName || x.storeCode}</td>
                        <td className="pr-2"><div className="flex items-center gap-1.5"><ProductThumb styleCode={x.style} color={x.color} size={32} /><span className="font-bold">{x.style} {x.color}</span></div></td>
                        <td className="pr-2 text-right whitespace-nowrap">{num(x.curPrice)}→<b>{num(x.newPrice)}</b></td>
                        <td className="pr-2 text-right">{x.stock}</td>
                        <td className="pr-2 text-right font-black">{x.soldQty}</td>
                        <td className={`pr-2 text-right ${x.sellThrough >= 0.5 ? "text-emerald-600" : x.sellThrough > 0 ? "" : "text-slate-400"}`}>{pct(x.sellThrough)}</td>
                        <td className="pr-2 text-right">{num(x.soldAmt)}</td>
                        <td className="text-right text-rose-600">{num(x.discountCost)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
