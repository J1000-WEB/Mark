"use client";
// MARK 2026-12-22 소천님: 재고CTRL "온라인결품" — 온라인 판매 추이로 2주 안에 창고 가용이 바닥나는 SKU를 찾고,
// 매장에 묶인 재고를 물류반품(분할: 2주치+1장 남김 / 부진: 4주 2장 이하 컬러·스타일 전량)으로 돌리는 지시. 월·목 자동 계산.
import { useEffect, useMemo, useState } from "react";
import ProductThumb from "@/components/ProductThumb";

const num = (n: any) => (n == null || !Number.isFinite(Number(n)) ? "-" : Math.round(Number(n)).toLocaleString("ko-KR"));
const man = (n: any) => (n == null || !Number.isFinite(Number(n)) ? "-" : `${Math.round(Number(n) / 10000).toLocaleString("ko-KR")}만`);
const pct = (v: any) => (v == null || !Number.isFinite(Number(v)) ? "-" : `${Math.round(Number(v) * 100)}%`);
const md = (d: string) => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "");
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const dow = (d: string) => DOW[new Date(`${d}T00:00:00Z`).getUTCDay()];

function Card({ label, value, sub, tone = "" }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3">
      <div className="text-[11px] font-bold text-slate-500">{label}</div>
      <div className={`text-xl font-black ${tone}`}>{value}</div>
      {sub && <div className="text-[11px] font-semibold text-slate-400">{sub}</div>}
    </div>
  );
}

type Sub = "status" | "orders" | "perf";
const RULE_KEY = "onlineStockoutRules";

