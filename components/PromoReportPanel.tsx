"use client";

// MARK 2026-11-17: 주간 IMC 프로모션 결과 — 팀이 매주 월요일 엑셀("N월 N주차 판매실적" 프로모션총요약)로 만들던 표를 자동 계산.
// 데이터: /api/promo-report (lib/promoReport.ts, Daily_Sales_History 오프라인·매장주문/반품 제외), 품번: MARK_DB "프로모션_품번".
import { Fragment, useEffect, useMemo, useState } from "react";
import ProductThumb from "@/components/ProductThumb";

type Agg = { qty: number; amount: number };

const won = (n: number) => (Number.isFinite(n) ? Math.round(n).toLocaleString("ko-KR") : "-");
const num = (n: number) => (Number.isFinite(n) ? Math.round(n).toLocaleString("ko-KR") : "-");
const pct1 = (n: number | null) => (n === null || !Number.isFinite(n) ? "-" : `${(n * 100).toFixed(1)}%`);
const signed = (n: number) => (n > 0 ? `+${num(n)}` : num(n));
const gColor = (n: number | null) => (n === null || !Number.isFinite(n) || n === 0 ? "text-slate-500" : n > 0 ? "text-blue-600" : "text-rose-600");
const md = (ymd: string) => (ymd ? `${Number(ymd.slice(5, 7))}.${ymd.slice(8, 10)}` : "");
const share = (a: number, b: number) => (b ? a / b : null);

