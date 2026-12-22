"use client";
// MARK 2026-12-22 소천님: 출고·RT 제안이 실제로 나갔는지 — 계산한 날 제안 vs ERP 실적(출고현황·이동 지시 현황), 제안일~+2일.
import { useEffect, useState } from "react";

const num = (n: any) => (n == null || !Number.isFinite(Number(n)) ? "-" : Math.round(Number(n)).toLocaleString("ko-KR"));
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");
const md = (d: string) => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "");
const DOW = ["일", "월", "화", "수", "목", "금", "토"];

export default function ShipRtExecCard() {
  const [open, setOpen] = useState(false);
  const [d, setD] = useState<any>(null);
  const [err, setErr] = useState("");
  const [pick, setPick] = useState<string | null>(null);
  const [kind, setKind] = useState<"ship" | "rt">("ship");
  useEffect(() => {
    if (!open || d) return;
    fetch("/api/ship-rt?exec=1&days=10", { cache: "no-store" }).then((r) => r.json()).then((j) => (j.ok ? setD(j) : setErr(j.error || "불러오기 실패"))).catch((e) => setErr(String(e)));
  }, [open]);
  const day = d?.dates?.find((x: any) => x.date === pick) || d?.dates?.[0];
  const rows = day ? (kind === "ship" ? day.ship.rows : day.rt.rows).filter((r: any) => r.status !== "이행" && r.status !== "입고확정") : [];
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-black text-slate-900">✅ 이행 확인 — 제안한 출고·RT가 실제로 나갔나 <span className="text-[11px] font-semibold text-slate-400">ERP 출고현황·이동 지시 현황, 제안일~+{d?.lag ?? 2}일 · 하루 3번(9·12·18시) 갱신</span></h3>
        <button type="button" onClick={() => setOpen((v) => !v)} className="rounded-full border border-slate-200 px-3 py-1 text-xs font-black text-slate-600">{open ? "접기" : "펼치기"}</button>
      </div>
      {open && (
        <div className="mt-3">
          {err && <p className="text-xs font-bold text-rose-600">{err}</p>}
          {!d && !err && <p className="text-xs text-slate-400">불러오는 중…</p>}
          {d && !d.dates?.length && <p className="text-xs text-slate-500">{d.note}</p>}
          {d?.dates?.length > 0 && (
            <>
              <table className="w-full text-xs">
                <thead className="text-[11px] text-slate-500 [&_th]:whitespace-nowrap"><tr className="text-left"><th className="py-1.5 pr-2">제안일</th><th className="pr-2 text-right">출고 제안</th><th className="pr-2 text-right">실제 출고</th><th className="pr-2 text-right">이행률</th><th className="pr-2 text-right">RT 제안</th><th className="pr-2 text-right">ERP 지시</th><th className="pr-2 text-right">보냄</th><th className="text-right">지시율</th></tr></thead>
                <tbody>
                  {d.dates.map((x: any) => (
                    <tr key={x.date} onClick={() => setPick(x.date)} className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${day?.date === x.date ? "bg-slate-50 font-black" : ""}`}>
                      <td className="py-1.5 pr-2">{md(x.date)}({DOW[new Date(`${x.date}T00:00:00Z`).getUTCDay()]}){x.pending && <span className="ml-1 text-[10px] text-amber-600">진행중</span>}</td>
                      <td className="pr-2 text-right">{num(x.ship.qty)}장</td>
                      <td className="pr-2 text-right">{num(x.ship.done)}장</td>
                      <td className={`pr-2 text-right ${x.ship.qty && x.ship.done / x.ship.qty < 0.7 ? "text-rose-600" : "text-emerald-600"}`}>{pct(x.ship.done, x.ship.qty)}</td>
                      <td className="pr-2 text-right">{num(x.rt.qty)}장</td>
                      <td className="pr-2 text-right">{num(x.rt.ordered)}장</td>
                      <td className="pr-2 text-right">{num(x.rt.done)}장</td>
                      <td className={`text-right ${x.rt.qty && x.rt.ordered / x.rt.qty < 0.7 ? "text-rose-600" : "text-emerald-600"}`}>{pct(x.rt.ordered, x.rt.qty)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {day && (
                <div className="mt-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-black text-slate-700">{md(day.date)} 안 나간 것</span>
                    {(["ship", "rt"] as const).map((k) => <button key={k} type="button" onClick={() => setKind(k)} className={`rounded-full px-3 py-1 text-[11px] font-black ${kind === k ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{k === "ship" ? "출고" : "RT"}</button>)}
                    <span className="text-[11px] text-slate-400">{rows.length}줄</span>
                  </div>
                  <div className="mt-2 max-h-[360px] overflow-auto">
                    <table className="w-full text-[11px]">
                      <thead className="sticky top-0 bg-white text-slate-500"><tr className="text-left">{kind === "ship" ? <><th className="py-1 pr-2">매장</th><th className="pr-2">SKU</th><th className="pr-2 text-right">제안</th><th className="pr-2 text-right">실제</th><th>상태</th></> : <><th className="py-1 pr-2">보낼 → 받을</th><th className="pr-2">SKU</th><th className="pr-2 text-right">제안</th><th className="pr-2 text-right">ERP 지시</th><th className="pr-2 text-right">보냄</th><th>상태</th></>}</tr></thead>
                      <tbody>
                        {rows.slice(0, 300).map((r: any, i: number) => (
                          <tr key={i} className="border-t border-slate-100">
                            {kind === "ship" ? (
                              <><td className="py-1 pr-2">{r.name || r.code}</td><td className="pr-2 font-bold">{r.style} {r.color} {r.size}</td><td className="pr-2 text-right">{r.qty}</td><td className="pr-2 text-right">{r.done}</td><td className={r.status === "미이행" ? "text-rose-600" : "text-amber-600"}>{r.status}</td></>
                            ) : (
                              <><td className="py-1 pr-2">{r.from} → {r.to}</td><td className="pr-2 font-bold">{r.style} {r.color} {r.size}</td><td className="pr-2 text-right">{r.qty}</td><td className="pr-2 text-right">{r.ordered}</td><td className="pr-2 text-right">{r.done}</td><td className={r.status === "지시 안 됨" ? "text-rose-600" : "text-amber-600"}>{r.status}</td></>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}