export default function OnlineStockoutPanel() {
  const [sub, setSub] = useState<Sub>("status");
  const [data, setData] = useState<any>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [rules, setRules] = useState({ keepWeeks: 2, keepMin: 1, slowMax: 2, horizon: 14 });
  const [open, setOpen] = useState<string | null>(null);
  const [pick, setPick] = useState<string[]>([]);
  const [saving, setSaving] = useState("");
  const [perf, setPerf] = useState<any>(null);
  const [q, setQ] = useState("");
  // 2026-12-22 소천님: 품번별 승인 → 승인된 것만 엑셀·확정 기록(브라우저에 날짜별로 기억)
  const [approved, setApproved] = useState<Set<string>>(new Set());
  const [openStyle, setOpenStyle] = useState<string | null>(null);
  useEffect(() => {
    if (!data?.date) return;
    try { setApproved(new Set(JSON.parse(localStorage.getItem(`osApproved:${data.date}`) || "[]"))); } catch { setApproved(new Set()); }
  }, [data?.date]);
  const saveApproved = (next: Set<string>) => {
    setApproved(next);
    try { if (data?.date) localStorage.setItem(`osApproved:${data.date}`, JSON.stringify([...next])); } catch {}
  };

  useEffect(() => {
    try { const r = JSON.parse(localStorage.getItem(RULE_KEY) || "null"); if (r) setRules((x) => ({ ...x, ...r })); } catch {}
    load();
  }, []);
  async function load(date?: string) {
    setErr("");
    try {
      const j = await fetch(`/api/online-stockout${date ? `?date=${date}` : ""}`, { cache: "no-store" }).then((r) => r.json());
      if (j.ok === false) throw new Error(j.error);
      if (j.empty) { compute(); return; }
      setData(j);
    } catch (e: any) { setErr(e?.message || "불러오기 실패"); }
  }
  async function compute() {
    setBusy(true); setErr("");
    try {
      try { localStorage.setItem(RULE_KEY, JSON.stringify(rules)); } catch {}
      const qs = new URLSearchParams({ compute: "1", ...Object.fromEntries(Object.entries(rules).map(([k, v]) => [k, String(v)])) });
      const j = await fetch(`/api/online-stockout?${qs}`, { cache: "no-store" }).then((r) => r.json());
      if (!j.ok) throw new Error(j.error || "계산 실패");
      setData({ ...j, list: [j.date, ...((data?.list || []).filter((d: string) => d !== j.date))] });
    } catch (e: any) { setErr(e?.message || "계산 실패"); }
    setBusy(false);
  }
  async function loadPerf() {
    setPerf(null);
    const j = await fetch("/api/online-stockout?perf=1", { cache: "no-store" }).then((r) => r.json()).catch((e) => ({ ok: false, error: String(e) }));
    setPerf(j);
  }
  useEffect(() => { if (sub === "perf" && !perf) loadPerf(); }, [sub]);

  const s = data?.summary;
  const lines: any[] = useMemo(() => (data?.lines || []).filter((l: any) => !pick.length || pick.includes(l.storeCode)), [data, pick]);
  const groups: any[] = useMemo(() => {
    const k = q.trim().toUpperCase();
    return (data?.groups || []).filter((g: any) => !k || g.style.includes(k) || String(g.name || "").toUpperCase().includes(k));
  }, [data, q]);
  const styleRows = useMemo(() => {
    const m = new Map<string, { style: string; name: string; colors: Set<string>; stores: Set<string>; qty: number; split: number; slow: number; ret: number; lines: any[] }>();
    const nameOf = new Map<string, string>((data?.groups || []).map((g: any) => [g.style, g.name]));
    for (const l of lines) {
      const e = m.get(l.style) || { style: l.style, name: nameOf.get(l.style) || "", colors: new Set(), stores: new Set(), qty: 0, split: 0, slow: 0, ret: 0, lines: [] };
      e.colors.add(l.color); e.stores.add(l.short); e.qty += l.qty; e.ret += l.returned || 0; if (l.kind === "분할") e.split += l.qty; else e.slow += l.qty; e.lines.push(l);
      m.set(l.style, e);
    }
    return [...m.values()].sort((a, b) => b.qty - a.qty);
  }, [lines, data]);
  const okLines = useMemo(() => lines.filter((l) => approved.has(l.style)), [lines, approved]);
  const okQty = okLines.reduce((a, l) => a + l.qty, 0);
  const isMonThu = data?.date && ["월", "목"].includes(dow(data.date));

  async function downloadExcel() {
    const lines = okLines;
    if (!lines.length) return;
    const XLSX = await import("xlsx");
    const aoa: any[][] = [["채널", "스타일", "칼라", "사이즈", "수량"], ...lines.map((l) => [l.storeCode, l.style, l.color, l.size, l.qty])];
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    aoa.forEach((row, ri) => row.forEach((v, ci) => { if (ri === 0 || ci < 4) ws[XLSX.utils.encode_cell({ r: ri, c: ci })] = { t: "s", v: String(v ?? ""), z: "@" }; }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Sample");
    // 확인용 상세 시트
    const det = [["매장", "채널", "스타일", "칼라", "사이즈", "수량", "구분", "사유", "매장재고", "매장4주판매", "남김"], ...lines.map((l) => [l.storeName, l.storeCode, l.style, l.color, l.size, l.qty, l.kind, l.reason, l.stock, l.sales4w, l.keep])];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(det), "상세");
    XLSX.writeFile(wb, `물류반품_온라인결품_${String(data.date).replace(/-/g, "")}.xlsx`);
  }
  async function confirmOrders() {
    if (!data?.date || !okLines.length) return;
    const okStyles = [...new Set(okLines.map((l) => l.style))];
    const msg = `${md(data.date)} 승인한 ${okStyles.length}개 품번 · ${num(okQty)}장${pick.length ? `(고른 ${pick.length}개 매장)` : ""}을 확정 기록할까요?\nERP에 반품 업로드한 것만 기록해 주세요 — 성과(반품 뒤 14일 온라인 판매)에 들어가요. 같은 날짜로 다시 기록하면 바뀝니다.`;
    if (!confirm(msg)) return;
    setSaving("저장 중…");
    const j = await fetch("/api/online-stockout", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: data.date, stores: pick, styles: okStyles }) }).then((r) => r.json()).catch((e) => ({ ok: false, error: String(e) }));
    setSaving(j.ok ? `✔ ${j.saved}줄 · ${num(j.qty)}장 확정 기록` : `저장 실패: ${j.error}`);
    if (j.ok) setPerf(null);
  }

  const storeList: any[] = data?.byStore || [];
  return (
    <div className="space-y-4">
      <section className="rounded-lg border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-black text-slate-900">📦 온라인결품 → 물류반품</h2>
            <p className="mt-1 text-[11px] font-semibold text-slate-500">
              온라인 판매 추이(최근 7·14·28일 하루 평균 중 높은 값)로 {rules.horizon}일 안에 창고 가용이 바닥나는 SKU를 찾고, 매장에 묶인 재고를 창고로 돌려요.
              분할 = 매장 주판매 {rules.keepWeeks}주치 + {rules.keepMin}장 남기고 · 부진 = 매장 4주 판매 {rules.slowMax}장 이하인 컬러(스타일 전체가 그러면 스타일째) 전량. 반품지시는 <b>월·목</b>.
            </p>
            {data && (
              <p className="mt-1 text-[11px] font-semibold text-slate-400">
                {md(data.date)}({dow(data.date)}) 계산 {data.computedAt?.slice(11) || ""} · 매장 재고 {data.asOf?.stock} · 창고 가용 {data.asOf?.wh} · 판매 {md(data.asOf?.salesFrom)}~{md(data.asOf?.salesTo)}
                {data.vmdWeek ? ` · VMD 착장 ${md(data.vmdWeek)}주 제외` : ""}
                {!isMonThu && <span className="ml-1 font-black text-amber-600">· 오늘은 반품지시 요일(월·목)이 아니에요 — 확인용</span>}
              </p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold text-slate-600">
            <label className="flex items-center gap-1">남김 <input type="number" min={0} max={8} value={rules.keepWeeks} onChange={(e) => setRules({ ...rules, keepWeeks: +e.target.value })} className="w-11 rounded border border-slate-200 px-1 py-0.5" />주+<input type="number" min={0} max={5} value={rules.keepMin} onChange={(e) => setRules({ ...rules, keepMin: +e.target.value })} className="w-10 rounded border border-slate-200 px-1 py-0.5" />장</label>
            <label className="flex items-center gap-1">부진 4주 ≤<input type="number" min={0} max={10} value={rules.slowMax} onChange={(e) => setRules({ ...rules, slowMax: +e.target.value })} className="w-10 rounded border border-slate-200 px-1 py-0.5" />장</label>
            <label className="flex items-center gap-1">기준 <input type="number" min={7} max={28} value={rules.horizon} onChange={(e) => setRules({ ...rules, horizon: +e.target.value })} className="w-11 rounded border border-slate-200 px-1 py-0.5" />일</label>
            <button type="button" disabled={busy} onClick={compute} className="h-8 rounded-full bg-slate-900 px-4 text-xs font-black text-white disabled:opacity-50">{busy ? "계산 중… (1분쯤)" : "지금 다시 계산"}</button>
            {data?.list?.length > 1 && (
              <select value={data.date} onChange={(e) => load(e.target.value)} className="h-8 rounded-full border border-slate-200 px-2 text-xs">
                {data.list.map((d: string) => <option key={d} value={d}>{md(d)}({dow(d)})</option>)}
              </select>
            )}
          </div>
        </div>
        {err && <p className="mt-2 text-xs font-bold text-rose-600">{err}</p>}
        {s && (
          <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-5">
            <Card label="결품 위험 SKU" value={`${num(s.riskSkus)}`} sub={`지금 결품 ${num(s.stockoutSkus)} · ${rules.horizon}일 안 ${num(s.riskSkus - s.stockoutSkus)} · ${num(s.riskColors)}개 품번·컬러${s.hiddenNoStore ? ` (반품할 매장 없는 ${num(s.hiddenNoStore)}개 뺌)` : ""}`} tone="text-rose-600" />
            <Card label={`${rules.horizon}일 예상 로스`} value={man(s.loss14)} sub={`지금 결품분 하루 ${man(s.lossDay)}`} tone="text-rose-600" />
            <Card label="모자란 수량" value={`${num(s.deficit)}장`} sub={`반품으로 채움 ${num(s.retRiskQty)}장 (${pct(s.deficit ? s.retRiskQty / s.deficit : null)})`} />
            <Card label="반품지시" value={`${num(s.retQty)}장`} sub={`${num(s.retStores)}개 매장 · 분할 ${num(s.splitQty)} · 부진 ${num(s.slowQty)}`} />
            <Card label="RT 먼저 검토" value={`${num(s.rtFirst)}건`} sub="다른 매장이 0장인 SKU" />
          </div>
        )}
        <div className="mt-3 flex gap-1.5">
          {([["status", "현황"], ["orders", "반품지시"], ["perf", "성과"]] as [Sub, string][]).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setSub(k)} className={`rounded-full px-4 py-1.5 text-xs font-black ${sub === k ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{l}</button>
          ))}
          {data?.date && <a href={`/api/online-stockout/pdf?date=${data.date}`} target="_blank" rel="noreferrer" className="ml-auto rounded-full bg-white px-4 py-1.5 text-xs font-black text-slate-700 ring-1 ring-slate-200">📄 PDF 보고서</a>}
        </div>
      </section>

      {busy && !data && <p className="text-sm font-semibold text-slate-400">처음 계산 중이에요… (1분쯤)</p>}

      {sub === "status" && data && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="mb-2 flex items-center gap-2">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="품번·이름 찾기" className="h-8 w-48 rounded border border-slate-200 px-2 text-xs" />
            <span className="text-[11px] font-semibold text-slate-400">{rules.horizon}일 예상 로스 큰 순 · 줄을 누르면 사이즈별</span>
          </div>
          <div className="max-h-[640px] overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 z-10 bg-white text-[11px] text-slate-500 [&_th]:whitespace-nowrap">
                <tr className="text-left">
                  <th className="py-1.5 pr-2">상품</th><th className="pr-2">결품·위험 사이즈</th><th className="pr-2 text-right">온라인 하루</th><th className="pr-2 text-right">창고 가용</th>
                  <th className="pr-2 text-right">매장 재고</th><th className="pr-2 text-right">모자람</th><th className="pr-2 text-right">반품으로</th><th className="pr-2 text-right">{rules.horizon}일 로스</th><th>회수 매장</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => {
                  const k = `${g.style}|${g.color}`;
                  const rate = g.sizes.reduce((a: number, z: any) => a + z.rate, 0);
                  const wh = g.sizes.reduce((a: number, z: any) => a + Math.max(0, z.wh), 0);
                  const st = g.sizes.reduce((a: number, z: any) => a + z.storeStock, 0);
                  return [
                    <tr key={k} onClick={() => setOpen(open === k ? null : k)} className="cursor-pointer border-t border-slate-100 hover:bg-slate-50">
                      <td className="py-1.5 pr-2"><div className="flex items-center gap-2"><ProductThumb styleCode={g.style} color={g.color} size={36} /><div><div className="font-black">{g.style} {g.color}{g.vmd && <span className="ml-1 rounded bg-pink-100 px-1 text-[10px] text-pink-700">VMD</span>}</div><div className="text-[11px] text-slate-500">{g.name} {g.colorName}</div></div></div></td>
                      <td className="pr-2">{g.sizes.map((z: any) => <span key={z.size} className={`mr-1 inline-block rounded px-1.5 py-0.5 text-[11px] font-black ${z.status === "결품" ? "bg-rose-100 text-rose-700" : "bg-amber-100 text-amber-700"}`}>{z.size}{z.status === "결품" ? "" : ` ${z.cover}일`}</span>)}</td>
                      <td className="pr-2 text-right">{rate.toFixed(1)}</td>
                      <td className="pr-2 text-right">{num(wh)}</td>
                      <td className="pr-2 text-right">{num(st)}</td>
                      <td className="pr-2 text-right font-black">{num(g.deficit)}</td>
                      <td className={`pr-2 text-right font-black ${g.covered ? "text-emerald-600" : g.ret ? "text-amber-600" : "text-rose-600"}`}>{num(g.ret)}</td>
                      <td className="pr-2 text-right">{man(g.loss14)}</td>
                      <td className="text-[11px] text-slate-600">{g.stores.join(", ")}</td>
                    </tr>,
                    open === k && (
                      <tr key={`${k}-d`} className="bg-slate-50">
                        <td colSpan={9} className="p-2">
                          <table className="w-full text-[11px]">
                            <thead className="text-slate-500"><tr className="text-left"><th className="pr-2">사이즈</th><th className="pr-2 text-right">온라인 7·14·28일</th><th className="pr-2 text-right">하루</th><th className="pr-2 text-right">창고</th><th className="pr-2 text-right">버팀</th><th className="pr-2 text-right">모자람</th><th className="pr-2 text-right">매장 재고</th><th className="pr-2 text-right">반품</th><th>반품 내역</th></tr></thead>
                            <tbody>
                              {g.sizes.map((z: any) => (
                                <tr key={z.size} className="border-t border-slate-200">
                                  <td className="py-1 pr-2 font-black">{z.size}</td><td className="pr-2 text-right">{z.on7}·{z.on14}·{z.on28}</td><td className="pr-2 text-right">{z.rate}</td><td className="pr-2 text-right">{z.wh}</td>
                                  <td className="pr-2 text-right">{z.status === "결품" ? <b className="text-rose-600">결품</b> : `${z.cover}일`}</td><td className="pr-2 text-right">{z.deficit}</td><td className="pr-2 text-right">{z.storeStock}</td><td className="pr-2 text-right font-black">{z.ret}</td>
                                  <td>{(data.lines || []).filter((l: any) => l.style === g.style && l.color === g.color && l.size === z.size).map((l: any) => `${l.short} ${l.qty}(${l.kind})`).join(" · ")}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    ),
                  ];
                })}
              </tbody>
            </table>
            {!groups.length && <p className="py-6 text-center text-sm font-semibold text-slate-400">결품 위험 상품이 없어요.</p>}
          </div>
        </section>
      )}

      {sub === "orders" && data && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-black text-slate-700">매장</span>
            <button type="button" onClick={() => setPick([])} className={`rounded-full px-3 py-1 text-[11px] font-black ${!pick.length ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>전체</button>
            {storeList.map((x) => (
              <button key={x.code} type="button" onClick={() => setPick((p) => (p.includes(x.code) ? p.filter((c) => c !== x.code) : [...p, x.code]))} className={`rounded-full px-3 py-1 text-[11px] font-black ${pick.includes(x.code) ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>{x.short} {x.qty}</button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => saveApproved(new Set([...approved, ...styleRows.map((x) => x.style)]))} className="h-9 rounded-full bg-slate-900 px-4 text-xs font-black text-white">✓ 전체 승인</button>
            <button type="button" onClick={() => { const n = new Set(approved); styleRows.forEach((x) => n.delete(x.style)); saveApproved(n); }} className="h-9 rounded-full bg-white px-4 text-xs font-black text-slate-600 ring-1 ring-slate-200">전체 해제</button>
            <span className="text-xs font-bold text-slate-600">승인 {num(styleRows.filter((x) => approved.has(x.style)).length)}/{num(styleRows.length)} 품번 · {num(okQty)}장</span>
            <span className="mx-1 h-5 w-px bg-slate-200" />
            <button type="button" onClick={downloadExcel} disabled={!okLines.length} className="h-9 rounded-full bg-amber-600 px-4 text-xs font-black text-white disabled:opacity-40">⬇ 반품 업로드 엑셀(승인 {num(okQty)}장)</button>
            <button type="button" onClick={confirmOrders} disabled={!okLines.length} className="h-9 rounded-full bg-emerald-600 px-4 text-xs font-black text-white disabled:opacity-40">✔ 승인분 확정 기록</button>
            {saving && <span className="text-xs font-bold text-slate-600">{saving}</span>}
          </div>
          {data.actual && <p className="mt-1 text-[11px] font-black text-emerald-700">ERP 반품현황 기준 실제로 창고에 들어온 수량: {num(data.actual.returned)}장 / 지시 {num(lines.reduce((a: number, l: any) => a + l.qty, 0))}장 ({md(data.date)}~{md(data.actual.lastDate)}, 같은 매장·SKU · 하루 3번 9·12·18시 갱신)</p>}
          <p className="mt-1 text-[11px] font-semibold text-slate-400">엑셀 = ERP 반품 업로드 양식(시트 "Sample": 채널·스타일·칼라·사이즈·수량) + 확인용 "상세" 시트 · 승인한 품번만 들어가요 · 품번 줄을 누르면 매장·사이즈별 내역</p>
          <div className="mt-3 max-h-[620px] overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 z-10 bg-white text-[11px] text-slate-500 [&_th]:whitespace-nowrap"><tr className="text-left"><th className="py-1.5 pr-2">승인</th><th className="pr-2">품번</th><th className="pr-2">컬러</th><th className="pr-2">매장</th><th className="pr-2 text-right">분할</th><th className="pr-2 text-right">부진</th><th className="pr-2 text-right">반품 합계</th>{data.actual && <th className="text-right">실제 들어옴</th>}</tr></thead>
              <tbody>
                {styleRows.map((x) => {
                  const ok = approved.has(x.style);
                  return [
                    <tr key={x.style} className={`cursor-pointer border-t border-slate-100 hover:bg-slate-50 ${ok ? "bg-emerald-50/60" : ""}`} onClick={() => setOpenStyle(openStyle === x.style ? null : x.style)}>
                      <td className="py-1.5 pr-2" onClick={(e) => e.stopPropagation()}>
                        <button type="button" onClick={() => { const n = new Set(approved); ok ? n.delete(x.style) : n.add(x.style); saveApproved(n); }} className={`whitespace-nowrap rounded-full px-3 py-1 text-[11px] font-black ${ok ? "bg-emerald-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-300"}`}>{ok ? "✓ 승인됨" : "승인"}</button>
                      </td>
                      <td className="pr-2"><div className="flex items-center gap-2"><ProductThumb styleCode={x.style} size={32} /><div><div className="font-black">{x.style}</div><div className="text-[11px] text-slate-500">{x.name}</div></div></div></td>
                      <td className="pr-2">{[...x.colors].join(", ")}</td>
                      <td className="pr-2 text-[11px] text-slate-600">{x.stores.size}곳 · {[...x.stores].slice(0, 6).join(", ")}{x.stores.size > 6 ? " …" : ""}</td>
                      <td className="pr-2 text-right">{num(x.split)}</td>
                      <td className="pr-2 text-right">{num(x.slow)}</td>
                      <td className="pr-2 text-right font-black">{num(x.qty)}</td>
                      {data.actual && <td className={`text-right font-black ${x.ret >= x.qty ? "text-emerald-600" : x.ret > 0 ? "text-amber-600" : "text-slate-300"}`}>{num(x.ret)}</td>}
                    </tr>,
                    openStyle === x.style && (
                      <tr key={`${x.style}-d`} className="bg-slate-50">
                        <td colSpan={8} className="p-2">
                          <table className="w-full text-[11px]">
                            <thead className="text-slate-500"><tr className="text-left"><th className="py-1 pr-2">매장</th><th className="pr-2">컬러</th><th className="pr-2">사이즈</th><th className="pr-2 text-right">반품</th><th className="pr-2">구분</th><th className="pr-2 text-right">매장 재고</th><th className="pr-2 text-right">4주 판매</th><th className="pr-2 text-right">남김</th>{data.actual && <th className="pr-2 text-right">실제</th>}<th>사유</th></tr></thead>
                            <tbody>
                              {x.lines.map((l: any, i: number) => (
                                <tr key={i} className="border-t border-slate-200">
                                  <td className="py-1 pr-2 whitespace-nowrap">{l.short}</td>
                                  <td className="pr-2">{l.color}{!l.risk && <span className="ml-1 text-[10px] text-slate-400">(같은 스타일)</span>}</td>
                                  <td className="pr-2">{l.size}</td>
                                  <td className="pr-2 text-right font-black">{l.qty}</td>
                                  <td className="pr-2"><span className={`rounded px-1.5 py-0.5 text-[10px] font-black ${l.kind === "분할" ? "bg-blue-100 text-blue-700" : "bg-slate-200 text-slate-700"}`}>{l.kind}</span></td>
                                  <td className="pr-2 text-right">{l.stock}</td><td className="pr-2 text-right">{l.sales4w}</td><td className="pr-2 text-right">{l.keep}</td>
                                  {data.actual && <td className={`pr-2 text-right font-black ${l.returned >= l.qty ? "text-emerald-600" : l.returned > 0 ? "text-amber-600" : "text-slate-300"}`}>{l.returned ?? "-"}</td>}
                                  <td className="text-slate-500">{l.reason}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    ),
                  ];
                })}
              </tbody>
            </table>
          </div>
          {data.rtFirst?.length > 0 && (
            <details className="mt-4 rounded border border-amber-200 bg-amber-50 p-3">
              <summary className="cursor-pointer text-xs font-black text-amber-800">⚠ RT 먼저 검토 {data.rtFirst.length}건 — 다른 매장이 0장인데 그 컬러가 팔리는 SKU(분할 반품은 냈지만, 그 매장으로 RT가 나을 수도)</summary>
              <table className="mt-2 w-full text-[11px]">
                <thead className="text-slate-500"><tr className="text-left"><th className="pr-2">SKU</th><th className="pr-2">0장 매장</th><th>여유 매장(장)</th></tr></thead>
                <tbody>{data.rtFirst.map((r: any, i: number) => <tr key={i} className="border-t border-amber-200"><td className="py-1 pr-2 font-bold">{r.style} {r.color} {r.size}</td><td className="pr-2">{r.short.join(", ")}</td><td>{r.excess.map((e: any) => `${e.short} ${e.qty}`).join(" · ")}</td></tr>)}</tbody>
              </table>
            </details>
          )}
        </section>
      )}

      {sub === "perf" && (
        <section className="rounded-lg border border-slate-200 bg-white p-4">
          <p className="text-[11px] font-semibold text-slate-500">ERP 반품현황으로 <b>실제 창고에 들어온 수량</b>(지시일~10일, 같은 매장·SKU) 기준 · 확정 기록한 날 + 월·목 자동 계산일(실제 반품이 있는 날만) · 지시 다음 날부터 14일. 회수로 만든 온라인 매출 = (그 SKU 온라인 판매 − 지시 때 창고 가용, 반품 수량까지) · 매장 포기 = 남긴 재고로 못 채운 매장 기대 판매. 재고CTRL 성과 탭 합계에도 들어가요.</p>
          {!perf ? <p className="mt-2 text-xs text-slate-400">불러오는 중…</p> : perf.ok === false ? <p className="mt-2 text-xs font-bold text-rose-600">{perf.error}</p> : !perf.summary ? (
            <p className="mt-2 text-xs font-semibold text-slate-500">아직 확정 기록한 반품지시가 없어요. 반품지시 → ERP 업로드 뒤 "✔ 반품지시 확정 기록"을 누르면 여기서 셉니다.</p>
          ) : (
            <>
              <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-4">
                <Card label="반품 수량" value={`${num(perf.summary.retQty)}장`} sub={`${perf.summary.dates}번 지시${perf.summary.inProgress ? ` · ${perf.summary.inProgress}번 진행중` : ""}`} />
                <Card label="회수로 만든 온라인 매출" value={man(perf.summary.gainAmt)} sub={`${num(perf.summary.gainQty)}장 (반품의 ${pct(perf.summary.useRate)})`} tone="text-emerald-600" />
                <Card label="매장 포기" value={man(perf.summary.forgoneAmt)} tone="text-rose-600" />
                <Card label="순효과" value={man(perf.summary.net)} tone={perf.summary.net >= 0 ? "text-emerald-600" : "text-rose-600"} />
              </div>
              <table className="mt-3 w-full text-xs">
                <thead className="text-[11px] text-slate-500"><tr className="text-left"><th className="py-1.5 pr-2">지시일</th><th className="pr-2 text-right">줄·SKU</th><th className="pr-2 text-right">지시→실제 반품</th><th className="pr-2 text-right">온라인 판매</th><th className="pr-2 text-right">회수 매출</th><th className="pr-2 text-right">매장 포기</th><th className="text-right">순효과</th></tr></thead>
                <tbody>{perf.rows.map((r: any) => (
                  <tr key={r.date} className="border-t border-slate-100"><td className="py-1 pr-2">{md(r.date)}({dow(r.date)}){!r.done && <span className="ml-1 text-[10px] text-amber-600">{r.days}/14일</span>}</td><td className="pr-2 text-right">{r.lines}·{r.skus}</td><td className="pr-2 text-right">{r.instructed != null ? `${num(r.instructed)}→` : ""}{num(r.retQty)}{r.source === "자동" && <span className="ml-1 text-[10px] text-slate-400">자동</span>}</td><td className="pr-2 text-right">{num(r.onlineQty)}</td><td className="pr-2 text-right font-black text-emerald-600">{man(r.gainAmt)}</td><td className="pr-2 text-right text-rose-600">{man(r.forgoneAmt)}</td><td className="text-right font-black">{man(r.net)}</td></tr>
                ))}</tbody>
              </table>
            </>
          )}
        </section>
      )}
    </div>
  );
}
