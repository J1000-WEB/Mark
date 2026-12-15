"use client";
// 2026-12-15 소천님: 재고조사 결과 탭 — 일정 달력(12/14~, 3주, AM/PM, 완료/미완료) + 점포별 로스(사은품 제외/전체 · TAG가/원가 · 구분 필터)
import { Fragment, useEffect, useMemo, useState } from "react";

type Store = { name: string; group: string; code: string };
type Sched = { date: string; slot: string; store: string; code: string; memo: string };
type Agg = { book: number; count: number; short: number; over: number; net: number; bookTag: number; shortTag: number; overTag: number; netTag: number; bookCost: number; shortCost: number; overCost: number; netCost: number; skus: number };
type Sales = Record<string, { amt: number; from: string; to: string; days: number }>;
type Result = { code: string; store: string; group: string; date: string; savedAt: string; fileName: string; summary: { all: Agg; noGift: Agg; cost: { info: number; file: number; none: number }; lines: number } };

const START = "2026-12-14"; // 월요일
const GROUPS = ["전체", "로드샵", "백화점", "쇼핑몰", "아울렛"];
const n0 = (v: number) => Math.round(v || 0).toLocaleString("ko-KR");
const man = (v: number) => `${(Math.round((v || 0) / 1e4)).toLocaleString("ko-KR")}만`;
const addDays = (d: string, k: number) => { const x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };
const todayKst = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const shortName = (s: string) => s.replace(/현대커넥트|스타필드 빌리지|플래그십|백화점|아울렛|스타필드|현대|롯데|신세계|타임스퀘어|아이파크몰|LF스퀘어|점$/g, " ").replace(/\s+/g, " ").trim() || s;

export default function StockCountResultTab() {
  const [data, setData] = useState<{ stores: Store[]; schedule: Sched[]; results: Result[]; gifts: string[]; sales?: Sales } | null>(null);
  const [err, setErr] = useState("");
  const load = () => fetch("/api/stock-count/result", { cache: "no-store" }).then((r) => r.json()).then((j) => { if (!j.ok) throw new Error(j.error); setData(j); }).catch((e) => setErr(String(e?.message || e)));
  useEffect(() => { load(); }, []);
  if (err) return <p className="text-sm font-bold text-rose-600">{err}</p>;
  if (!data) return <p className="text-sm font-bold text-slate-400">불러오는 중...</p>;
  return (
    <div className="space-y-4">
      <Calendar data={data} onSaved={load} />
      <ResultTable data={data} onChanged={load} />
      <UploadResult stores={data.stores} schedule={data.schedule} onSaved={load} />
      <GiftEditor gifts={data.gifts} onSaved={load} />
    </div>
  );
}

