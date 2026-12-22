"use client";
// MARK 2026-12-22 소천님: 매출탭 맨 아래 — 배달의민족 매출만 따로(위 표에선 원래 매장에 합쳐져 있음)
import { useEffect, useState } from "react";

type Agg = { amt: number; qty: number; rc: number };
type Store = { code: string; name: string; parentName: string; first: string; day: Agg; week: Agg; month: Agg; total: Agg; daily: Record<string, number>; parent: { day: number; week: number; month: number } };
type Resp = { ok: boolean; asOf: string; weekStart: string; monthStart: string; days: string[]; stores: Store[]; total: { day: Agg; week: Agg; month: Agg; all: Agg }; dailyTotal: { date: string; amt: number }[]; error?: string };

const won = (n: number) => (n ? Math.round(n).toLocaleString() : "—");
const pct = (a: number, b: number) => (b > 0 && a ? `${((a / b) * 100).toFixed(1)}%` : "—");
const avg = (a: Agg) => (a.rc > 0 ? Math.round(a.amt / a.rc).toLocaleString() : "—");
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const DOW = ["일", "월", "화", "수", "목", "금", "토"];

export default function BaeminSalesCard() {
  const [date, setDate] = useState("");
  const [data, setData] = useState<Resp | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [showDaily, setShowDaily] = useState(false);

  useEffect(() => {
    setLoading(true);
    setErr("");
    fetch(`/api/sales-summary?baemin=1${date ? `&date=${date}` : ""}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: Resp) => (j.ok ? setData(j) : setErr(j.error || "불러오기 실패")))
      .catch((e) => setErr(String(e)))
      .finally(() => setLoading(false));
  }, [date]);

  const parentSum = (k: "day" | "week" | "month") => (data?.stores || []).reduce((x, s) => x + s.parent[k], 0);

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="text-base font-black text-slate-900">🛵 배달의민족 매출</h3>
        <span className="text-xs text-slate-500">위 표에선 원래 매장(신사·한남·서울숲·현대아울렛 송도·스타필드 고양)에 합쳐져 있어요 · 여기는 배민만</span>
        <div className="ml-auto flex items-center gap-2 text-xs">
          <span className="text-slate-500">기준일</span>
          <input type="date" value={date || data?.asOf || ""} onChange={(e) => setDate(e.target.value)} className="rounded border border-slate-300 px-2 py-1" />
        </div>
      </div>
      {loading && !data ? <div className="py-6 text-center text-sm text-slate-400">불러오는 중…</div> : null}
      {err ? <div className="rounded bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</div> : null}
      {data && !data.stores.length ? (
        <div className="rounded bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">아직 매출탭에 들어온 배민 매출이 없어요. 개인 매출시트에 배민 줄이 생기면 다음 매출탭 갱신(4:00·9:20) 때 같이 들어와요.</div>
      ) : null}
      {data && data.stores.length ? (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
            {([
              ["어제", data.total.day, `${md(data.asOf)}(${DOW[new Date(`${data.asOf}T00:00:00Z`).getUTCDay()]})`, parentSum("day")],
              ["이번주", data.total.week, `${md(data.weekStart)}~${md(data.asOf)}`, parentSum("week")],
              ["이번달", data.total.month, `${md(data.monthStart)}~${md(data.asOf)}`, parentSum("month")],
              ["오픈 이후", data.total.all, "누계", 0],
            ] as const).map(([label, a, sub, p]) => (
              <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="text-[11px] font-bold text-slate-500">
                  {label} <span className="font-normal">{sub}</span>
                </div>
                <div className="text-lg font-black text-slate-900">{won(a.amt)}</div>
                <div className="text-[11px] text-slate-500">
                  {a.qty.toLocaleString()}장 · {a.rc.toLocaleString()}건 · 객단가 {avg(a)}
                  {p ? ` · 매장 매출의 ${pct(a.amt, p)}` : ""}
                </div>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-600">
                  <th className="px-2 py-1.5 text-left">배민 매장</th>
                  <th className="px-2 py-1.5 text-left">합쳐지는 매장</th>
                  <th className="px-2 py-1.5 text-right">어제</th>
                  <th className="px-2 py-1.5 text-right">이번주</th>
                  <th className="px-2 py-1.5 text-right">이번달</th>
                  <th className="px-2 py-1.5 text-right">건수(월)</th>
                  <th className="px-2 py-1.5 text-right">객단가(월)</th>
                  <th className="px-2 py-1.5 text-right">매장 중 배민(월)</th>
                  <th className="px-2 py-1.5 text-right">오픈 이후</th>
                </tr>
              </thead>
              <tbody>
                {data.stores.map((s) => (
                  <tr key={s.code || s.name} className="border-t border-slate-100">
                    <td className="px-2 py-1.5 font-bold text-slate-800">
                      {s.name} <span className="text-[10px] font-normal text-slate-400">{s.code}</span>
                    </td>
                    <td className="px-2 py-1.5 text-slate-500">{s.parentName}</td>
                    <td className="px-2 py-1.5 text-right">{won(s.day.amt)}</td>
                    <td className="px-2 py-1.5 text-right">{won(s.week.amt)}</td>
                    <td className="px-2 py-1.5 text-right font-bold">{won(s.month.amt)}</td>
                    <td className="px-2 py-1.5 text-right">{s.month.rc ? s.month.rc.toLocaleString() : "—"}</td>
                    <td className="px-2 py-1.5 text-right">{avg(s.month)}</td>
                    <td className="px-2 py-1.5 text-right">{pct(s.month.amt, s.parent.month)}</td>
                    <td className="px-2 py-1.5 text-right">
                      {won(s.total.amt)}
                      {s.first ? <span className="ml-1 text-[10px] text-slate-400">({md(s.first)}~)</span> : null}
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2 border-slate-300 bg-amber-50 font-black">
                  <td className="px-2 py-1.5" colSpan={2}>합계</td>
                  <td className="px-2 py-1.5 text-right">{won(data.total.day.amt)}</td>
                  <td className="px-2 py-1.5 text-right">{won(data.total.week.amt)}</td>
                  <td className="px-2 py-1.5 text-right">{won(data.total.month.amt)}</td>
                  <td className="px-2 py-1.5 text-right">{data.total.month.rc ? data.total.month.rc.toLocaleString() : "—"}</td>
                  <td className="px-2 py-1.5 text-right">{avg(data.total.month)}</td>
                  <td className="px-2 py-1.5 text-right">{pct(data.total.month.amt, parentSum("month"))}</td>
                  <td className="px-2 py-1.5 text-right">{won(data.total.all.amt)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <button onClick={() => setShowDaily((v) => !v)} className="mt-3 text-xs font-bold text-slate-600 underline">
            {showDaily ? "일별 접기" : "최근 14일 일별 보기"}
          </button>
          {showDaily ? (
            <div className="mt-2 overflow-x-auto">
              <table className="border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-600">
                    <th className="sticky left-0 bg-slate-100 px-2 py-1 text-left">매장</th>
                    {data.days.map((d) => (
                      <th key={d} className="px-2 py-1 text-right whitespace-nowrap">{md(d)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.stores.map((s) => (
                    <tr key={s.code || s.name} className="border-t border-slate-100">
                      <td className="sticky left-0 bg-white px-2 py-1 whitespace-nowrap">{s.parentName}</td>
                      {data.days.map((d) => (
                        <td key={d} className="px-2 py-1 text-right">{won(s.daily[d] || 0)}</td>
                      ))}
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-300 bg-amber-50 font-bold">
                    <td className="sticky left-0 bg-amber-50 px-2 py-1">합계</td>
                    {data.dailyTotal.map((x) => (
                      <td key={x.date} className="px-2 py-1 text-right">{won(x.amt)}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
