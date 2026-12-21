"use client";

// 2026-12-17 소천님: 판매전체상(캘린더)에 기획생산팀 입고 스케줄 줄 + 구글캘린더 설정 카드.
import { useState } from "react";
import ProductThumb from "@/components/ProductThumb";

export type IntakeEvent = {
  date: string; season: string; grp: "main" | "re"; ord: string; style: string; prod: string; vendor: string; qty: number;
  kind: "done" | "future" | "rem" | "due" | "late"; note?: string; colors: { cc: string; color: string; qty: number }[];
};

const KIND: Record<string, { label: string; cls: string }> = {
  done: { label: "입고완료", cls: "bg-emerald-100 text-emerald-800" },
  future: { label: "입고예정", cls: "bg-amber-100 text-amber-800" },
  rem: { label: "잔량 예정", cls: "border border-dashed border-amber-400 bg-white text-amber-700" },
  due: { label: "예정(납기)", cls: "bg-sky-100 text-sky-800" },
  late: { label: "납기 지남", cls: "bg-rose-100 text-rose-700" },
};
const fmt = (n: number) => Math.round(n).toLocaleString("ko-KR");
const ymdOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function sumBy(list: IntakeEvent[]) {
  const s = { done: 0, plan: 0, late: 0 };
  for (const e of list) {
    if (e.kind === "done") s.done += e.qty;
    else if (e.kind === "late") s.late += e.qty;
    else s.plan += e.qty;
  }
  return s;
}

