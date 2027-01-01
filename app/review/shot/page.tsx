"use client";

// MARK 2026-12-21: 텔레그램으로 보낼 리뷰 이미지용 화면 — 표만(메뉴·버튼·지난 목록 없이). /api/review/png가 이 화면을 찍음.
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { DailyTables, WeeklyTables, MiddayTables, PeriodTables } from "@/components/ReviewTables";

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

function Shot() {
  const sp = useSearchParams();
  const kind = sp.get("kind") || "daily";
  const key = sp.get("key") || "";
  const [rev, setRev] = useState<any>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    fetch(`/api/review?kind=${kind}&key=${key}`).then((r) => r.json()).then((j) => {
      if (j.ok && j.review) setRev(j.review); else setErr(j.error || "리뷰 없음");
    }).catch((e) => setErr(String(e)));
  }, [kind, key]);
  useEffect(() => {
    if (!rev && !err) return;
    // 표가 그려지고 사진이 다 들어온 뒤 신호
    const t = setTimeout(() => document.body.setAttribute("data-shot-ready", err ? "error" : "1"), kind === "monthly" || kind === "yearly" ? 6000 : 300);
    return () => clearTimeout(t);
  }, [rev, err]);
  const period = kind === "monthly" || kind === "yearly";
  const title = kind === "daily" ? "전일 리뷰" : kind === "midday" ? "15시 리뷰" : kind === "monthly" ? "월간 리뷰" : kind === "yearly" ? "연간 리뷰" : "주간 리뷰";
  const lab = period ? (kind === "monthly" ? `${key.slice(0, 4)}년 ${+key.slice(5, 7)}월` : `${key}년`) : key ? (kind !== "weekly" ? `${md(key)}(${DOW[new Date(`${key}T00:00:00Z`).getUTCDay()]})` : `${md(key)}~${md(addDays(key, 6))}`) : "";
  return (
    <main id="shot" className={`${period ? "w-[760px]" : "w-[520px]"} bg-slate-50 p-3`}>
      <div className="rounded-lg bg-white p-4 ring-1 ring-slate-200">
        <div className="flex items-baseline justify-between">
          <h1 className="text-lg font-black text-slate-900">{title} · {lab}{kind === "midday" && rev?.data?.asOf ? ` ${rev.data.asOf} 기준` : ""}</h1>
          <span className="text-[11px] font-bold text-slate-400">GENERAL IDEA · MARK</span>
        </div>
        {err && <div className="mt-3 text-sm text-rose-700">{err}</div>}
        {rev?.data ? (
          <div className="mt-3">{rev.data.kind === "monthly" || rev.data.kind === "yearly" ? <PeriodTables d={rev.data} /> : rev.data.kind === "weekly" ? <WeeklyTables d={rev.data} /> : rev.data.kind === "midday" ? <MiddayTables d={rev.data} /> : <DailyTables d={rev.data} />}</div>
        ) : rev ? (
          <div className="mt-3 whitespace-pre-line text-[13px] leading-6 text-slate-800">{String(rev.text || "").split("\n").slice(1).join("\n")}</div>
        ) : null}
      </div>
    </main>
  );
}

export default function Page() {
  return <Suspense fallback={null}><Shot /></Suspense>;
}
