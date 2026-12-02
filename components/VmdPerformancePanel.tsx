"use client";

// MARK 2026-12-02 소천님: VMD 성과 — 저장된 착장을 주차별로, 지시 주 · 다음 주 · 다다음 주 판매 비교
//  (지시하면 다음 주부터 매장에 반영되니 지시 주를 기준으로 +1·+2주가 얼마나 늘었는지)
import { useEffect, useState } from "react";
import ProductThumb from "@/components/ProductThumb";

type Wk = { start: string; rel: number; days: number };
type Row = { slot: string; style: string; color: string; colorName?: string; name?: string; byWeek: { qty: number; amount: number }[] };

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
function weekLabel(monday: string) {
  const thu = addDays(monday, 3);
  return `${+thu.slice(5, 7)}월 ${Math.ceil(+thu.slice(8, 10) / 7)}주차`;
}
const num = (n: number) => Math.round(n || 0).toLocaleString("ko-KR");
const slotRank = (k: string) => {
  const kind = k.replace(/\d+$/, "");
  return ({ M: 0, 메인: 0, S: 100, 서브: 100, 여MQ: 200, 남MQ: 300 }[kind] ?? 999) + (parseInt(k.replace(/\D/g, ""), 10) || 0);
};
const slotTag = (k: string) => {
  const kind = k.replace(/\d+$/, "");
  return kind === "M" || kind === "메인" ? "bg-blue-600" : kind === "여MQ" ? "bg-pink-600" : kind === "남MQ" ? "bg-teal-600" : "bg-slate-700";
};
const REL = ["지시 주", "다음 주", "다다음 주"];