/** 입고 한 줄(메인 또는 리오더) — 날짜 칸마다 완료/예정/지연 수량, 누르면 아래 상세 */
export function IntakeRow({
  label, sub, tone, days, dayWidth, timelineWidth, byDate, selected, onSelect,
}: {
  label: string; sub: string; tone: "main" | "re"; days: Date[]; dayWidth: number; timelineWidth: number;
  byDate: Map<string, IntakeEvent[]>; selected: string; onSelect: (key: string) => void;
}) {
  const total = days.reduce((s, d) => s + (byDate.get(ymdOf(d)) || []).length, 0);
  const head = tone === "main" ? "bg-teal-50 text-teal-800" : "bg-fuchsia-50 text-fuchsia-800";
  return (
    <div className={`flex border-b border-slate-100 ${tone === "main" ? "bg-teal-50/30" : "bg-fuchsia-50/30"}`}>
      <div className={`sticky left-0 z-20 flex w-36 shrink-0 items-center border-r border-slate-200 p-3 ${head}`}>
        <div>
          <p className="text-sm font-black">{label}</p>
          <p className="mt-0.5 text-[10px] font-bold opacity-70">{sub} · {total}건</p>
        </div>
      </div>
      <div className="grid" style={{ gridTemplateColumns: `repeat(${days.length}, ${dayWidth}px)`, width: `${timelineWidth}px` }}>
        {days.map((day) => {
          const key = ymdOf(day);
          const list = byDate.get(key) || [];
          const s = sumBy(list);
          const selKey = `${tone}|${key}`;
          const isSel = selected === selKey;
          const tip = list.slice(0, 12).map((e) => `${KIND[e.kind].label} ${e.season} ${e.ord} ${e.style} ${e.prod} ${fmt(e.qty)}장`).join("\n") + (list.length > 12 ? `\n… 외 ${list.length - 12}건` : "");
          return (
            <button
              type="button"
              key={`${tone}-${key}`}
              disabled={!list.length}
              onClick={() => onSelect(isSel ? "" : selKey)}
              title={list.length ? tip : "입고 일정 없음"}
              className={`min-h-[44px] border-r border-slate-100 px-1.5 py-1 text-left ${day.getDay() === 0 || day.getDay() === 6 ? "bg-slate-50/70" : ""} ${list.length ? "cursor-pointer hover:bg-white" : ""} ${isSel ? "ring-2 ring-inset ring-slate-900" : ""}`}
            >
              {list.length ? (
                <div className="space-y-0.5 text-[10px] font-black leading-4">
                  <p className="text-slate-500">{list.length}스타일</p>
                  {s.done ? <p className="truncate rounded bg-emerald-100 px-1 text-emerald-800">✓ {fmt(s.done)}</p> : null}
                  {s.plan ? <p className="truncate rounded bg-amber-100 px-1 text-amber-800">◷ {fmt(s.plan)}</p> : null}
                  {s.late ? <p className="truncate rounded bg-rose-100 px-1 text-rose-700">! {fmt(s.late)}</p> : null}
                </div>
              ) : (
                <p className="pt-3 text-center text-[11px] font-bold text-slate-200">-</p>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 고른 날짜의 입고 상세 */
export function IntakeDetail({ selKey, byDateMain, byDateRe, onClose }: { selKey: string; byDateMain: Map<string, IntakeEvent[]>; byDateRe: Map<string, IntakeEvent[]>; onClose: () => void }) {
  if (!selKey) return null;
  const [tone, date] = selKey.split("|");
  const list = (tone === "main" ? byDateMain : byDateRe).get(date) || [];
  const s = sumBy(list);
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-black">
          📦 {date} 입고 · {tone === "main" ? "메인" : "리오더"}{" "}
          <span className="text-sm font-bold text-slate-500">
            {list.length}스타일{s.done ? ` · 완료 ${fmt(s.done)}장` : ""}{s.plan ? ` · 예정 ${fmt(s.plan)}장` : ""}{s.late ? ` · 납기 지남 ${fmt(s.late)}장` : ""}
          </span>
        </h2>
        <button type="button" onClick={onClose} className="rounded-xl border border-slate-200 px-3 py-1.5 text-xs font-black text-slate-600 hover:bg-slate-50">닫기</button>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-left text-xs font-black text-slate-500">
              <th className="py-2 pr-2">상품</th><th className="pr-2">시즌·차수</th><th className="pr-2">생산처</th><th className="pr-2">컬러</th>
              <th className="pr-2 text-right">수량</th><th className="pr-2">구분</th><th>메모</th>
            </tr>
          </thead>
          <tbody>
            {list.map((e, i) => (
              <tr key={i} className="border-b border-slate-100 align-middle">
                <td className="py-2 pr-2">
                  <div className="flex items-center gap-2">
                    <ProductThumb styleCode={e.style} size={44} />
                    <div><p className="font-black">{e.style}</p><p className="text-xs text-slate-500">{e.prod}</p></div>
                  </div>
                </td>
                <td className="pr-2 text-xs font-bold">{e.season} · {e.ord}</td>
                <td className="pr-2 text-xs">{e.vendor}</td>
                <td className="pr-2 text-xs">{e.colors.map((c) => `${c.cc || c.color} ${fmt(c.qty)}`).join(" · ")}</td>
                <td className="pr-2 text-right font-black">{fmt(e.qty)}</td>
                <td className="pr-2"><span className={`rounded-lg px-2 py-0.5 text-[11px] font-black ${KIND[e.kind].cls}`}>{KIND[e.kind].label}</span></td>
                <td className="text-xs text-slate-500">{e.note || ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[11px] font-semibold text-slate-400">
        기획생산팀 입고스케줄(production-hub) 기준 · 파샬입고계획 날짜가 오늘 이후면 입고예정, 지났으면 입고완료 · 남은 수량은 상태 메모 날짜(잔량 예정) 또는 예정일(납기)에
      </p>
    </section>
  );
}

/** 구글캘린더 연결 카드 — 서비스 계정 메일 안내 + 캘린더 ID 추가/삭제 */
export function CalendarSettings({ serviceEmail, calendars: all, onSaved }: { serviceEmail: string; calendars: { id: string; name: string; ok: boolean; count: number; error?: string; readonly?: boolean }[]; onSaved: () => void }) {
  // readonly = 구글캘린더가 아니라 다른 곳에서 읽어 오는 일정(VMD 대시보드 라운딩) — 목록에만 보이고 저장엔 안 들어감
  const calendars = all.filter((c) => !c.readonly);
  const extras = all.filter((c) => c.readonly);
  const [open, setOpen] = useState(false);
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  async function save(list: { id: string; name: string }[]) {
    setBusy(true); setMsg("");
    try {
      const r = await fetch("/api/schedule-extra", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ calendars: list }) }).then((x) => x.json());
      if (!r.ok) throw new Error(r.error || "저장 실패");
      setId(""); setName(""); setMsg("저장했어요"); onSaved();
    } catch (e: any) { setMsg(String(e?.message || e)); }
    setBusy(false);
  }
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center justify-between text-left">
        <h2 className="text-lg font-black">🗓 구글캘린더 연결 <span className="text-sm font-bold text-slate-500">{calendars.length ? `${calendars.length}개 연결` : "아직 없음"}</span></h2>
        <span className="text-xs font-black text-slate-400">{open ? "접기 ▲" : "펼치기 ▼"}</span>
      </button>
      {open ? (
        <div className="mt-3 space-y-3 text-sm">
          <ol className="list-decimal space-y-1 pl-5 text-xs font-semibold text-slate-600">
            <li>구글캘린더 → 연결할 캘린더 ⋮ → 설정 및 공유 → <b>특정 사용자 또는 그룹과 공유</b>에 아래 메일을 추가(권한: 모든 일정 세부정보 보기)</li>
            <li>같은 설정 화면 아래 <b>캘린더 통합 → 캘린더 ID</b>를 복사해 여기 넣고 추가(내 기본 캘린더는 내 Gmail 주소가 ID)</li>
          </ol>
          <div className="flex flex-wrap items-center gap-2 rounded-2xl bg-slate-50 p-3">
            <code className="break-all text-xs font-bold">{serviceEmail || "(서비스 계정 메일을 못 읽었어요)"}</code>
            <button type="button" onClick={() => navigator.clipboard?.writeText(serviceEmail)} className="rounded-lg bg-slate-900 px-2 py-1 text-[11px] font-black text-white">복사</button>
          </div>
          <div className="space-y-1">
            {calendars.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-100 px-3 py-2 text-xs">
                <span className={`font-black ${c.ok ? "text-emerald-700" : "text-rose-600"}`}>{c.ok ? "●" : "✕"}</span>
                <span className="font-black">{c.name || c.id}</span>
                <span className="text-slate-400">{c.id}</span>
                <span className="text-slate-500">{c.ok ? `이번 달 ${c.count}건` : c.error}</span>
                <button type="button" disabled={busy} onClick={() => save(calendars.filter((x) => x.id !== c.id).map((x) => ({ id: x.id, name: x.name })))} className="ml-auto rounded-lg border border-slate-200 px-2 py-0.5 font-black text-slate-500 hover:bg-rose-50">빼기</button>
              </div>
            ))}
            {extras.map((c) => (
              <div key={c.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed border-pink-200 bg-pink-50/40 px-3 py-2 text-xs">
                <span className={`font-black ${c.ok ? "text-emerald-700" : "text-rose-600"}`}>{c.ok ? "●" : "✕"}</span>
                <span className="font-black">{c.name}</span>
                <span className="text-slate-400">VMD 대시보드에서 자동으로 읽음</span>
                <span className="text-slate-500">{c.ok ? `이번 달 ${c.count}건` : c.error}</span>
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            <input value={id} onChange={(e) => setId(e.target.value)} placeholder="캘린더 ID (예: abc@group.calendar.google.com)" className="min-w-[280px] flex-1 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold" />
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="표시 이름 (예: 팀 공용)" className="w-40 rounded-xl border border-slate-200 px-3 py-2 text-xs font-bold" />
            <button type="button" disabled={busy || !id.trim()} onClick={() => save([...calendars.map((x) => ({ id: x.id, name: x.name })), { id: id.trim(), name: name.trim() }])} className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-black text-white disabled:opacity-40">추가</button>
          </div>
          {msg ? <p className="text-xs font-bold text-slate-500">{msg}</p> : null}
        </div>
      ) : null}
    </section>
  );
}
