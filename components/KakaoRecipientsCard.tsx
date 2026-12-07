"use client";

// MARK 2026-12-07 소천님: 카톡 리뷰 받는 사람(팀장님 등) — 연결 링크 복사, 받을 알림 고르기, 시험 발송, 빼기
import { useEffect, useState } from "react";

const KINDS: [string, string][] = [["daily", "일간"], ["midday", "15시"], ["weekly", "주간"], ["digest", "아침 점검"]];

export default function KakaoRecipientsCard() {
  const [list, setList] = useState<any[]>([]);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState("");
  const load = () => fetch("/api/kakao/recipients", { cache: "no-store" }).then((r) => r.json()).then((j) => j.ok && setList(j.recipients || [])).catch(() => {});
  useEffect(() => { load(); }, []);
  const post = async (body: any, done: string) => {
    const j = await fetch("/api/kakao/recipients", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null);
    setMsg(j?.ok ? done + (j.result?.[0] && !j.result[0].ok ? ` (실패: ${j.result[0].error})` : "") : `실패: ${j?.error || ""}`);
    load();
  };
  const link = (n: string) => `${location.origin}/api/kakao/login?r=${encodeURIComponent(n)}`;
  const copy = async (n: string) => { try { await navigator.clipboard.writeText(link(n)); setMsg(`${n}님 연결 링크를 복사했어요 — 카톡으로 보내서 그분 폰에서 열게 해주세요.`); } catch { setMsg(link(n)); } };
  return (
    <div className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <div className="text-sm font-black text-slate-700">📮 카톡 리뷰 받는 사람</div>
      <p className="mt-0.5 text-[11px] text-slate-400">받는 분이 연결 링크를 자기 폰에서 열고 카카오 로그인하면, 그분 &quot;나와의 채팅&quot;으로 같은 리뷰가 가요. (카카오 개발자 앱에 팀원으로 등록돼 있어야 해요)</p>
      <div className="mt-2 divide-y divide-slate-100">
        {list.map((r) => {
          const kinds = String(r.kinds || "").split(/[,\s]+/);
          return (
            <div key={r.name} className="py-2 text-[13px]">
              <div className="flex flex-wrap items-center gap-2">
                <b>{r.name}</b>
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.connected ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-400"}`}>{r.connected ? `연결됨 (~${r.refreshUntil})` : "연결 전"}</span>
                <div className="ml-auto flex gap-1">
                  <button onClick={() => copy(r.name)} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold">링크 복사</button>
                  {r.connected && <button onClick={() => post({ name: r.name, test: `[MARK] ${r.name}님 시험 메시지예요.` }, "시험 메시지를 보냈어요.")} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold">시험</button>}
                  <button onClick={() => confirm(`${r.name}님을 뺄까요?`) && post({ name: r.name, remove: true }, "뺐어요.")} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-rose-500">빼기</button>
                </div>
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                {KINDS.map(([k, lab]) => {
                  const on = kinds.includes(k) || kinds.includes("all");
                  return (
                    <button key={k} onClick={() => post({ name: r.name, kinds: (on ? kinds.filter((x) => x !== k && x !== "all") : [...kinds.filter((x) => x && x !== "all"), k]).join(",") }, "받을 알림을 바꿨어요.")}
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${on ? "bg-blue-600 text-white" : "bg-white text-slate-400 ring-1 ring-slate-200"}`}>{lab}</button>
                  );
                })}
              </div>
              {r.last && <div className="mt-0.5 text-[10px] text-slate-400">마지막: {r.last}</div>}
            </div>
          );
        })}
      </div>
      <div className="mt-2 flex gap-2">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="받는 분 이름 (예: 팀장님)" className="flex-1 rounded-lg px-2 py-1 text-sm ring-1 ring-slate-200" />
        <button disabled={!name.trim()} onClick={() => { copy(name.trim()); setName(""); }} className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-black text-white disabled:opacity-40">연결 링크 만들기</button>
      </div>
      {msg && <div className="mt-2 break-all text-[11px] text-slate-500">{msg}</div>}
    </div>
  );
}