function Change({ base, v, days }: { base: number; v: number; days: number }) {
  if (!days) return <span className="text-slate-300">—</span>;
  if (!base) return v ? <span className="font-bold text-emerald-600">신규</span> : <span className="text-slate-300">0</span>;
  const p = (v / base - 1) * 100;
  return <span className={`font-bold ${p >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{p >= 0 ? "+" : ""}{Math.round(p)}%</span>;
}

export default function VmdPerformancePanel() {
  const [list, setList] = useState<{ week: string; savedAt: string; count: number }[] | null>(null);
  const [week, setWeek] = useState("");
  const [data, setData] = useState<{ weeks: Wk[]; items: Row[]; memo: string } | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [mode, setMode] = useState<"qty" | "amount">("qty");

  useEffect(() => {
    fetch("/api/vmd-outfit?list=1", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        const items = j.ok ? j.items : [];
        setList(items);
        if (items[0]) setWeek(items[0].week);
      })
      .catch(() => setList([]));
  }, []);

  useEffect(() => {
    if (!week) return;
    let alive = true;
    setLoading(true);
    setErr("");
    fetch(`/api/vmd-outfit?perf=${week}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        if (!j.ok) throw new Error(j.error);
        setData(j);
      })
      .catch((e) => alive && setErr(String(e?.message || e)))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [week]);

  const v = (x: { qty: number; amount: number }) => (mode === "qty" ? x.qty : x.amount);
  const fmt = (n: number) => (mode === "qty" ? `${num(n)}장` : n >= 1e4 ? `${num(n / 1e4)}만` : num(n));
  const weeks = data?.weeks || [];
  const items = data?.items || [];
  const slots = [...new Set(items.map((i) => i.slot))].sort((a, b) => slotRank(a) - slotRank(b));
  const sumOf = (rows: Row[]) => weeks.map((_, wi) => rows.reduce((a, r) => ({ qty: a.qty + r.byWeek[wi].qty, amount: a.amount + r.byWeek[wi].amount }), { qty: 0, amount: 0 }));
  const total = sumOf(items);

  if (list && !list.length)
    return <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">아직 저장된 착장이 없어요. 착장 탭에서 주차를 골라 저장하면 여기서 성과를 볼 수 있어요.</div>;

  return (
    <div className="mt-4 space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <div className="text-xs font-bold text-slate-400">VMD 착장 성과</div>
          <h1 className="text-2xl font-black text-slate-900">{week ? `${weekLabel(week)} 착장 (${md(week)}~${md(addDays(week, 6))})` : "불러오는 중…"}</h1>
        </div>
        <div className="ml-auto flex gap-1">
          {(["qty", "amount"] as const).map((m) => (
            <button key={m} type="button" onClick={() => setMode(m)} className={`rounded-full px-3 py-1 text-xs font-black ${mode === m ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>
              {m === "qty" ? "수량" : "금액"}
            </button>
          ))}
        </div>
      </div>
      {list && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-slate-400">저장된 착장</span>
          {list.map((h) => (
            <button key={h.week} type="button" onClick={() => setWeek(h.week)} className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${h.week === week ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>
              {weekLabel(h.week)} · {h.count}개
            </button>
          ))}
        </div>
      )}
      <div className="text-[11px] text-slate-400">
        지시하면 다음 주부터 매장에 반영돼서, <b>지시 주</b>를 기준으로 <b>다음 주·다다음 주</b> 판매가 얼마나 변했는지 봐요 · 오프라인(위탁·면세 포함, 매장주문 제외) · 품번+컬러
      </div>
      {err && <div className="text-sm font-bold text-rose-600">{err}</div>}
      {loading && <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-400">판매 불러오는 중… (30초쯤)</div>}

      {!loading && data && (
        <>
          {/* 요약 카드 */}
          <div className="grid gap-3 sm:grid-cols-3">
            {weeks.map((w, wi) => (
              <div key={w.start} className={`rounded-2xl border bg-white p-4 shadow-sm ${wi === 0 ? "border-slate-200" : "border-blue-200"}`}>
                <div className="text-xs font-bold text-slate-500">
                  {REL[wi] || `+${w.rel}주`} <span className="font-normal text-slate-400">{md(w.start)}~{md(addDays(w.start, 6))}</span>
                </div>
                {w.days ? (
                  <>
                    <div className="mt-1 text-2xl font-black tabular-nums">{fmt(v(total[wi]))}</div>
                    <div className="text-xs">
                      {wi > 0 ? (
                        <>
                          지시 주 대비 <Change base={v(total[0])} v={v(total[wi])} days={w.days} />
                        </>
                      ) : (
                        <span className="text-slate-400">기준</span>
                      )}
                      {w.days < 7 && <span className="ml-1 text-amber-600">({w.days}일치, 진행 중)</span>}
                    </div>
                  </>
                ) : (
                  <div className="mt-1 text-sm text-slate-400">아직 지나지 않은 주예요</div>
                )}
              </div>
            ))}
          </div>

          {/* 상세 표 */}
          <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500">
                <tr>
                  <th className="px-2 py-2 text-left font-black">착장</th>
                  <th className="px-2 py-2 text-left font-black">상품</th>
                  {weeks.map((w, wi) => (
                    <th key={w.start} className={`px-2 py-2 text-right font-black ${wi === 0 ? "" : "bg-blue-50/60"}`}>
                      {REL[wi]}
                      <div className="font-normal text-slate-400">
                        {md(w.start)}
                        {w.days && w.days < 7 ? ` · ${w.days}일` : ""}
                      </div>
                    </th>
                  ))}
                  {weeks.slice(1).map((w, i) => (
                    <th key={`c${w.start}`} className="px-2 py-2 text-right font-black">
                      {REL[i + 1]} 증감
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {slots.map((slot) => {
                  const rows = items.filter((i) => i.slot === slot);
                  const sum = sumOf(rows);
                  return [
                    ...rows.map((r, k) => (
                      <tr key={`${slot}${r.style}${r.color}`} className="border-t border-slate-100">
                        {k === 0 && (
                          <td rowSpan={rows.length + 1} className="px-2 py-2 align-top">
                            <span className={`rounded-lg px-2 py-0.5 font-black text-white ${slotTag(slot)}`}>{slot}</span>
                          </td>
                        )}
                        <td className="px-2 py-1.5">
                          <div className="flex items-center gap-2">
                            <ProductThumb styleCode={r.style} color={r.color} size={72} />
                            <div className="min-w-0">
                              <div className="whitespace-nowrap font-black">
                                {r.style} <span className="text-slate-500">{r.color}</span> <span className="font-normal text-slate-400">{r.colorName}</span>
                              </div>
                              <div className="truncate text-slate-400">{r.name}</div>
                            </div>
                          </div>
                        </td>
                        {r.byWeek.map((x, wi) => (
                          <td key={wi} className={`px-2 py-1.5 text-right tabular-nums ${wi === 0 ? "" : "bg-blue-50/40"}`}>
                            {weeks[wi].days ? fmt(v(x)) : <span className="text-slate-300">—</span>}
                          </td>
                        ))}
                        {r.byWeek.slice(1).map((x, i) => (
                          <td key={`c${i}`} className="px-2 py-1.5 text-right tabular-nums">
                            <Change base={v(r.byWeek[0])} v={v(x)} days={weeks[i + 1].days} />
                          </td>
                        ))}
                      </tr>
                    )),
                    <tr key={`${slot}-sum`} className="border-t border-slate-200 bg-slate-50 font-black">
                      <td className="px-2 py-1.5 text-slate-500">{slot} 합계</td>
                      {sum.map((x, wi) => (
                        <td key={wi} className="px-2 py-1.5 text-right tabular-nums">
                          {weeks[wi].days ? fmt(v(x)) : "—"}
                        </td>
                      ))}
                      {sum.slice(1).map((x, i) => (
                        <td key={`c${i}`} className="px-2 py-1.5 text-right tabular-nums">
                          <Change base={v(sum[0])} v={v(x)} days={weeks[i + 1].days} />
                        </td>
                      ))}
                    </tr>,
                  ];
                })}
                <tr className="border-t-2 border-slate-300 bg-slate-100 font-black">
                  <td className="px-2 py-2" colSpan={2}>
                    전체 착장 합계
                  </td>
                  {total.map((x, wi) => (
                    <td key={wi} className="px-2 py-2 text-right tabular-nums">
                      {weeks[wi].days ? fmt(v(x)) : "—"}
                    </td>
                  ))}
                  {total.slice(1).map((x, i) => (
                    <td key={`c${i}`} className="px-2 py-2 text-right tabular-nums">
                      <Change base={v(total[0])} v={v(x)} days={weeks[i + 1].days} />
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          {data.memo && <div className="rounded-xl bg-white p-3 text-xs text-slate-600 ring-1 ring-slate-200">📝 {data.memo}</div>}
        </>
      )}
    </div>
  );
}