function Calendar({ data, onSaved }: { data: { stores: Store[]; schedule: Sched[]; results: Result[] }; onSaved: () => void }) {
  const [edit, setEdit] = useState(false);
  const done = new Set(data.results.map((r) => r.code));
  const today = todayKst();
  const codeOf = (s: Sched) => s.code || data.stores.find((x) => x.name === s.store)?.code || "";
  const total = data.schedule.length, doneN = data.schedule.filter((s) => done.has(codeOf(s))).length;
  const days = Array.from({ length: 21 }, (_, i) => addDays(START, i));
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-black text-slate-900">📅 재고조사 일정 (12/14 ~ 12/30)</p>
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-black text-emerald-700">완료 {doneN}</span>
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-black text-slate-600">미완료 {total - doneN}</span>
        <button onClick={() => setEdit((v) => !v)} className="ml-auto rounded-lg border border-slate-200 px-3 py-1 text-xs font-black text-slate-600">{edit ? "닫기" : "✏️ 일정 편집"}</button>
      </div>
      {!total && <p className="mt-2 text-xs font-bold text-amber-600">아직 등록된 일정이 없어요. 일정표를 받으면 채워 넣거나 "일정 편집"에서 직접 추가할 수 있어요.</p>}
      <div className="mt-3 grid grid-cols-7 gap-1 text-[11px]">
        {["월", "화", "수", "목", "금", "토", "일"].map((d) => <div key={d} className="text-center font-black text-slate-400">{d}</div>)}
        {days.map((d) => {
          const out = d > "2026-12-30";
          const list = data.schedule.filter((s) => s.date === d);
          return (
            <div key={d} className={`min-h-[92px] rounded-xl border p-1.5 ${d === today ? "border-indigo-400 bg-indigo-50/40" : "border-slate-100"} ${out ? "opacity-40" : ""}`}>
              <p className="font-black text-slate-700">{Number(d.slice(5, 7))}/{Number(d.slice(8))}</p>
              {(["AM", "PM"] as const).map((slot) => {
                const items = list.filter((s) => (s.slot || "AM") === slot);
                if (!items.length) return null;
                return (
                  <div key={slot} className="mt-1">
                    <span className="text-[9px] font-black text-slate-400">{slot}</span>
                    {items.map((s, i) => {
                      const ok = done.has(codeOf(s));
                      const late = !ok && d < today;
                      return <div key={i} title={s.memo || s.store} className={`mt-0.5 truncate rounded px-1 py-0.5 font-bold ${ok ? "bg-emerald-100 text-emerald-800" : late ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-600"}`}>{ok ? "✔ " : ""}{shortName(s.store)}</div>;
                    })}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      <p className="mt-2 text-[11px] font-semibold text-slate-400">초록 = 결과 올림(완료) · 회색 = 예정 · 빨강 = 날짜 지났는데 결과 없음</p>
      {edit && <ScheduleEditor stores={data.stores} schedule={data.schedule} onSaved={() => { setEdit(false); onSaved(); }} />}
    </div>
  );
}

function ScheduleEditor({ stores, schedule, onSaved }: { stores: Store[]; schedule: Sched[]; onSaved: () => void }) {
  const [rows, setRows] = useState<Sched[]>(schedule.length ? schedule : []);
  const [busy, setBusy] = useState(false);
  const set = (i: number, k: keyof Sched, v: string) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const save = async () => {
    setBusy(true);
    const r = await fetch("/api/stock-count/result", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "schedule", list: rows }) }).then((x) => x.json());
    setBusy(false);
    if (!r.ok) return alert(r.error);
    onSaved();
  };
  return (
    <div className="mt-3 rounded-2xl bg-slate-50 p-3">
      {rows.map((r, i) => (
        <div key={i} className="mb-1 flex flex-wrap items-center gap-1 text-xs">
          <input type="date" value={r.date} min="2026-12-14" max="2026-12-30" onChange={(e) => set(i, "date", e.target.value)} className="rounded border px-1 py-0.5" />
          <select value={r.slot || "AM"} onChange={(e) => set(i, "slot", e.target.value)} className="rounded border px-1 py-0.5"><option>AM</option><option>PM</option></select>
          <select value={r.store} onChange={(e) => set(i, "store", e.target.value)} className="rounded border px-1 py-0.5">
            <option value="">매장 선택</option>
            {stores.map((s) => <option key={s.code} value={s.name}>{s.name}</option>)}
          </select>
          <input value={r.memo} onChange={(e) => set(i, "memo", e.target.value)} placeholder="메모" className="w-32 rounded border px-1 py-0.5" />
          <button onClick={() => setRows((x) => x.filter((_, j) => j !== i))} className="text-rose-500">삭제</button>
        </div>
      ))}
      <div className="mt-2 flex gap-2">
        <button onClick={() => setRows((x) => [...x, { date: x[x.length - 1]?.date || START, slot: "AM", store: "", code: "", memo: "" }])} className="rounded-lg border px-3 py-1 text-xs font-black">+ 일정 추가</button>
        <button disabled={busy} onClick={save} className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-black text-white">{busy ? "저장 중..." : "저장"}</button>
      </div>
    </div>
  );
}

function ResultTable({ data, onChanged }: { data: { stores: Store[]; results: Result[]; gifts: string[]; sales?: Sales }; onChanged: () => void }) {
  const [group, setGroup] = useState("전체");
  const [gift, setGift] = useState<"noGift" | "all">("noGift");
  const [basis, setBasis] = useState<"tag" | "cost">("tag");
  const [open, setOpen] = useState<string>("");
  // 2026-12-15 소천님: 보고 싶은 점포만 고르기(비우면 전부)
  const [pick, setPick] = useState<string[]>([]);
  const [picking, setPicking] = useState(false);
  const [xls, setXls] = useState(false);
  const sales = data.sales || {};
  const inGroup = data.results.filter((r) => r.summary && (group === "전체" || r.group === group));
  const rows = inGroup.filter((r) => !pick.length || pick.includes(r.code));
  const salesOf = (codes: string[]) => codes.reduce((t, c) => t + (sales[c]?.amt || 0), 0);
  const amt = (a: Agg, k: "book" | "short" | "over" | "net") => (basis === "tag" ? (a as any)[k + "Tag"] : (a as any)[k + "Cost"]) as number;
  const tot = rows.reduce((t, r) => { const a = r.summary[gift]; (Object.keys(t) as (keyof Agg)[]).forEach((k) => (t[k] += a[k] || 0)); return t; },
    { book: 0, count: 0, short: 0, over: 0, net: 0, bookTag: 0, shortTag: 0, overTag: 0, netTag: 0, bookCost: 0, shortCost: 0, overCost: 0, netCost: 0, skus: 0 } as Agg);
  const notDone = data.stores.filter((s) => (group === "전체" || s.group === group) && !data.results.some((r) => r.code === s.code));
  const rateOf = (a: Agg, codes: string[]) => { const sa = salesOf(codes); return sa ? amt(a, "net") / sa : null; };
  const Row = ({ label, a, r }: { label: string; a: Agg; r?: Result }) => {
    const codes = r ? [r.code] : rows.map((x) => x.code);
    const sa = salesOf(codes), rate = rateOf(a, codes), sp = r ? sales[r.code] : null;
    return (
      <tr className={`border-t border-slate-100 ${r ? "cursor-pointer hover:bg-slate-50" : "bg-slate-50 font-black"}`} onClick={() => r && setOpen(open === r.code ? "" : r.code)}>
        <td className="whitespace-nowrap px-2 py-1.5 font-black">{label}</td>
        <td className="whitespace-nowrap px-2 py-1.5 text-slate-500">{r?.group || ""}</td>
        <td className="whitespace-nowrap px-2 py-1.5 text-slate-500">{r?.date || ""}</td>
        <td className="px-2 py-1.5 text-right">{n0(a.book)}</td>
        <td className="px-2 py-1.5 text-right">{n0(a.count)}</td>
        <td className="px-2 py-1.5 text-right text-rose-600">{n0(a.short)}</td>
        <td className="px-2 py-1.5 text-right text-indigo-600">{n0(a.over)}</td>
        <td className={`px-2 py-1.5 text-right font-black ${a.net > 0 ? "text-rose-600" : "text-indigo-600"}`}>{n0(a.net)}</td>
        <td className="px-2 py-1.5 text-right text-rose-600">{n0(amt(a, "short"))}</td>
        <td className="px-2 py-1.5 text-right text-indigo-600">{n0(amt(a, "over"))}</td>
        <td className={`px-2 py-1.5 text-right font-black ${amt(a, "net") > 0 ? "text-rose-600" : "text-indigo-600"}`}>{n0(amt(a, "net"))}</td>
        <td className="px-2 py-1.5 text-right text-slate-600" title={sp ? `${sp.from} ~ ${sp.to} (${sp.days}일)` : ""}>{sa ? <span className="whitespace-nowrap">{man(sa)}</span> : "—"}{sp ? <span className="block text-[9px] text-slate-400">{sp.from.slice(2).replace(/-/g, ".")}~</span> : null}</td>
        <td className={`px-2 py-1.5 text-right font-black ${rate != null && rate > 0 ? "text-rose-600" : "text-indigo-600"}`}>{rate == null ? "—" : `${(rate * 100).toFixed(2)}%`}</td>
      </tr>
    );
  };
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-sm font-black text-slate-900">📊 재고조사 결과 (로스 = 전산 − 실사)</p>
        <div className="ml-auto flex flex-wrap gap-1">
          {GROUPS.map((g) => <button key={g} onClick={() => setGroup(g)} className={`rounded-full px-3 py-1 text-xs font-black ${group === g ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"}`}>{g}</button>)}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
        <Toggle v={gift} set={setGift} opts={[["noGift", "사은품 제외"], ["all", "전체(사은품 포함)"]]} />
        <Toggle v={basis} set={setBasis} opts={[["tag", "TAG가 기준"], ["cost", "원가 기준"]]} />
        <button onClick={() => setPicking((v) => !v)} className={`rounded-lg border px-3 py-1 font-black ${pick.length ? "border-indigo-400 bg-indigo-50 text-indigo-700" : "border-slate-200 text-slate-600"}`}>🏬 점포 선택{pick.length ? ` (${pick.length})` : ""}</button>
        <button disabled={!rows.length || xls} onClick={async () => { setXls(true); try { await downloadResultExcel({ rows, gift, basis, sales, amt, rateOf }); } catch (e: any) { alert(e?.message || e); } setXls(false); }}
          className="ml-auto rounded-lg bg-emerald-600 px-3 py-1 font-black text-white disabled:opacity-40">{xls ? "만드는 중..." : "⬇ 결과 엑셀"}</button>
      </div>
      {picking && (
        <div className="mt-2 flex flex-wrap gap-1 rounded-2xl bg-slate-50 p-2">
          {inGroup.map((r) => {
            const on = pick.includes(r.code);
            return <button key={r.code} onClick={() => setPick((p) => (on ? p.filter((c) => c !== r.code) : [...p, r.code]))} className={`rounded-full px-3 py-1 text-xs font-black ${on ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{r.store}</button>;
          })}
          {!inGroup.length && <span className="text-xs text-slate-400">결과 올린 점포가 없어요.</span>}
          <button onClick={() => setPick([])} className="ml-auto text-xs font-bold text-slate-500">전체 보기</button>
        </div>
      )}
      {!rows.length ? <p className="mt-4 text-xs font-bold text-slate-400">아직 올린 결과가 없어요. 아래에서 결과 파일을 올려 주세요.</p> : (
        <div className="mt-3 overflow-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 text-slate-500">
              <tr>{["매장", "구분", "조사일", "전산", "실사", "부족", "초과", "순 로스", "부족금액", "초과금액", "순 로스금액", "누적 매출", "로스율"].map((h) => <th key={h} className="whitespace-nowrap px-2 py-2 text-left font-black">{h}</th>)}</tr>
            </thead>
            <tbody>
              <Row label={`합계 (${rows.length}개 매장)`} a={tot} />
              {rows.map((r) => (
                <Fragment key={r.code}>
                  <Row label={r.store} a={r.summary[gift]} r={r} />
                  {open === r.code && <tr key={r.code + "d"}><td colSpan={13} className="bg-slate-50 p-2"><Detail r={r} gift={gift} basis={basis} onDeleted={onChanged} /></td></tr>}
                </Fragment>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-[11px] font-semibold text-slate-400">
            부족 = 전산보다 적게 찍힘(로스), 초과 = 더 찍힘. 로스율 = 순 로스금액(전산 − 실사) ÷ 오픈부터 조사 전날까지 누적 매출(매출탭) × 100. 원가 = 상품정보 원가(없으면 결과 파일 원가). 매장 줄을 누르면 상세.
          </p>
        </div>
      )}
      {!!notDone.length && <p className="mt-2 text-[11px] font-bold text-slate-500">아직 결과 없음: {notDone.map((s) => s.name).join(", ")}</p>}
    </div>
  );
}

function Toggle({ v, set, opts }: { v: string; set: (x: any) => void; opts: [string, string][] }) {
  return (
    <div className="flex overflow-hidden rounded-lg border border-slate-200">
      {opts.map(([k, l]) => <button key={k} onClick={() => set(k)} className={`px-3 py-1 font-black ${v === k ? "bg-indigo-600 text-white" : "bg-white text-slate-600"}`}>{l}</button>)}
    </div>
  );
}

function Detail({ r, gift, basis, onDeleted }: { r: Result; gift: "noGift" | "all"; basis: "tag" | "cost"; onDeleted: () => void }) {
  const [lines, setLines] = useState<any[] | null>(null);
  const [dir, setDir] = useState<"short" | "over">("short");
  useEffect(() => { fetch(`/api/stock-count/result?detail=${r.code}`, { cache: "no-store" }).then((x) => x.json()).then((j) => setLines(j.lines || [])); }, [r.code]);
  const list = useMemo(() => {
    if (!lines) return [];
    return lines.filter((l) => (gift === "all" || !l[8]) && (dir === "short" ? l[4] - l[5] > 0 : l[4] - l[5] < 0))
      .map((l) => ({ style: l[0], color: l[1], size: l[2], name: l[3], book: l[4], count: l[5], diff: l[4] - l[5], amt: (l[4] - l[5]) * (basis === "tag" ? l[6] : l[7]), gift: l[8] }))
      .sort((a, b) => Math.abs(b.amt) - Math.abs(a.amt)).slice(0, 50);
  }, [lines, gift, dir, basis]);
  const c = r.summary.cost;
  const del = async () => {
    if (!confirm(`${r.store} 결과를 지울까요?`)) return;
    await fetch("/api/stock-count/result", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "delete", code: r.code }) });
    onDeleted();
  };
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <Toggle v={dir} set={setDir} opts={[["short", "부족(로스) TOP 50"], ["over", "초과 TOP 50"]]} />
        <span className="text-[11px] text-slate-500">{r.fileName} · 저장 {r.savedAt} · 원가: 상품정보 {c.info} / 파일 {c.file} / 없음 {c.none}줄</span>
        <button onClick={del} className="ml-auto text-[11px] font-bold text-rose-500">결과 삭제</button>
      </div>
      {!lines ? <p className="mt-2 text-xs text-slate-400">불러오는 중...</p> : (
        <table className="mt-2 w-full text-[11px]">
          <thead className="text-slate-500"><tr>{["품번", "칼라", "사이즈", "품명", "전산", "실사", "차이", basis === "tag" ? "TAG금액" : "원가금액"].map((h) => <th key={h} className="px-1 text-left">{h}</th>)}</tr></thead>
          <tbody>
            {list.map((l, i) => (
              <tr key={i} className="border-t border-slate-200">
                <td className="px-1 font-mono">{l.style}{l.gift ? <span className="ml-1 rounded bg-amber-100 px-1 text-[9px] text-amber-700">사은품</span> : null}</td>
                <td className="px-1">{l.color}</td><td className="px-1">{l.size}</td><td className="px-1">{l.name}</td>
                <td className="px-1 text-right">{l.book}</td><td className="px-1 text-right">{l.count}</td>
                <td className="px-1 text-right font-black">{l.diff}</td><td className="px-1 text-right">{n0(l.amt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function UploadResult({ stores, schedule, onSaved }: { stores: Store[]; schedule: Sched[]; onSaved: () => void }) {
  const [store, setStore] = useState("");
  const [date, setDate] = useState(todayKst());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const pickStore = (v: string) => {
    setStore(v);
    const s = schedule.find((x) => x.store === v);
    if (s) setDate(s.date);
  };
  const onFile = async (f: File) => {
    setMsg("");
    let st = store;
    if (!st) {
      // 파일 이름에 매장 이름이 있으면 자동으로(예: "신사_재고조사_결과.xlsx")
      const hit = stores.find((s) => f.name.includes(s.name.split(" ")[0]) || f.name.includes(s.name.replace(/\s/g, "")));
      if (hit) { st = hit.name; pickStore(hit.name); }
    }
    if (!st) return setMsg("매장을 먼저 골라 주세요.");
    setBusy(true);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
      const lines = readResultLines(XLSX, wb);
      if (!lines.length) throw new Error("스타일·칼라·사이즈·전산·실사 머리글이 있는 시트를 못 찾았어요");
      const r = await fetch("/api/stock-count/result", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "result", store: st, date, fileName: f.name, lines }) }).then((x) => x.json());
      if (!r.ok) throw new Error(r.error);
      setMsg(`✔ ${r.store.name} 저장 — ${lines.length.toLocaleString()}줄, 순 로스 ${r.summary.all.net.toLocaleString()}장`);
      onSaved();
    } catch (e: any) {
      setMsg(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="text-sm font-black text-slate-900">⬆ 재고조사 결과 올리기</p>
      <p className="mt-1 text-xs font-semibold text-slate-500">ERP 재고조사 결과 엑셀(스타일·칼라·사이즈·전산·실사·TAG가 머리글). 같은 매장을 다시 올리면 바뀝니다. 위탁·용인은 재고조사 대상이 아니라 목록에 없어요.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        <select value={store} onChange={(e) => pickStore(e.target.value)} className="rounded-lg border px-2 py-1.5">
          <option value="">매장 선택(파일 이름으로 자동)</option>
          {["로드샵", "백화점", "쇼핑몰", "아울렛"].map((g) => <optgroup key={g} label={g}>{stores.filter((s) => s.group === g).map((s) => <option key={s.code} value={s.name}>{s.name}</option>)}</optgroup>)}
        </select>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="rounded-lg border px-2 py-1.5" />
        <label className="cursor-pointer rounded-xl bg-slate-900 px-4 py-2 text-sm font-black text-white">
          {busy ? "저장 중..." : "📂 결과 파일 올리기"}
          <input type="file" accept=".xlsx,.xls" className="hidden" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
        </label>
      </div>
      {msg && <p className={`mt-2 text-sm font-bold ${msg.startsWith("✔") ? "text-emerald-700" : "text-rose-600"}`}>{msg}</p>}
    </div>
  );
}

function GiftEditor({ gifts, onSaved }: { gifts: string[]; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState(gifts.join("\n"));
  const save = async () => {
    const styles = text.split(/[\s,]+/).filter(Boolean);
    const r = await fetch("/api/stock-count/result", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "gifts", styles }) }).then((x) => x.json());
    if (!r.ok) return alert(r.error);
    setOpen(false); onSaved();
  };
  return (
    <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2">
        <p className="text-xs font-black text-slate-700">🎁 사은품 품번 {gifts.length}개</p>
        <p className="truncate text-[11px] text-slate-400">{gifts.join(", ")}</p>
        <button onClick={() => setOpen((v) => !v)} className="ml-auto text-[11px] font-black text-indigo-600">{open ? "닫기" : "편집"}</button>
      </div>
      {open && (
        <div className="mt-2">
          <textarea value={text} onChange={(e) => setText(e.target.value)} rows={6} className="w-full rounded-lg border p-2 font-mono text-xs" />
          <button onClick={save} className="mt-1 rounded-lg bg-slate-900 px-3 py-1 text-xs font-black text-white">저장(결과는 다시 올려야 반영)</button>
        </div>
      )}
    </div>
  );
}

// 결과 시트 → [스타일, 칼라, 사이즈, 품명, 전산, 실사, TAG가, 원가]
function readResultLines(XLSX: any, wb: any): any[][] {
  for (const n of wb.SheetNames) {
    const rows: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "" });
    for (let h = 0; h < Math.min(rows.length, 15); h++) {
      const hdr = (rows[h] || []).map((x: any) => String(x).replace(/\s/g, ""));
      const ix = (k: string) => hdr.findIndex((x: string) => x === k);
      const si = ix("스타일"), ci = ix("칼라"), zi = ix("사이즈"), bi = ix("전산"), qi = ix("실사");
      if ([si, ci, zi, bi, qi].some((v) => v < 0)) continue;
      const ni = ix("스타일명"), ti = ix("TAG가"), oi = ix("원가");
      const num = (v: any) => Number(String(v ?? "").replace(/,/g, "")) || 0;
      const out: any[][] = [];
      for (const r of rows.slice(h + 1)) {
        const st = String(r[si] ?? "").trim();
        if (!st) continue; // 합계 줄
        const book = num(r[bi]), cnt = num(r[qi]);
        if (!book && !cnt) continue;
        out.push([st, String(r[ci] ?? "").trim(), String(r[zi] ?? "").trim(), ni >= 0 ? String(r[ni] ?? "") : "", book, cnt, ti >= 0 ? num(r[ti]) : 0, oi >= 0 ? num(r[oi]) : 0]);
      }
      if (out.length) return out;
    }
  }
  return [];
}

// 2026-12-15 소천님: 결과지 엑셀 — 시트1 요약에 사은품 제외 / 전체(사은품 포함) 두 표를 위아래로(소천님이 보낸 파일 모양),
// 시트2 "차이 상세(사은품 제외)", 시트3 "차이 상세"(전체) = 고른 점포들 차이 줄 전부, 차이금액 큰 순. 금액 기준(TAG가/원가)은 화면 선택 그대로.
async function downloadResultExcel({ rows, basis, sales, amt, rateOf }: {
  rows: Result[]; gift?: "noGift" | "all"; basis: "tag" | "cost"; sales: Sales;
  amt: (a: Agg, k: "book" | "short" | "over" | "net") => number; rateOf: (a: Agg, codes: string[]) => number | null;
}) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  const bl = basis === "tag" ? "TAG가" : "원가";
  const made = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
  const GIFTS: ["noGift" | "all", string][] = [["noGift", "사은품 제외"], ["all", "전체(사은품 포함)"]];
  const ws = wb.addWorksheet("재고조사 결과");
  const head = ["매장", "채널코드", "구분", "조사일", "전산", "실사", "부족", "초과", "순 로스", `부족금액(${bl})`, `초과금액(${bl})`, `순 로스금액(${bl})`, "누적 매출", "매출 기간", "로스율"];
  const line = (label: string, code: string, group: string, date: string, a: Agg, codes: string[], period: string) => {
    const r = rateOf(a, codes);
    return [label, code, group, date, a.book, a.count, a.short, a.over, a.net, amt(a, "short"), amt(a, "over"), amt(a, "net"), codes.reduce((t, c) => t + (sales[c]?.amt || 0), 0) || null, period, r == null ? null : r];
  };
  const fmt = (row: any) => row.eachCell({ includeEmpty: true }, (c: any, i: number) => { if (i >= 5 && i <= 13) c.numFmt = "#,##0"; if (i === 15) c.numFmt = "0.00%"; });
  GIFTS.forEach(([g, gl], bi) => {
    if (bi) { ws.addRow([]); ws.addRow([]); }
    ws.addRow([`재고조사 결과 — ${gl} · ${bl} 기준 · 로스율 = 순 로스금액 ÷ 오픈~조사 전날 누적 매출`]).font = { bold: true, size: 12 };
    ws.addRow([`만든 시각 ${made}`]).font = { size: 9, color: { argb: "FF64748B" } };
    ws.addRow([]);
    const hr = ws.addRow(head);
    hr.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } }; c.alignment = { horizontal: "center" }; });
    const tot = rows.reduce((t, r) => { const a = r.summary[g]; (Object.keys(t) as (keyof Agg)[]).forEach((k) => (t[k] += a[k] || 0)); return t; },
      { book: 0, count: 0, short: 0, over: 0, net: 0, bookTag: 0, shortTag: 0, overTag: 0, netTag: 0, bookCost: 0, shortCost: 0, overCost: 0, netCost: 0, skus: 0 } as Agg);
    const tr = ws.addRow(line(`합계 (${rows.length}개 매장)`, "", "", "", tot, rows.map((r) => r.code), ""));
    fmt(tr);
    tr.eachCell((c) => { c.font = { bold: true }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF9C3" } }; });
    for (const r of rows) { const sp = sales[r.code]; fmt(ws.addRow(line(r.store, r.code, r.group, r.date, r.summary[g], [r.code], sp ? `${sp.from} ~ ${sp.to}` : "매출 없음"))); }
  });
  ws.columns.forEach((c, i) => { c.width = [20, 9, 8, 11, 9, 9, 9, 9, 9, 16, 16, 19, 15, 24, 9][i] || 10; });
  ws.views = [{ state: "frozen", xSplit: 1 }];
  // 차이 상세 — 사은품 제외 / 전체 두 시트
  const details: Record<string, any[]> = {};
  for (const r of rows) details[r.code] = (await fetch(`/api/stock-count/result?detail=${r.code}`, { cache: "no-store" }).then((x) => x.json())).lines || [];
  const val = (l: any[]) => (l[4] - l[5]) * (basis === "tag" ? l[6] : l[7]);
  for (const [g, name] of [["noGift", "차이 상세(사은품 제외)"], ["all", "차이 상세"]] as const) {
    const ds = wb.addWorksheet(name);
    const dh = ds.addRow(["매장", "품번", "칼라", "사이즈", "품명", "사은품", "전산", "실사", "차이(전산−실사)", "구분", "TAG가", "원가", `차이금액(${bl})`]);
    dh.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF334155" } }; });
    for (const r of rows) {
      const ls = details[r.code].filter((l) => g === "all" || !l[8]).sort((a, b) => val(b) - val(a));
      for (const l of ls) {
        const d = l[4] - l[5];
        const row = ds.addRow([r.store, l[0], l[1], l[2], l[3], l[8] ? "사은품" : "", l[4], l[5], d, d > 0 ? "부족" : "초과", l[6], l[7], val(l)]);
        row.getCell(9).font = { bold: true, color: { argb: d > 0 ? "FFE11D48" : "FF4F46E5" } };
      }
    }
    ds.columns.forEach((c, i) => { c.width = [18, 13, 7, 7, 26, 7, 7, 7, 13, 6, 10, 10, 14][i] || 10; if (i >= 10) c.numFmt = "#,##0"; });
    ds.views = [{ state: "frozen", ySplit: 1 }];
    ds.autoFilter = { from: "A1", to: "M1" };
  }
  const buf = await wb.xlsx.writeBuffer();
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const names = rows.length === 1 ? rows[0].store : `${rows.length}개매장`;
  a.download = `재고조사결과_${names}_${todayKst()}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
