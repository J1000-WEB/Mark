"use client";

// MARK 2026-12-07 소천님: 출고 화면 아래 "📦 입고 알림"(기본 접힘) — 전일·금일 PIP 물류재고 비교로 입고된 스타일·컬러,
// 사은품 등 바로 낼 필요 없는 건 "출고X"로 빼기, 다음 날 물류재고가 빠지면(출고) 자동으로 빠짐.
import { useState } from "react";
import ProductThumb from "@/components/ProductThumb";

const md = (d: string) => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "");

export default function InboundAlertsCard() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");
  const [showDone, setShowDone] = useState(false);
  const load = () => {
    setLoading(true); setErr("");
    fetch("/api/inbound-alerts", { cache: "no-store" }).then((r) => r.json()).then((j) => (j.ok ? setData(j) : setErr(j.error || "못 불러왔어요"))).catch((e) => setErr(String(e))).finally(() => setLoading(false));
  };
  const toggle = () => { const n = !open; setOpen(n); if (n && !data) load(); };
  const act = async (style: string, color: string, action: "skip" | "undo") => {
    setData((d: any) => d && { ...d, items: action === "skip" ? d.items.filter((x: any) => !(x.style === style && x.color === color)) : d.items });
    await fetch("/api/inbound-alerts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ style, color, action }) }).catch(() => {});
    if (action === "undo") load();
  };
  const items: any[] = data?.items || [];
  return (
    <div className="rounded-3xl border border-slate-200 bg-white shadow-sm">
      <button type="button" onClick={toggle} className="flex w-full items-center gap-2 px-5 py-4 text-left">
        <span className="text-sm font-black">📦 입고 알림</span>
        {data && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-black text-indigo-700">출고 대기 {items.length}</span>}
        <span className="text-[11px] text-slate-400">전일·금일 PIP 물류재고 비교</span>
        <span className="ml-auto text-xs text-slate-400">{open ? "접기 ▲" : "펼치기 ▼"}</span>
      </button>
      {open && (
        <div className="border-t border-slate-100 px-5 pb-5 pt-3">
          {loading && <div className="text-sm text-slate-400">불러오는 중…</div>}
          {err && <div className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</div>}
          {data && (
            <>
              <p className="text-[11px] text-slate-400">
                PIP 물류재고 {md(data.prev)} → {md(data.latest)} 비교, {data.minIn}장 이상 늘어난 스타일·컬러. 다음 날 물류재고가 입고량의 30% 이상 빠지면 출고된 걸로 보고 자동으로 빠져요. 사은품 등 바로 안 낼 건 <b>출고X</b>.
                {data.availAt && ` 가용(오프) ${data.availAt} 기준.`}
              </p>
              {items.length === 0 ? (
                <div className="mt-3 text-sm text-slate-400">출고 대기 중인 입고가 없어요.</div>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr><th className="p-2 text-left">입고일</th><th className="p-2 text-left">상품</th><th className="p-2 text-left">컬러</th><th className="p-2 text-right">입고량</th><th className="p-2 text-right">물류재고</th><th className="p-2 text-right">가용(오프)</th><th className="p-2"></th></tr>
                    </thead>
                    <tbody>
                      {items.map((r) => (
                        <tr key={`${r.style}|${r.color}`} className="border-t border-slate-100">
                          <td className="p-2 font-bold text-slate-500">{md(r.inDate)}</td>
                          <td className="p-2"><div className="flex items-center gap-2"><ProductThumb styleCode={r.style} color={r.color} size={40} /><div><div className="font-black">{r.name || r.style}</div><div className="text-[11px] text-slate-400">{r.style}</div></div></div></td>
                          <td className="p-2 font-bold">{r.color}</td>
                          <td className="p-2 text-right font-black text-indigo-700">+{r.qty.toLocaleString("ko-KR")}</td>
                          <td className="p-2 text-right">{r.before.toLocaleString("ko-KR")} → <b>{(r.nowStock ?? r.after).toLocaleString("ko-KR")}</b></td>
                          <td className="p-2 text-right">{r.availOff != null ? r.availOff.toLocaleString("ko-KR") : "-"}</td>
                          <td className="p-2 text-right"><button type="button" onClick={() => act(r.style, r.color, "skip")} className="rounded-lg bg-slate-100 px-2.5 py-1 text-[11px] font-black text-slate-600 hover:bg-rose-50 hover:text-rose-600">출고X</button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {data.doneRecent?.length > 0 && (
                <div className="mt-3">
                  <button type="button" onClick={() => setShowDone(!showDone)} className="text-[11px] font-bold text-slate-400 underline">{showDone ? "최근 처리 내역 닫기" : `최근 처리 내역 ${data.doneRecent.length}건`}</button>
                  {showDone && (
                    <div className="mt-1 space-y-0.5 text-[11px] text-slate-500">
                      {data.doneRecent.map((r: any, i: number) => (
                        <div key={i} className="flex gap-2">
                          <span>{md(r.inDate)} {r.style} {r.color} +{r.qty}</span>
                          <span className={r.status === "출고X" ? "text-slate-400" : "text-emerald-600"}>{r.status}</span>
                          <span className="text-slate-300">{r.at}</span>
                          {r.status === "출고X" && <button type="button" onClick={() => act(r.style, r.color, "undo")} className="text-blue-500 underline">되돌리기</button>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
