"use client";

// MARK 2026-12-22: 온라인결품 보고서 한 장(A4 가로) — /api/online-stockout/pdf가 이 화면을 인쇄. 메뉴·버튼 없음.
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import ProductThumb from "@/components/ProductThumb";

const num = (n: any) => (n == null || !Number.isFinite(Number(n)) ? "-" : Math.round(Number(n)).toLocaleString("ko-KR"));
const man = (n: any) => (n == null || !Number.isFinite(Number(n)) ? "-" : `${Math.round(Number(n) / 10000).toLocaleString("ko-KR")}만`);
const md = (d: string) => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "");
const DOW = ["일", "월", "화", "수", "목", "금", "토"];

function Shot() {
  const sp = useSearchParams();
  const date = sp.get("date") || "";
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch(`/api/online-stockout${date ? `?date=${date}` : ""}`).then((r) => r.json()).then((j) => (j.ok === false || j.empty ? setErr(j.error || "결과 없음") : setD(j))).catch((e) => setErr(String(e)));
  }, [date]);
  useEffect(() => {
    if (!d && !err) return;
    const x = setTimeout(() => document.body.setAttribute("data-shot-ready", err ? "error" : "1"), 400);
    return () => clearTimeout(x);
  }, [d, err]);
  if (err) return <div className="p-6 text-sm text-rose-700">{err}</div>;
  if (!d) return null;
  const s = d.summary, R = d.rules;
  const top = (d.groups || []).slice(0, 14);
  const stores = (d.byStore || []).slice(0, 16);
  return (
    <main id="shot" className="w-[1100px] bg-white p-1 text-slate-900" style={{ fontSize: 11 }}>
      <style>{`@page { size: A4 landscape; margin: 6mm } body { background: #fff !important }`}</style>
      <div className="flex items-end justify-between border-b-2 border-slate-900 pb-1.5">
        <div>
          <div className="text-[20px] font-black">온라인 결품 · 물류반품 지시</div>
          <div className="text-[11px] font-semibold text-slate-500">
            {md(d.date)}({DOW[new Date(`${d.date}T00:00:00Z`).getUTCDay()]}) · 매장 재고 {d.asOf?.stock} · 창고 가용 {d.asOf?.wh} · 판매 {md(d.asOf?.salesFrom)}~{md(d.asOf?.salesTo)}
          </div>
        </div>
        <div className="text-right text-[10px] font-semibold text-slate-500">
          기준: 온라인 하루 판매(7·14·28일 중 높은 값) × {R.horizon}일 &gt; 창고 가용 · 분할 = 주판매 {R.keepWeeks}주+{R.keepMin}장 남김 · 부진 = 4주 {R.slowMax}장 이하 전량
          <div className="font-black text-slate-700">GENERAL IDEA · MARK</div>
        </div>
      </div>

      <div className="mt-2 grid grid-cols-5 gap-2">
        {[
          ["결품 위험 SKU", `${num(s.riskSkus)}`, `지금 결품 ${num(s.stockoutSkus)} · ${num(s.riskColors)}개 품번·컬러`, "text-rose-600"],
          [`${R.horizon}일 예상 로스`, man(s.loss14), `지금 결품분 하루 ${man(s.lossDay)}`, "text-rose-600"],
          ["모자란 수량", `${num(s.deficit)}장`, `반품으로 채움 ${num(s.retRiskQty)}장`, ""],
          ["반품지시", `${num(s.retQty)}장`, `${num(s.retStores)}개 매장 · 분할 ${num(s.splitQty)} · 부진 ${num(s.slowQty)}`, ""],
          ["RT 먼저 검토", `${num(s.rtFirst)}건`, "다른 매장 0장 SKU", ""],
        ].map(([l, v, sub, tone]) => (
          <div key={l} className="rounded border border-slate-300 px-2.5 py-1.5">
            <div className="text-[10px] font-bold text-slate-500">{l}</div>
            <div className={`text-[20px] font-black leading-tight ${tone}`}>{v}</div>
            <div className="text-[10px] font-semibold text-slate-500">{sub}</div>
          </div>
        ))}
      </div>

      <div className="mt-2 flex gap-3">
        <div className="flex-1">
          <div className="mb-1 text-[12px] font-black">결품 위험 TOP {top.length} <span className="text-[10px] font-semibold text-slate-500">({R.horizon}일 예상 로스 큰 순 · 빨강 = 지금 결품, 노랑 = 버티는 일수)</span></div>
          <table className="w-full border-collapse text-[10.5px]">
            <thead><tr className="bg-slate-100 text-left text-[10px] text-slate-600"><th className="px-1 py-1">상품</th><th className="px-1">사이즈</th><th className="px-1 text-right">온라인/일</th><th className="px-1 text-right">창고</th><th className="px-1 text-right">매장</th><th className="px-1 text-right">모자람</th><th className="px-1 text-right">반품</th><th className="px-1 text-right">로스</th><th className="px-1">회수 매장</th></tr></thead>
            <tbody>
              {top.map((g: any) => (
                <tr key={`${g.style}|${g.color}`} className="border-b border-slate-200">
                  <td className="px-1 py-0.5"><div className="flex items-center gap-1.5"><ProductThumb styleCode={g.style} color={g.color} size={30} /><div><div className="font-black leading-tight">{g.style} {g.color}</div><div className="max-w-[150px] truncate text-[9.5px] text-slate-500">{g.name}</div></div></div></td>
                  <td className="px-1">{g.sizes.map((z: any) => <span key={z.size} className={`mr-0.5 inline-block rounded px-1 text-[9.5px] font-black ${z.status === "결품" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"}`}>{z.size}{z.status === "결품" ? "" : ` ${Math.round(z.cover)}일`}</span>)}</td>
                  <td className="px-1 text-right">{g.sizes.reduce((a: number, z: any) => a + z.rate, 0).toFixed(1)}</td>
                  <td className="px-1 text-right">{num(g.sizes.reduce((a: number, z: any) => a + Math.max(0, z.wh), 0))}</td>
                  <td className="px-1 text-right">{num(g.sizes.reduce((a: number, z: any) => a + z.storeStock, 0))}</td>
                  <td className="px-1 text-right font-black">{num(g.deficit)}</td>
                  <td className={`px-1 text-right font-black ${g.covered ? "text-emerald-700" : "text-rose-600"}`}>{num(g.ret)}</td>
                  <td className="px-1 text-right">{man(g.loss14)}</td>
                  <td className="max-w-[150px] truncate px-1 text-[9.5px]">{g.stores.join(", ") || "없음"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(d.groups || []).length > top.length && <div className="mt-0.5 text-[9.5px] text-slate-500">외 {(d.groups || []).length - top.length}개 품번·컬러 — 대시보드 재고CTRL › 온라인결품</div>}
        </div>
        <div className="w-[290px]">
          <div className="mb-1 text-[12px] font-black">매장별 반품</div>
          <table className="w-full border-collapse text-[10.5px]">
            <thead><tr className="bg-slate-100 text-left text-[10px] text-slate-600"><th className="px-1 py-1">매장</th><th className="px-1 text-right">줄</th><th className="px-1 text-right">분할</th><th className="px-1 text-right">부진</th><th className="px-1 text-right">합계</th></tr></thead>
            <tbody>
              {stores.map((x: any) => <tr key={x.code} className="border-b border-slate-200"><td className="px-1 py-0.5 font-bold">{x.short}</td><td className="px-1 text-right">{x.lines}</td><td className="px-1 text-right">{num(x.split)}</td><td className="px-1 text-right">{num(x.slow)}</td><td className="px-1 text-right font-black">{num(x.qty)}</td></tr>)}
              <tr className="bg-slate-50 font-black"><td className="px-1 py-0.5">합계</td><td className="px-1 text-right">{num((d.lines || []).length)}</td><td className="px-1 text-right">{num(s.splitQty)}</td><td className="px-1 text-right">{num(s.slowQty)}</td><td className="px-1 text-right">{num(s.retQty)}</td></tr>
            </tbody>
          </table>
          {(d.byStore || []).length > stores.length && <div className="mt-0.5 text-[9.5px] text-slate-500">외 {(d.byStore || []).length - stores.length}개 매장</div>}
          <div className="mt-2 rounded border border-slate-200 p-1.5 text-[9.5px] leading-snug text-slate-600">
            반품 업로드 엑셀 = 대시보드 재고CTRL › 온라인결품 › 반품지시. ERP 업로드 뒤 "확정 기록"을 누르면 성과(반품 뒤 14일 온라인 판매)에 들어가요.
            최근 {R.pingPongDays}일 RT로 받은 매장·이번 주 VMD 착장 상품(부진 회수)은 뺐어요.
          </div>
        </div>
      </div>
    </main>
  );
}

export default function Page() {
  return <Suspense fallback={null}><Shot /></Suspense>;
}