function addDays(ymd: string, d: number) {
  const x = new Date(`${ymd}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + d);
  return x.toISOString().slice(0, 10);
}

const TH = "whitespace-nowrap px-2 py-1.5 text-right font-black";
const TD = "whitespace-nowrap px-2 py-1.5 text-right tabular-nums";

function growthOf(cur: Agg, prev: Agg): { v: number | null; label: string } {
  if (!prev.amount && cur.amount) return { v: 1, label: "신규" };
  if (!prev.amount) return { v: null, label: "-" };
  const g = cur.amount / prev.amount - 1;
  return { v: g, label: `${g >= 0 ? "+" : ""}${(g * 100).toFixed(1)}%` };
}

// MARK 2026-11-23: 생산(입고)·누적판매·판매율(PIP 최신)
// 2026-11-30 소천님: 재고 상세(물류 온·오프 합 / 매장 / 재고금액 소비자가·현판가 기준)
const LIFE_KEYS = ["inQty", "sold", "stock", "whStock", "shopStock", "stockAmtConsumer", "stockAmtCurrent"] as const;
const lifeOf = (rows: any[]) => rows.reduce((s: any, r: any) => { for (const k of LIFE_KEYS) s[k] += r[k] || 0; return s; }, Object.fromEntries(LIFE_KEYS.map((k) => [k, 0])) as Record<(typeof LIFE_KEYS)[number], number>);
const eok = (n: number) => (!n ? "-" : Math.abs(n) >= 1e8 ? `${(n / 1e8).toFixed(2)}억` : `${Math.round(n / 1e4).toLocaleString("ko-KR")}만`);
const sellThru = (l: { inQty: number; sold: number }) => (l.inQty > 0 ? l.sold / l.inQty : null);
// 2026-11-30 소천님: 판매율(소진율)이 기준(기본 70%, 화면에서 바꾸면 MARK_DB IMC_조회설정에 저장) 미만 = 소진 필요 → 빨간 강조
const isLow = (v: number | null, lim: number) => v !== null && v < lim;
const sellCls = (v: number | null, lim: number) => (isLow(v, lim) ? "bg-rose-50 text-rose-600" : "");

// 2026-11-30 소천님: 머리글 눌러 정렬(▼ 내림 → ▲ 오름), 상세 기본 = 누적판매 많은 순
type Sort = { k: string; d: 1 | -1 } | null;
const gv = (cur: Agg, prev: Agg) => growthOf(cur, prev).v ?? -1e9;
const zeroAgg: Agg = { qty: 0, amount: 0 };
const SORT_VAL: Record<string, (r: any) => number | string> = {
  group: (r) => r.group || "",
  shipped: (r) => r.shipped || "",
  style: (r) => r.style || "",
  inQty: (r) => r.inQty || 0,
  sold: (r) => r.sold || 0,
  sell: (r) => sellThru(r) ?? -1,
  stock: (r) => r.stock || 0,
  whStock: (r) => r.whStock || 0,
  shopStock: (r) => r.shopStock || 0,
  amtC: (r) => r.stockAmtConsumer || 0,
  amtN: (r) => r.stockAmtCurrent || 0,
  consumer: (r) => r.consumerPrice || 0,
  current: (r) => r.currentPrice || 0,
  disc: (r) => (r.consumerPrice && r.currentPrice ? 1 - r.currentPrice / r.consumerPrice : -1),
  curQty: (r) => r.cur?.qty || 0,
  curAmt: (r) => r.cur?.amount || 0,
  prevQty: (r) => r.prev?.qty || 0,
  prevAmt: (r) => r.prev?.amount || 0,
  gapQty: (r) => (r.cur?.qty || 0) - (r.prev?.qty || 0),
  gapAmt: (r) => (r.cur?.amount || 0) - (r.prev?.amount || 0),
  growth: (r) => gv(r.cur || zeroAgg, r.prev || zeroAgg),
  onCurQty: (r) => r.onCur?.qty || 0,
  onCurAmt: (r) => r.onCur?.amount || 0,
  onPrevQty: (r) => r.onPrev?.qty || 0,
  onPrevAmt: (r) => r.onPrev?.amount || 0,
  onGrowth: (r) => gv(r.onCur || zeroAgg, r.onPrev || zeroAgg),
  lyQty: (r) => r.prevYear?.qty ?? -1e9,
  lyAmt: (r) => r.prevYear?.amount ?? -1e9,
  runQty: (r) => r.runningGap?.qty ?? -1e9,
  runAmt: (r) => r.runningGap?.amount ?? -1e9,
};
function sortRows<T>(rows: T[], s: Sort): T[] {
  if (!s || !SORT_VAL[s.k]) return rows;
  const f = SORT_VAL[s.k];
  return [...rows].sort((a, b) => {
    const x = f(a), y = f(b);
    return (typeof x === "string" || typeof y === "string" ? String(x).localeCompare(String(y), "ko") : (x as number) - (y as number)) * s.d;
  });
}
function SortTh({ k, sort, setSort, className = TH, children, ...rest }: { k: string; sort: Sort; setSort: (s: Sort) => void; className?: string; children?: any; [x: string]: any }) {
  const on = sort?.k === k;
  return (
    <th {...rest} className={`${className} cursor-pointer select-none hover:text-slate-900 ${on ? "text-slate-900" : ""}`} onClick={() => setSort(on && sort!.d === -1 ? { k, d: 1 } : { k, d: -1 })}>
      {children}
      {on ? (sort!.d === -1 ? " ▼" : " ▲") : ""}
    </th>
  );
}
function StockCells({ v, detail, muted }: { v: any; detail: boolean; muted?: boolean }) {
  const m = muted ? "text-slate-500" : "";
  return (
    <>
      <td className={`${TD} ${m} ${detail ? "" : "border-r border-slate-100"}`}>{num(v.stock || 0)}</td>
      {detail && (
        <>
          <td className={`${TD} ${m}`}>{num(v.whStock || 0)}</td>
          <td className={`${TD} ${m}`}>{num(v.shopStock || 0)}</td>
          <td className={TD} title={won(v.stockAmtConsumer || 0)}>{eok(v.stockAmtConsumer || 0)}</td>
          <td className={`${TD} border-r border-slate-100`} title={won(v.stockAmtCurrent || 0)}>{eok(v.stockAmtCurrent || 0)}</td>
        </>
      )}
    </>
  );
}
// 온라인(참고): 요약은 금주 수량·금액·전주 금액·신장률, 상세는 금주·전주 수량/금액·신장률
function OnlineCells({ cur, prev, short }: { cur?: Agg; prev?: Agg; short?: boolean }) {
  const c = cur || zeroAgg, p = prev || zeroAgg, g = growthOf(c, p);
  return (
    <>
      <td className={`${TD} border-l border-violet-100 text-violet-700`}>{num(c.qty)}</td>
      <td className={`${TD} text-violet-700`}>{won(c.amount)}</td>
      {!short && <td className={`${TD} text-slate-500`}>{num(p.qty)}</td>}
      <td className={`${TD} text-slate-500`}>{won(p.amount)}</td>
      <td className={`${TD} ${gColor(g.v)}`}>{g.label}</td>
    </>
  );
}

// 2026-11-30 소천님: 러닝 합산 — 같은 프로모션 안의 러닝(새 품번)과 구품번을 한 줄로(주간데이터와 같은 상품_기준표 "재런칭" 연결)
function mergeRunning(rows: any[], mainMap: Map<string, string>): any[] {
  if (!mainMap.size) return rows;
  const groups = new Map<string, any[]>();
  for (const r of rows) {
    const k = mainMap.get(r.style) || r.style;
    (groups.get(k) || groups.set(k, []).get(k)!).push(r);
  }
  const out: any[] = [];
  for (const list of groups.values()) {
    if (list.length === 1) { out.push(list[0]); continue; }
    const base = list.find((r) => mainMap.has(r.style)) || [...list].sort((a, b) => (b.cur?.amount || 0) - (a.cur?.amount || 0))[0];
    const sum = (f: (r: any) => number) => list.reduce((a, r) => a + (f(r) || 0), 0);
    const agg = (k: string) => ({ qty: sum((r) => r[k]?.qty), amount: sum((r) => r[k]?.amount) });
    const hasLy = list.some((r) => r.prevYear);
    const m: any = {
      ...base,
      merged: list.filter((r) => r !== base).map((r) => r.style),
      colors: sum((r) => r.colors),
      inQty: sum((r) => r.inQty), sold: sum((r) => r.sold), stock: sum((r) => r.stock),
      whStock: sum((r) => r.whStock), shopStock: sum((r) => r.shopStock),
      stockAmtConsumer: sum((r) => r.stockAmtConsumer), stockAmtCurrent: sum((r) => r.stockAmtCurrent),
      cur: agg("cur"), prev: agg("prev"), onCur: agg("onCur"), onPrev: agg("onPrev"),
      prevYear: hasLy ? agg("prevYear") : undefined,
    };
    m.runningGap = hasLy && (m.prevYear.qty || m.prevYear.amount) ? { qty: m.cur.qty - m.prevYear.qty, amount: m.cur.amount - m.prevYear.amount } : null;
    out.push(m);
  }
  return out;
}

// MARK 2026-11-20: 프로모션 구성 "N품번 M컬러"(컬러 = PIP 기준 품번별 컬러 수 합)
function mixOf(g: any) {
  const colors = (g.rows || []).reduce((a: number, r: any) => a + (r.colors || 0), 0);
  return `${(g.rows || []).length}품번${colors ? ` ${colors}컬러` : ""}`;
}

export default function PromoReportPanel() {
  const [week, setWeek] = useState(""); // 월요일 YYYY-MM-DD, 비우면 지난주
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [showShare, setShowShare] = useState(false);
  const [stockDetail, setStockDetail] = useState(false);
  const [lowSell, setLowSell] = useState(0.7); // 판매율 강조 기준(0~1)
  const [lowInput, setLowInput] = useState("70");
  const [lowSaved, setLowSaved] = useState("");
  async function saveLowSell() {
    const pct = Number(lowInput);
    if (!(pct > 0 && pct <= 100)) { setLowInput(String(Math.round(lowSell * 100))); return; }
    const v = Math.round(pct * 10) / 1000;
    if (v === lowSell) return;
    setLowSell(v);
    setLowSaved("저장 중…");
    try {
      const j = await fetch("/api/promo-report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lowSell: v }) }).then((r) => r.json());
      setLowSaved(j.ok ? "저장됨" : "저장 실패");
    } catch { setLowSaved("저장 실패"); }
    setTimeout(() => setLowSaved(""), 2500);
  }
  const [showOnline, setShowOnline] = useState(false);
  const [sSort, setSSort] = useState<Sort>(null); // 요약: 기본은 프로모션 순서
  const [dSort, setDSort] = useState<Sort>({ k: "sold", d: -1 }); // 상세: 누적판매 많은 순
  const [mergeRun, setMergeRun] = useState(true);
  const [mainMap, setMainMap] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    try { if (localStorage.getItem("imcMergeRunning") === "0") setMergeRun(false); } catch {}
    fetch("/api/product-refs")
      .then((r) => r.json())
      .then((j) => j.ok && setMainMap(new Map(j.items.filter((x: any) => x.kind === "재런칭" && x.value).map((x: any) => [String(x.style).toUpperCase(), String(x.value).toUpperCase()]))))
      .catch(() => {});
  }, []);
  const viewRows = (rows: any[]) => (mergeRun ? mergeRunning(rows || [], mainMap) : rows || []);
  // 2026-11-27 소천님: 고른 프로모션을 저장(MARK_DB "IMC_조회설정" — PC·폰 같은 선택)해 두고, 다음부터 그 프로모션만 계산해서 불러옴
  const [sel, setSel] = useState<string[] | null>(null); // 저장된 선택(null = 전부)
  const [viewReady, setViewReady] = useState(false);
  const [savedAt, setSavedAt] = useState("");
  const [draft, setDraft] = useState<Set<string> | null>(null); // 체크 중(저장 전)
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    fetch("/api/promo-report?view=1", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (j.ok) {
          setSel(j.groups && j.groups.length ? j.groups : null);
          setSavedAt(j.savedAt || "");
          if (j.lowSell > 0) { setLowSell(j.lowSell); setLowInput(String(Math.round(j.lowSell * 1000) / 10)); }
        }
      })
      .catch(() => {})
      .finally(() => setViewReady(true));
  }, []);
  const selKey = sel ? sel.join("|") : "";

  useEffect(() => {
    if (!viewReady) return;
    let alive = true;
    setLoading(true);
    setError("");
    const qs = new URLSearchParams();
    if (week) qs.set("week", week);
    if (sel) qs.set("groups", sel.join("|"));
    fetch(`/api/promo-report${qs.toString() ? `?${qs}` : ""}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        if (j.ok) setData(j);
        else setError(j.error || "불러오지 못했어요.");
      })
      .catch(() => alive && setError("불러오지 못했어요."))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [week, selKey, viewReady]);

  const allNames: string[] = data?.allGroups || (data?.groups || []).map((g: any) => g.group);
  const shownSet = new Set(sel || allNames);
  const checked = draft || shownSet;
  const dirty = !!draft && (draft.size !== shownSet.size || [...draft].some((g) => !shownSet.has(g)));
  const toggleGroup = (g: string) => {
    const next = new Set(checked);
    next.has(g) ? next.delete(g) : next.add(g);
    setDraft(next);
  };
  async function applyAndSave() {
    if (!draft || !draft.size) return;
    setSaving(true);
    const list = allNames.filter((g) => draft.has(g));
    try {
      const r = await fetch("/api/promo-report", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ groups: list }) });
      const j = await r.json();
      if (j.ok) setSavedAt(j.savedAt || "");
    } catch {}
    setSel(list.length === allNames.length ? null : list);
    setDraft(null);
    setSaving(false);
  }

  const groups: any[] = data?.groups || [];
  const total = data?.total;
  const isOpen = (g: string) => open[g] === true; // 2026-11-30: 기본 접힘 — 요약에서 이름 누르면 열림
  const openAndScroll = (g: string) => {
    const was = isOpen(g);
    setOpen((o) => ({ ...o, [g]: !was }));
    if (!was) setTimeout(() => document.getElementById(`promo-g-${g}`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };

  const summary = useMemo(
    () =>
      groups.map((g) => {
        const gr = growthOf(g.cur, g.prev);
        const life = lifeOf(g.rows || []);
        return { group: g.group, cur: g.cur, prev: g.prev, onCur: g.onCur, onPrev: g.onPrev, gr, mix: mixOf(g), life, ...life };
      }),
    [groups]
  );
  // MARK 2026-11-20: 요약 맨 아래 합계(체크된 프로모션 전체)
  const sumAll = useMemo(() => {
    // 2026-12-07 소천님: 여러 프로모션에 같은 품번이 들어 있으면(예: 블프 단독특가 ⊃ 에센셜) 합계에서 한 번만 셈
    const seen = new Set<string>();
    const uniq: any[] = [];
    for (const g of groups) for (const r of g.rows || []) { if (seen.has(r.style)) continue; seen.add(r.style); uniq.push(r); }
    const add = (k: string) => uniq.reduce((x, r) => ({ qty: x.qty + (r[k]?.qty || 0), amount: x.amount + (r[k]?.amount || 0) }), { qty: 0, amount: 0 });
    const cur = add("cur"), prev = add("prev"), onCur = add("onCur"), onPrev = add("onPrev");
    const colors = uniq.reduce((a: number, r: any) => a + (r.colors || 0), 0);
    const dup = groups.reduce((a: number, g: any) => a + (g.rows?.length || 0), 0) - uniq.length;
    return { cur, prev, onCur, onPrev, gr: growthOf(cur, prev), mix: `${uniq.length}품번 ${colors}컬러${dup > 0 ? ` (중복 ${dup} 제외)` : ""}`, life: lifeOf(uniq) };
  }, [groups]);

  // MARK 2026-11-19: 엑셀 다운로드(소천님 요청) — 지금 화면에 체크된 프로모션만, 요약 시트 + 상세 시트(팀 "프로모션총요약"처럼 블록으로)
  const [downloading, setDownloading] = useState(false);
  async function downloadExcel() {
    if (!data) return;
    setDownloading(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      const HEAD = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FF1E293B" } };
      const SUM = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFF1F5F9" } };
      const TITLE = { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: "FFFEF3C7" } };
      const thin = { style: "thin" as const, color: { argb: "FFCBD5E1" } };
      const border = { top: thin, bottom: thin, left: thin, right: thin };
      const styleHead = (row: any) => row.eachCell((c: any) => { c.fill = HEAD; c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.alignment = { horizontal: "center", vertical: "middle", wrapText: true }; c.border = border; });
      const styleBody = (row: any, numFrom = 2) => row.eachCell((c: any, i: number) => { c.border = border; if (i >= numFrom && typeof c.value === "number") c.numFmt = Math.abs(c.value) < 1 && c.value !== 0 ? "0.0%" : "#,##0"; });
      const g2 = (cur: Agg, prev: Agg) => (prev.amount ? cur.amount / prev.amount - 1 : cur.amount ? "신규" : "");
      const period = `${md(data.weekStart)}~${md(data.weekEnd)}`;

      // 요약
      const ws = wb.addWorksheet("프로모션총요약");
      ws.addRow([`IMC 프로모션 결과 (${data.weekStart} ~ ${data.weekEnd}) · 오프라인(위탁·면세 포함), 매장주문/반품·온라인 제외 · 전주 ${data.prevStart} ~ ${data.prevEnd}`]).font = { bold: true, size: 13 };
      ws.addRow([]);
      ws.addRow(["", "금주 전체매출(오프)", total.cur.amount, "전주 전체매출(오프)", total.prev.amount, "전주비", g2(total.cur, total.prev)]).eachCell((c: any) => { if (typeof c.value === "number") c.numFmt = Math.abs(c.value) < 1 ? "0.0%" : "#,##0"; });
      ws.addRow([]);
      const onH = showOnline ? ["온라인 금주 수량", "온라인 금주 금액", "온라인 전주 수량", "온라인 전주 금액", "온라인 신장률"] : [];
      const onV = (c?: Agg, p?: Agg) => (showOnline ? [c?.qty || 0, c?.amount || 0, p?.qty || 0, p?.amount || 0, g2(c || zeroAgg, p || zeroAgg)] : []);
      styleHead(ws.addRow(["프로모션", "생산(입고)", "누적판매", "판매율", "재고", "물류(온·오프)", "매장", "재고금액(소비자가)", "재고금액(현판가)", "구성", "금주 수량", "금주 금액", "전체매출비중", "전주 수량", "전주 금액", "GAP 수량", "GAP 금액", "신장률", ...onH]));
      for (const s of summary) {
        styleBody(ws.addRow([s.group, s.life.inQty, s.life.sold, sellThru(s.life) ?? "", s.life.stock, s.life.whStock, s.life.shopStock, s.life.stockAmtConsumer, s.life.stockAmtCurrent, s.mix, s.cur.qty, s.cur.amount, share(s.cur.amount, total.cur.amount) ?? "", s.prev.qty, s.prev.amount, s.cur.qty - s.prev.qty, s.cur.amount - s.prev.amount, g2(s.cur, s.prev), ...onV(s.onCur, s.onPrev)]));
      }
      if (summary.length > 1) {
        const tr = ws.addRow(["합계", sumAll.life.inQty, sumAll.life.sold, sellThru(sumAll.life) ?? "", sumAll.life.stock, sumAll.life.whStock, sumAll.life.shopStock, sumAll.life.stockAmtConsumer, sumAll.life.stockAmtCurrent, sumAll.mix, sumAll.cur.qty, sumAll.cur.amount, share(sumAll.cur.amount, total.cur.amount) ?? "", sumAll.prev.qty, sumAll.prev.amount, sumAll.cur.qty - sumAll.prev.qty, sumAll.cur.amount - sumAll.prev.amount, g2(sumAll.cur, sumAll.prev), ...onV(sumAll.onCur, sumAll.onPrev)]);
        styleBody(tr, 3);
        tr.eachCell((c: any) => { c.fill = SUM; c.font = { bold: true }; });
      }
      ws.columns = [{ width: 22 }, { width: 12 }, { width: 12 }, { width: 9 }, { width: 11 }, { width: 11 }, { width: 11 }, { width: 16 }, { width: 16 }, { width: 16 }, { width: 12 }, { width: 16 }, { width: 13 }, { width: 12 }, { width: 16 }, { width: 11 }, { width: 14 }, { width: 10 }];

      // 상세(프로모션별 블록)
      const wd = wb.addWorksheet("프로모션별 상세");
      wd.columns = [{ width: 6 }, { width: 13 }, { width: 30 }, { width: 11 }, { width: 11 }, { width: 8 }, { width: 9 }, { width: 11 }, { width: 9 }, { width: 15 }, { width: 15 }, { width: 13 }, { width: 9 }, { width: 13 }, { width: 9 }, { width: 13 }, { width: 9 }, { width: 9 }, { width: 13 }, { width: 10 }, { width: 13 }];
      for (const g of groups) {
        const title = wd.addRow([`${g.title}  (${mixOf(g)})`]);
        title.font = { bold: true, size: 12 };
        title.getCell(1).fill = TITLE;
        if (g.note) wd.addRow([String(g.note).replace(/\n/g, " / ")]).font = { italic: true, color: { argb: "FF64748B" } };
        const head = ["출고", "품번", "품명", "생산(입고)", "누적판매", "판매율", "재고", "물류(온·오프)", "매장", "재고금액(소비자가)", "재고금액(현판가)", "소비자가", "현판가", "할인율", `금주(${period}) 수량`, "금주 금액", `전주 수량`, "전주 금액", "GAP 수량", "GAP 금액", "신장률"];
        head.push(...onH);
        if (g.prevYear) head.push("전년 수량", "전년 금액", "러닝−전년 수량", "러닝−전년 금액");
        styleHead(wd.addRow(head));
        for (const r of sortRows(viewRows(g.rows), dSort)) {
          const row = [r.shipped, r.merged?.length ? `${r.style} (+${r.merged.join(", ")})` : r.style, r.name, r.inQty || 0, r.sold || 0, sellThru(r) ?? "", r.stock || 0, r.whStock || 0, r.shopStock || 0, r.stockAmtConsumer || 0, r.stockAmtCurrent || 0, r.consumerPrice || "", r.currentPrice || "", r.consumerPrice && r.currentPrice ? 1 - r.currentPrice / r.consumerPrice : "", r.cur.qty, r.cur.amount, r.prev.qty, r.prev.amount, r.cur.qty - r.prev.qty, r.cur.amount - r.prev.amount, g2(r.cur, r.prev)];
          row.push(...onV(r.onCur, r.onPrev));
          if (g.prevYear) row.push(r.prevYear?.qty ?? "", r.prevYear?.amount ?? "", r.runningGap?.qty ?? "", r.runningGap?.amount ?? "");
          styleBody(wd.addRow(row), 4);
        }
        const gl = lifeOf(g.rows);
        const sum = [`합계 (${g.rows.length}종)`, "", "", gl.inQty, gl.sold, sellThru(gl) ?? "", gl.stock, gl.whStock, gl.shopStock, gl.stockAmtConsumer, gl.stockAmtCurrent, "", "", "", g.cur.qty, g.cur.amount, g.prev.qty, g.prev.amount, g.cur.qty - g.prev.qty, g.cur.amount - g.prev.amount, g2(g.cur, g.prev)];
        sum.push(...onV(g.onCur, g.onPrev));
        if (g.prevYear) sum.push(g.prevYearTotal?.qty ?? "", g.prevYearTotal?.amount ?? "", "", "");
        const sr = wd.addRow(sum);
        styleBody(sr, 4);
        sr.eachCell((c: any) => { c.fill = SUM; c.font = { bold: true }; });
        wd.addRow([]);
      }
      const buf = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `IMC_프로모션결과_${data.weekStart.replace(/-/g, "")}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="mt-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-black text-slate-400">WEEKLY PROMOTION RESULT</p>
          <h2 className="text-2xl font-black tracking-tight">
            ★ IMC 프로모션 결과 {data ? `(${md(data.weekStart)}~${md(data.weekEnd)})` : ""}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            오프라인(위탁·면세 포함) 기준 · 매장주문/매장반품·온라인 제외 · 금주 vs 전주(7일 전) · 품번 목록은 MARK_DB "프로모션_품번"
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {allNames.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white px-2 py-1.5">
              <span className="px-1 text-xs font-black text-slate-400" title={savedAt ? `저장 ${savedAt}` : "저장된 선택 없음(전부)"}>조회</span>
              {allNames.map((g) => (
                <label
                  key={g}
                  className={`flex cursor-pointer items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold ${checked.has(g) ? "bg-slate-100 text-slate-800" : "text-slate-400"}`}
                >
                  <input type="checkbox" checked={checked.has(g)} onChange={() => toggleGroup(g)} className="h-3.5 w-3.5" />
                  {g}
                </label>
              ))}
              <button
                type="button"
                className="rounded-lg px-2 py-1 text-[11px] font-black text-slate-500 hover:bg-slate-100"
                onClick={() => setDraft(checked.size !== allNames.length ? new Set(allNames) : new Set())}
              >
                {checked.size !== allNames.length ? "전체" : "전체해제"}
              </button>
              {dirty && (
                <>
                  <button type="button" disabled={saving || !checked.size} onClick={applyAndSave} className="rounded-lg bg-slate-900 px-2.5 py-1 text-[11px] font-black text-white disabled:opacity-40">
                    {saving ? "저장 중…" : `💾 이 선택 저장·불러오기 (${checked.size}개)`}
                  </button>
                  <button type="button" onClick={() => setDraft(null)} className="rounded-lg px-2 py-1 text-[11px] font-bold text-slate-400 hover:bg-slate-100">취소</button>
                </>
              )}
            </div>
          )}
          <button type="button" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-black" onClick={() => data && setWeek(addDays(data.weekStart, -7))}>
            ◀ 전주
          </button>
          <input
            type="date"
            value={week || data?.weekStart || ""}
            onChange={(e) => e.target.value && setWeek(e.target.value)}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold"
            title="그 주 아무 날짜나 고르면 월요일 기준 주로 맞춰요"
          />
          <button type="button" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-black" onClick={() => data && setWeek(addDays(data.weekStart, 7))}>
            다음주 ▶
          </button>
          <button
            type="button"
            onClick={downloadExcel}
            disabled={!data || downloading}
            className="rounded-xl bg-emerald-600 px-3 py-2 text-sm font-black text-white disabled:opacity-50"
          >
            {downloading ? "만드는 중..." : "⬇ 엑셀"}
          </button>
          <button
            type="button"
            onClick={() => setShowShare((v) => !v)}
            className={`rounded-xl px-3 py-2 text-sm font-black ${showShare ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600"}`}
          >
            비중 {showShare ? "숨기기" : "보기"}
          </button>
          <button
            type="button"
            onClick={() => setStockDetail((v) => !v)}
            className={`rounded-xl px-3 py-2 text-sm font-black ${stockDetail ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600"}`}
            title="재고(총합) · 물류(온·오프) · 매장 · 재고금액(소비자가/현판가 기준)"
          >
            재고 상세히 {stockDetail ? "접기" : "보기"}
          </button>
          <label className="flex items-center gap-1 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-black text-rose-700" title="판매율(누적판매 ÷ 입고)이 이 값보다 낮으면 빨간색 — 바꾸면 저장돼서 다음에도 그대로">
            판매율
            <input
              type="number"
              min={1}
              max={100}
              step={1}
              value={lowInput}
              onChange={(e) => setLowInput(e.target.value)}
              onBlur={saveLowSell}
              onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              className="w-14 rounded-md border border-rose-200 bg-white px-1.5 py-0.5 text-right text-sm font-black"
            />
            % 미만 강조
            {lowSaved && <span className="ml-1 text-[11px] font-bold text-rose-400">{lowSaved}</span>}
          </label>
          <label className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-black ${mergeRun ? "bg-violet-100 text-violet-700" : "border border-slate-200 bg-white text-slate-600"}`} title="러닝(새 품번)과 구품번을 한 줄로 합쳐서 보기 — 상품_기준표 재런칭 연결">
            <input
              type="checkbox"
              checked={mergeRun}
              onChange={(e) => { setMergeRun(e.target.checked); try { localStorage.setItem("imcMergeRunning", e.target.checked ? "1" : "0"); } catch {} }}
              className="h-3.5 w-3.5"
            />
            러닝 합산
          </label>
          <label className={`flex cursor-pointer items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-black ${showOnline ? "bg-violet-600 text-white" : "border border-slate-200 bg-white text-slate-600"}`} title="채널명 온라인_… 판매(참고용, 오프라인 합계·비중엔 안 들어감)">
            <input type="checkbox" checked={showOnline} onChange={(e) => setShowOnline(e.target.checked)} className="h-3.5 w-3.5" />
            온라인 판매 보기
          </label>
        </div>
      </div>

      {loading && <div className="rounded-3xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">계산 중… (20초 정도 걸려요)</div>}
      {error && <div className="rounded-3xl border border-rose-200 bg-rose-50 p-4 text-sm font-bold text-rose-700">{error}</div>}

      {!loading && data && (
        <>
          {/* 요약 */}
          <div className="rounded-3xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-end gap-6 text-sm">
              <div>
                <span className="text-xs font-bold text-slate-400">금주 전체매출(오프)</span>
                <div className="text-lg font-black">{won(total.cur.amount)}</div>
              </div>
              <div>
                <span className="text-xs font-bold text-slate-400">전주 전체매출(오프)</span>
                <div className="text-lg font-black text-slate-600">{won(total.prev.amount)}</div>
              </div>
              <div>
                <span className="text-xs font-bold text-slate-400">전주비</span>
                <div className={`text-lg font-black ${gColor(growthOf(total.cur, total.prev).v)}`}>{growthOf(total.cur, total.prev).label}</div>
              </div>
              {showOnline && data.onlineTotal && (
                <div>
                  <span className="text-xs font-bold text-violet-400">온라인 금주 / 전주</span>
                  <div className="text-lg font-black text-violet-700">
                    {won(data.onlineTotal.cur.amount)} <span className="text-sm text-slate-400">/ {won(data.onlineTotal.prev.amount)}</span>
                  </div>
                </div>
              )}
              <div className="ml-auto flex gap-1.5">
                <button type="button" onClick={() => setOpen(Object.fromEntries(groups.map((g) => [g.group, true])))} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-black text-slate-600">
                  ＋ 전체 펼치기
                </button>
                <button type="button" onClick={() => setOpen({})} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-black text-slate-600">
                  − 전체 접기
                </button>
              </div>
            </div>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    <SortTh k="group" sort={sSort} setSort={setSSort} className="whitespace-nowrap px-2 py-1.5 text-left font-black">프로모션</SortTh>
                    <SortTh k="inQty" sort={sSort} setSort={setSSort} title="PIP 최신 기준 입고 수량">생산(입고)</SortTh>
                    <SortTh k="sold" sort={sSort} setSort={setSSort} title="PIP 최신 기준 누적판매(전 채널)">누적판매</SortTh>
                    <SortTh k="sell" sort={sSort} setSort={setSSort}>판매율</SortTh>
                    <SortTh k="stock" sort={sSort} setSort={setSSort} className={`${TH} ${stockDetail ? "" : "border-r border-slate-200"}`} title="PIP 최신 합계재고(물류 + 매장·채널)">재고</SortTh>
                    {stockDetail && (
                      <>
                        <SortTh k="whStock" sort={sSort} setSort={setSSort} title="PIP 물류재고(온·오프 합)">물류</SortTh>
                        <SortTh k="shopStock" sort={sSort} setSort={setSSort} title="PIP 채널재고(매장 등)">매장</SortTh>
                        <SortTh k="amtC" sort={sSort} setSort={setSSort} title="합계재고 × 소비자가">재고금액(소비자가)</SortTh>
                        <SortTh k="amtN" sort={sSort} setSort={setSSort} className={`${TH} border-r border-slate-200`} title="합계재고 × 현판가(그 주 판매가 없으면 소비자가)">재고금액(현판가)</SortTh>
                      </>
                    )}
                    <th className="px-2 py-1.5 text-left font-black">구성</th>
                    <SortTh k="curQty" sort={sSort} setSort={setSSort}>금주 수량</SortTh>
                    <SortTh k="curAmt" sort={sSort} setSort={setSSort}>금주 금액</SortTh>
                    <SortTh k="curAmt" sort={sSort} setSort={setSSort}>전체매출비중</SortTh>
                    <SortTh k="prevAmt" sort={sSort} setSort={setSSort}>전주 금액</SortTh>
                    <SortTh k="gapQty" sort={sSort} setSort={setSSort}>GAP 수량</SortTh>
                    <SortTh k="gapAmt" sort={sSort} setSort={setSSort}>GAP 금액</SortTh>
                    <SortTh k="growth" sort={sSort} setSort={setSSort}>신장률</SortTh>
                    {showOnline && (
                      <>
                        <SortTh k="onCurQty" sort={sSort} setSort={setSSort} className={`${TH} border-l border-violet-200 text-violet-600`}>온라인 금주 수량</SortTh>
                        <SortTh k="onCurAmt" sort={sSort} setSort={setSSort} className={`${TH} text-violet-600`}>온라인 금주 금액</SortTh>
                        <SortTh k="onPrevAmt" sort={sSort} setSort={setSSort} className={`${TH} text-violet-600`}>온라인 전주 금액</SortTh>
                        <SortTh k="onGrowth" sort={sSort} setSort={setSSort} className={`${TH} text-violet-600`}>온라인 신장률</SortTh>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {sortRows(summary, sSort).map((s: any) => (
                    <tr key={s.group} className="border-t border-slate-100">
                      <td className="whitespace-nowrap px-2 py-1.5 font-black">
                        <button type="button" onClick={() => openAndScroll(s.group)} className="text-left text-blue-700 underline-offset-2 hover:underline" title="눌러서 이 프로모션 상세 보기">
                          {isOpen(s.group) ? "▾ " : "▸ "}
                          {s.group}
                        </button>
                      </td>
                      <td className={TD}>{num(s.inQty)}</td>
                      <td className={TD}>{num(s.sold)}</td>
                      <td className={`${TD} font-black ${sellCls(sellThru(s), lowSell)}`} title={isLow(sellThru(s), lowSell) ? `판매율 ${Math.round(lowSell * 100)}% 미만 — 소진 필요` : undefined}>{pct1(sellThru(s))}</td>
                      <StockCells v={s} detail={stockDetail} />
                      <td className="whitespace-nowrap px-2 py-1.5 text-slate-500">{s.mix}</td>
                      <td className={TD}>{num(s.cur.qty)}</td>
                      <td className={`${TD} font-black`}>{won(s.cur.amount)}</td>
                      <td className={TD}>{pct1(share(s.cur.amount, total.cur.amount))}</td>
                      <td className={`${TD} text-slate-500`}>{won(s.prev.amount)}</td>
                      <td className={`${TD} ${gColor(s.cur.qty - s.prev.qty)}`}>{signed(s.cur.qty - s.prev.qty)}</td>
                      <td className={`${TD} ${gColor(s.cur.amount - s.prev.amount)}`}>{signed(s.cur.amount - s.prev.amount)}</td>
                      <td className={`${TD} font-black ${gColor(s.gr.v)}`}>{s.gr.label}</td>
                      {showOnline && <OnlineCells cur={s.onCur} prev={s.onPrev} short />}
                    </tr>
                  ))}
                  {summary.length > 1 && (
                    <tr className="border-t-2 border-slate-300 bg-slate-50 font-black">
                      <td className="px-2 py-1.5">합계</td>
                      <td className={TD}>{num(sumAll.life.inQty)}</td>
                      <td className={TD}>{num(sumAll.life.sold)}</td>
                      <td className={`${TD} ${sellCls(sellThru(sumAll.life), lowSell)}`}>{pct1(sellThru(sumAll.life))}</td>
                      <StockCells v={sumAll.life} detail={stockDetail} />
                      <td className="px-2 py-1.5 text-slate-500">{sumAll.mix}</td>
                      <td className={TD}>{num(sumAll.cur.qty)}</td>
                      <td className={TD}>{won(sumAll.cur.amount)}</td>
                      <td className={TD}>{pct1(share(sumAll.cur.amount, total.cur.amount))}</td>
                      <td className={`${TD} text-slate-500`}>{won(sumAll.prev.amount)}</td>
                      <td className={`${TD} ${gColor(sumAll.cur.qty - sumAll.prev.qty)}`}>{signed(sumAll.cur.qty - sumAll.prev.qty)}</td>
                      <td className={`${TD} ${gColor(sumAll.cur.amount - sumAll.prev.amount)}`}>{signed(sumAll.cur.amount - sumAll.prev.amount)}</td>
                      <td className={`${TD} ${gColor(sumAll.gr.v)}`}>{sumAll.gr.label}</td>
                      {showOnline && <OnlineCells cur={sumAll.onCur} prev={sumAll.onPrev} short />}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="mt-1.5 text-[11px] text-slate-400">프로모션 이름을 누르면 아래 상세가 열려요 · 머리글을 누르면 정렬(한 번 더 누르면 반대로)</div>
          </div>

          {groups.map((g) => {
            const gr = growthOf(g.cur, g.prev);
            const opened = isOpen(g.group);
            const dh = (k: string, label: any, extra: any = {}) => (
              <SortTh k={k} sort={dSort} setSort={setDSort} {...extra}>
                {label}
              </SortTh>
            );
            return (
              <div key={g.group} id={`promo-g-${g.group}`} className="scroll-mt-24 rounded-3xl border border-slate-200 bg-white shadow-sm">
                <button
                  type="button"
                  onClick={() => setOpen((o) => ({ ...o, [g.group]: !opened }))}
                  className="flex w-full flex-wrap items-start justify-between gap-2 px-4 py-3 text-left"
                >
                  <div>
                    <div className="text-base font-black">
                      <span className="mr-1 text-slate-400">{opened ? "−" : "+"}</span>
                      {g.title}
                      <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 align-middle text-[11px] font-bold text-slate-600">{mixOf(g)}</span>
                    </div>
                    {g.note && <div className="mt-0.5 whitespace-pre-line text-xs text-slate-500">{g.note}</div>}
                  </div>
                  <div className="text-xs font-bold text-slate-600">
                    전주대비 판매수량 <span className={gColor(g.cur.qty - g.prev.qty)}>{signed(g.cur.qty - g.prev.qty)}</span>, 판매금액{" "}
                    <span className={gColor(g.cur.amount - g.prev.amount)}>{signed(g.cur.amount - g.prev.amount)}</span>, 신장률{" "}
                    <span className={`font-black ${gColor(gr.v)}`}>{gr.label}</span>
                  </div>
                </button>
                {opened && (
                  <div className="overflow-x-auto border-t border-slate-100">
                    <table className="w-full text-xs">
                      <thead className="bg-slate-50 text-slate-500">
                        <tr>
                          {dh("shipped", "출고", { rowSpan: 2, className: "px-2 py-1.5 text-center font-black" })}
                          {dh("style", "품번 / 품명", { rowSpan: 2, className: "px-2 py-1.5 text-left font-black" })}
                          <th className="border-l border-slate-200 px-2 py-1 text-center font-black" colSpan={stockDetail ? 8 : 4} title="PIP 최신 기준(사이즈·컬러 합, 'BE만'처럼 한 컬러 출고면 그 컬러만)">
                            생산·판매 (현재)
                          </th>
                          {dh("consumer", "소비자가", { rowSpan: 2 })}
                          {dh("current", "현판가*", { rowSpan: 2, title: "그 주 판매 줄에서 가장 많이 팔린 개당 판매가(ERP 현판가 추정)" })}
                          {dh("disc", "할인율", { rowSpan: 2 })}
                          <th className="border-l border-slate-200 px-2 py-1 text-center font-black" colSpan={showShare ? 4 : 2}>
                            금주 ({md(data.weekStart)}~{md(data.weekEnd)})
                          </th>
                          <th className="border-l border-slate-200 px-2 py-1 text-center font-black" colSpan={showShare ? 4 : 2}>
                            전주 ({md(data.prevStart)}~{md(data.prevEnd)})
                          </th>
                          <th className="border-l border-slate-200 px-2 py-1 text-center font-black" colSpan={2}>
                            GAP
                          </th>
                          {dh("growth", "신장률", { rowSpan: 2, className: `${TH} border-l border-slate-200` })}
                          {showOnline && (
                            <th className="border-l border-violet-200 px-2 py-1 text-center font-black text-violet-600" colSpan={5}>
                              온라인(참고) 금주 · 전주
                            </th>
                          )}
                          {g.prevYear && (
                            <th className="border-l border-slate-200 px-2 py-1 text-center font-black" colSpan={4}>
                              전년 ({md(data.lyStart)}~{md(data.lyEnd)}) · 러닝합산−전년
                            </th>
                          )}
                        </tr>
                        <tr>
                          {dh("inQty", "입고", { className: `${TH} border-l border-slate-200` })}
                          {dh("sold", "누적판매")}
                          {dh("sell", "판매율")}
                          {dh("stock", "재고")}
                          {stockDetail && (
                            <>
                              {dh("whStock", "물류")}
                              {dh("shopStock", "매장")}
                              {dh("amtC", "재고금액(소비자가)")}
                              {dh("amtN", "재고금액(현판가)")}
                            </>
                          )}
                          {(["cur", "prev"] as const).map((k) => (
                            <Fragment key={k}>
                              {dh(`${k}Qty`, "수량", { className: `${TH} border-l border-slate-200` })}
                              {dh(`${k}Amt`, "금액")}
                              {showShare && (
                                <>
                                  {dh(`${k}Amt`, `${g.group}비중`)}
                                  {dh(`${k}Amt`, "전체비중")}
                                </>
                              )}
                            </Fragment>
                          ))}
                          {dh("gapQty", "수량", { className: `${TH} border-l border-slate-200` })}
                          {dh("gapAmt", "금액")}
                          {showOnline && (
                            <>
                              {dh("onCurQty", "금주 수량", { className: `${TH} border-l border-violet-200 text-violet-600` })}
                              {dh("onCurAmt", "금주 금액", { className: `${TH} text-violet-600` })}
                              {dh("onPrevQty", "전주 수량", { className: `${TH} text-violet-600` })}
                              {dh("onPrevAmt", "전주 금액", { className: `${TH} text-violet-600` })}
                              {dh("onGrowth", "신장률", { className: `${TH} text-violet-600` })}
                            </>
                          )}
                          {g.prevYear && (
                            <>
                              {dh("lyQty", "수량", { className: `${TH} border-l border-slate-200` })}
                              {dh("lyAmt", "금액")}
                              {dh("runQty", "GAP 수량")}
                              {dh("runAmt", "GAP 금액")}
                            </>
                          )}
                        </tr>
                      </thead>
                      <tbody>
                        {sortRows(viewRows(g.rows), dSort).map((r: any) => {
                          const rg = growthOf(r.cur, r.prev);
                          return (
                            <tr key={r.style} className="border-t border-slate-100 hover:bg-slate-50">
                              <td className="px-2 py-1.5 text-center font-bold">{r.shipped}</td>
                              <td className="px-2 py-1.5">
                                <div className="flex items-center gap-2">
                                  <ProductThumb styleCode={r.style} size={32} />
                                  <div>
                                    <div className="font-black">
                                      {r.style}
                                      {r.merged?.length ? <span className="ml-1 rounded bg-violet-100 px-1 text-[10px] font-black text-violet-600" title="러닝 합산(구품번 포함)">+{r.merged.join(", ")}</span> : null}
                                    </div>
                                    <div className="max-w-[220px] truncate text-slate-500" title={r.name}>
                                      {r.name}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className={`${TD} border-l border-slate-100`}>{num(r.inQty || 0)}</td>
                              <td className={TD}>{num(r.sold || 0)}</td>
                              <td className={`${TD} font-black ${sellCls(sellThru(r), lowSell)}`} title={isLow(sellThru(r), lowSell) ? `판매율 ${Math.round(lowSell * 100)}% 미만 — 소진 필요` : undefined}>{pct1(sellThru(r))}</td>
                              <StockCells v={r} detail={stockDetail} muted />
                              <td className={TD}>{r.consumerPrice ? won(r.consumerPrice) : "-"}</td>
                              <td className={TD}>{r.currentPrice ? won(r.currentPrice) : "-"}</td>
                              <td className={TD}>{r.consumerPrice && r.currentPrice ? pct1(1 - r.currentPrice / r.consumerPrice) : "-"}</td>
                              <td className={`${TD} border-l border-slate-100`}>{num(r.cur.qty)}</td>
                              <td className={`${TD} font-black`}>{won(r.cur.amount)}</td>
                              {showShare && (
                                <>
                                  <td className={TD}>{pct1(share(r.cur.amount, g.cur.amount))}</td>
                                  <td className={TD}>{pct1(share(r.cur.amount, total.cur.amount))}</td>
                                </>
                              )}
                              <td className={`${TD} border-l border-slate-100 text-slate-500`}>{num(r.prev.qty)}</td>
                              <td className={`${TD} text-slate-500`}>{won(r.prev.amount)}</td>
                              {showShare && (
                                <>
                                  <td className={`${TD} text-slate-500`}>{pct1(share(r.prev.amount, g.prev.amount))}</td>
                                  <td className={`${TD} text-slate-500`}>{pct1(share(r.prev.amount, total.prev.amount))}</td>
                                </>
                              )}
                              <td className={`${TD} border-l border-slate-100 ${gColor(r.cur.qty - r.prev.qty)}`}>{signed(r.cur.qty - r.prev.qty)}</td>
                              <td className={`${TD} ${gColor(r.cur.amount - r.prev.amount)}`}>{signed(r.cur.amount - r.prev.amount)}</td>
                              <td className={`${TD} border-l border-slate-100 font-black ${gColor(rg.v)}`}>{rg.label}</td>
                              {showOnline && <OnlineCells cur={r.onCur} prev={r.onPrev} />}
                              {g.prevYear && (
                                <>
                                  <td className={`${TD} border-l border-slate-100`}>{r.prevYear ? num(r.prevYear.qty) : "-"}</td>
                                  <td className={TD}>{r.prevYear ? won(r.prevYear.amount) : "-"}</td>
                                  <td className={`${TD} ${gColor(r.runningGap?.qty ?? null)}`}>{r.runningGap ? signed(r.runningGap.qty) : ""}</td>
                                  <td className={`${TD} ${gColor(r.runningGap?.amount ?? null)}`}>{r.runningGap ? signed(r.runningGap.amount) : ""}</td>
                                </>
                              )}
                            </tr>
                          );
                        })}
                        <tr className="border-t-2 border-slate-200 bg-slate-50 font-black">
                          <td className="px-2 py-1.5" colSpan={2}>
                            합계 ({g.rows.length}종)
                          </td>
                          {(() => {
                            const gl = lifeOf(g.rows);
                            return (
                              <>
                                <td className={`${TD} border-l border-slate-100`}>{num(gl.inQty)}</td>
                                <td className={TD}>{num(gl.sold)}</td>
                                <td className={`${TD} ${sellCls(sellThru(gl), lowSell)}`}>{pct1(sellThru(gl))}</td>
                                <StockCells v={gl} detail={stockDetail} />
                              </>
                            );
                          })()}
                          <td className={TD} colSpan={3}></td>
                          <td className={`${TD} border-l border-slate-100`}>{num(g.cur.qty)}</td>
                          <td className={TD}>{won(g.cur.amount)}</td>
                          {showShare && (
                            <>
                              <td className={TD}></td>
                              <td className={TD}>{pct1(share(g.cur.amount, total.cur.amount))}</td>
                            </>
                          )}
                          <td className={`${TD} border-l border-slate-100`}>{num(g.prev.qty)}</td>
                          <td className={TD}>{won(g.prev.amount)}</td>
                          {showShare && (
                            <>
                              <td className={TD}></td>
                              <td className={TD}>{pct1(share(g.prev.amount, total.prev.amount))}</td>
                            </>
                          )}
                          <td className={`${TD} border-l border-slate-100 ${gColor(g.cur.qty - g.prev.qty)}`}>{signed(g.cur.qty - g.prev.qty)}</td>
                          <td className={`${TD} ${gColor(g.cur.amount - g.prev.amount)}`}>{signed(g.cur.amount - g.prev.amount)}</td>
                          <td className={`${TD} border-l border-slate-100 ${gColor(gr.v)}`}>{gr.label}</td>
                          {showOnline && <OnlineCells cur={g.onCur || { qty: 0, amount: 0 }} prev={g.onPrev || { qty: 0, amount: 0 }} />}
                          {g.prevYear && (
                            <>
                              <td className={`${TD} border-l border-slate-100`}>{g.prevYearTotal ? num(g.prevYearTotal.qty) : "-"}</td>
                              <td className={TD}>{g.prevYearTotal ? won(g.prevYearTotal.amount) : "-"}</td>
                              <td className={TD} colSpan={2}></td>
                            </>
                          )}
                        </tr>
                      </tbody>
                    </table>
                    {g.prevYear && !(data.dataDates?.ly || []).length && (
                      <div className="px-4 py-2 text-xs font-bold text-amber-700">
                        ⚠ 대시보드 판매이력에 {md(data.lyStart)}~{md(data.lyEnd)}(작년) 데이터가 없어 전년 칸이 비어 있어요.
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
          <p className="text-[11px] text-slate-400">
            * 현판가는 ERP 현판가 메뉴 값이 아니라, 그 주 실제 판매 줄에서 가장 많이 팔린 개당 판매가예요(쿠폰·1+1 등 행사가가 섞이면 다를 수 있음). 소비자가는 PIP 판매가. 생산(입고)·누적판매·재고는 PIP 최신(어제 기준, 전 채널) 값이라 위 주간 기간과 상관없이 지금 상태예요. 판매율 = 누적판매 ÷ 입고(위 "판매율 ○% 미만 강조" 기준보다 낮으면 빨간색 — 소진 필요). 재고 = 물류(온·오프) + 매장·채널 합계, 재고금액 = 합계재고 × 소비자가 / × 현판가(그 주 판매가 없으면 소비자가).
          </p>
        </>
      )}
    </div>
  );
}
