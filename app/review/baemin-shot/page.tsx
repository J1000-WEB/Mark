"use client";

// MARK 2026-12-24 소천님: 15시 리뷰·전일 리뷰 텔레그램에 붙이는 "배민 한 장" — /api/review/png?baemin=1이 이 화면을 찍음.
// midday = 실시간 탭 배민 카드 그대로(오늘), daily = 매출탭 배민(그 날짜·이번달·오픈 이후) + 그날 잘 팔린 상품.
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import RealtimeBaeminCard from "@/components/RealtimeBaeminCard";
import { ItemList } from "@/components/BaeminSalesCard";

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const won = (n: number) => (n ? Math.round(n).toLocaleString() : "—");
const pct = (a: number, b: number) => (b > 0 && a ? `${((a / b) * 100).toFixed(1)}%` : "—");
const avg = (a: any) => (a?.rc > 0 ? Math.round(a.amt / a.rc).toLocaleString() : "—");
const short = (n: string) => String(n || "").replace(/플래그십/, "").replace(/점$/, "").trim();

function Daily({ s, it }: { s: any; it: any }) {
  const parent = (k: "day" | "month") => (s.stores || []).reduce((x: number, r: any) => x + (r.parent?.[k] || 0), 0);
  const cards: [string, any, string, number][] = [
    [`${md(s.asOf)}(${DOW[new Date(`${s.asOf}T00:00:00Z`).getUTCDay()]})`, s.total.day, "전일", parent("day")],
    [`${md(s.monthStart)}~${md(s.asOf)}`, s.total.month, "이번달", parent("month")],
    ["오픈 이후", s.total.all, "누계", 0],
  ];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2">
        {cards.map(([sub, a, label, p]) => (
          <div key={label} className="rounded-lg bg-teal-50 px-2.5 py-2">
            <div className="text-[10px] font-bold text-teal-700">{label} <span className="font-normal text-slate-500">{sub}</span></div>
            <div className="text-base font-black text-slate-900">{won(a.amt)}</div>
            <div className="text-[10px] text-slate-500">{a.qty}장 · {a.rc}건 · 객단가 {avg(a)}{p ? ` · 매장 중 ${pct(a.amt, p)}` : ""}</div>
          </div>
        ))}
      </div>
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="bg-slate-100 text-slate-600">
            <th className="px-2 py-1 text-left">매장</th>
            <th className="px-2 py-1 text-right">전일</th>
            <th className="px-2 py-1 text-right">건수</th>
            <th className="px-2 py-1 text-right">매장 중</th>
            <th className="px-2 py-1 text-right">이번달</th>
            <th className="px-2 py-1 text-right">매장 중(월)</th>
          </tr>
        </thead>
        <tbody>
          {(s.stores || []).map((r: any) => (
            <tr key={r.code || r.name} className="border-t border-slate-100">
              <td className="px-2 py-1 font-bold text-slate-800">{short(r.parentName)}</td>
              <td className="px-2 py-1 text-right">{won(r.day.amt)}</td>
              <td className="px-2 py-1 text-right">{r.day.rc || "—"}</td>
              <td className="px-2 py-1 text-right">{pct(r.day.amt, r.parent.day)}</td>
              <td className="px-2 py-1 text-right font-bold">{won(r.month.amt)}</td>
              <td className="px-2 py-1 text-right">{pct(r.month.amt, r.parent.month)}</td>
            </tr>
          ))}
          <tr className="border-t-2 border-slate-300 bg-amber-50 font-black">
            <td className="px-2 py-1">합계</td>
            <td className="px-2 py-1 text-right">{won(s.total.day.amt)}</td>
            <td className="px-2 py-1 text-right">{s.total.day.rc || "—"}</td>
            <td className="px-2 py-1 text-right">{pct(s.total.day.amt, parent("day"))}</td>
            <td className="px-2 py-1 text-right">{won(s.total.month.amt)}</td>
            <td className="px-2 py-1 text-right">{pct(s.total.month.amt, parent("month"))}</td>
          </tr>
        </tbody>
      </table>
      {it ? (
        <ItemList title="전일 잘 팔린 상품" sub={`${md(it.asOf)}`} items={it.day || []} total={it.dayTotal || { qty: 0, amt: 0 }} max={8} />
      ) : null}
    </div>
  );
}

function Shot() {
  const sp = useSearchParams();
  const kind = sp.get("kind") || "daily";
  const key = sp.get("key") || "";
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    (async () => {
      try {
        if (kind === "midday") {
          const j = await (await fetch("/api/realtime", { cache: "no-store" })).json();
          const b = j?.data?.baemin ?? j?.baemin;
          if (!b || !(b.totalQty || b.totalAmount)) throw new Error("오늘 배민 매출 없음");
          setD({ midday: b });
        } else {
          const q = key ? `&date=${key}` : "";
          const [s, it] = await Promise.all([
            fetch(`/api/sales-summary?baemin=1${q}`, { cache: "no-store" }).then((r) => r.json()),
            fetch(`/api/sales-summary?baemin=1&items=1${q}`, { cache: "no-store" }).then((r) => r.json()).catch(() => null),
          ]);
          if (!s?.ok || !s.stores?.length) throw new Error(s?.error || "배민 매출 없음");
          setD({ s, it: it?.ok ? it : null });
        }
      } catch (e: any) { setErr(String(e?.message || e)); }
    })();
  }, [kind, key]);
  useEffect(() => {
    if (!d && !err) return;
    const t = setTimeout(() => document.body.setAttribute("data-shot-ready", err ? "error" : "1"), err ? 300 : 3500); // 상품 사진(ProductThumb가 주소를 따로 받아옴) 들어올 시간
    return () => clearTimeout(t);
  }, [d, err]);
  const lab = key ? `${md(key)}(${DOW[new Date(`${key}T00:00:00Z`).getUTCDay()]})` : "";
  return (
    <main id="shot" className="w-[520px] bg-slate-50 p-3">
      {d?.midday ? (
        <RealtimeBaeminCard data={d.midday} />
      ) : (
        <div className="rounded-lg bg-white p-4 ring-1 ring-slate-200">
          <div className="mb-3 flex items-baseline justify-between">
            <h1 className="text-lg font-black text-slate-900">🛵 배민 · 전일 리뷰 {lab}</h1>
            <span className="text-[11px] font-bold text-slate-400">GENERAL IDEA · MARK</span>
          </div>
          {err ? <div className="text-sm text-rose-700">{err}</div> : d?.s ? <Daily s={d.s} it={d.it} /> : null}
        </div>
      )}
    </main>
  );
}

export default function Page() {
  return <Suspense fallback={null}><Shot /></Suspense>;
}
