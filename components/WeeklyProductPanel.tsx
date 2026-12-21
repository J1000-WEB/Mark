"use client";

// MARK 2026-11-18: 상품탭 "주간데이터" — 팀 "주간판매데이터" 엑셀의 품번구분/컬러구분 자동판. 계산 기준은 lib/weeklyProductReport.ts 맨 위 주석.
import { Fragment, useEffect, useMemo, useState } from "react";
import WeeklySizePanel from "@/components/WeeklySizePanel";

type Row = any;
const num = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "" : Math.round(v).toLocaleString("ko-KR"));
const pct = (v: number | null | undefined, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? "" : `${(v * 100).toFixed(d)}%`);
const wk = (v: number) => (Number.isFinite(v) ? v.toFixed(1) : "");
function addDays(ymd: string, d: number) {
  const x = new Date(`${ymd}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + d);
  return x.toISOString().slice(0, 10);
}
const md = (s: string) => (s ? `${Number(s.slice(5, 7))}.${s.slice(8, 10)}` : "");
const SECTIONS = ["카테고리", "가격", "라이프사이클", "랭킹", "금액판매", "수량판매", "온라인", "재고"] as const;
const GRADES = ["S", "A", "B", "C"] as const;
const TH = "whitespace-nowrap border-b border-slate-200 px-1.5 py-1 text-right font-black";
const TD = "whitespace-nowrap px-1.5 py-1 text-right tabular-nums";
const PAGE = 200;

function buildRows(rawRows: Row[], stores: any[], merge: boolean, mainMap: Map<string, string>, mode: "style" | "color"): Row[] {
  if (!merge || !mainMap.size) return rawRows.filter((r) => !r.extra);
    const groups = new Map<string, Row[]>();
    for (const r of rawRows) {
      const main = mainMap.get(r.style) || r.style;
      const g = `${main}|${mode === "color" ? r.color : ""}`;
      (groups.get(g) || groups.set(g, []).get(g)!).push(r);
    }
    const out: Row[] = [];
    for (const list of groups.values()) {
      if (list.length === 1) {
        if (!list[0].extra) out.push(list[0]);
        continue;
      }
      if (list.every((r) => r.extra)) continue;
      // 표시 기준 = 새 품번(재런칭 쪽) 줄, 없으면 이번 주 판매 많은 줄
      const base = list.find((r) => mainMap.has(r.style)) || [...list].sort((a, b) => b.amt[0] - a.amt[0])[0];
      const others = list.filter((r) => r !== base).map((r) => r.style);
      const sum = (fn: (r: Row) => number) => list.reduce((a, r) => a + (fn(r) || 0), 0);
      out.push({
        ...base,
        k: `M:${base.k}`,
        merged: [...new Set(others)],
        relaunch: true,
        plan: sum((r) => r.plan),
        inQty: sum((r) => r.inQty),
        sold: sum((r) => r.sold),
        stock: sum((r) => r.stock),
        amt: [sum((r) => r.amt[0]), sum((r) => r.amt[1])],
        cumAmt: sum((r) => r.cumAmt),
        cumQty: sum((r) => r.cumQty),
        share: sum((r) => r.share),
        qty: [0, 1, 2, 3].map((i) => sum((r) => r.qty[i])),
        onl: [0, 1, 2, 3].map((i) => sum((r) => r.onl?.[i] || 0)),
        totalStock: sum((r) => r.totalStock),
        wh: sum((r) => r.wh),
        storeStockSum: sum((r) => r.storeStockSum),
        stores: base.stores.map((_: any, i: number) => [0, sum((r) => r.stores[i][1]), sum((r) => r.stores[i][2])]),
        _needRank: true,
      });
    }
    // 순위 다시 계산(전사=금액, 매장=수량, 같은 값은 같은 순위)
    const rankBy = (val: (r: Row) => number) => {
      const arr = out.map((r) => val(r)).filter((v) => v > 0).sort((a, b) => b - a);
      const first = new Map<number, number>();
      arr.forEach((v, i) => !first.has(v) && first.set(v, i + 1));
      const last = arr.length + 1;
      return (r: Row) => (val(r) > 0 ? first.get(val(r))! : last);
    };
    const r0 = rankBy((r) => r.amt[0]);
    const r1 = rankBy((r) => r.amt[1]);
    const sr = stores.map((_, i) => rankBy((r) => r.stores[i][1]));
    return out.map((r) => ({
      ...r,
      rank: r0(r),
      prevRank: r1(r),
      stores: r.stores.map((x: number[], i: number) => [x[1] > 0 ? sr[i](r) : 0, x[1], x[2]]),
    }));
}
function filterRows(rows: Row[], f: any): Row[] {
  const q = f.q.trim().toUpperCase();
    return rows.filter(
      (r) =>
        (!f.year || r.year === f.year) &&
        (!f.season || r.season === f.season) &&
        (!f.cat || r.cat === f.cat) &&
        (!f.item || r.item === f.item) &&
        (!f.relaunch || r.relaunch) &&
        (!f.lineup || r.lineup === f.lineup) &&
        (!f.salesOnly || r.qty?.[0] > 0) &&
        (!q || r.style.includes(q) || (r.merged || []).some((x: string) => x.includes(q)) || String(r.name).toUpperCase().includes(q) || `${r.style}${r.color}`.includes(q))
    ).sort((a, b) => (b.amt?.[0] || 0) - (a.amt?.[0] || 0) || (b.qty?.[0] || 0) - (a.qty?.[0] || 0) || (b.totalStock || 0) - (a.totalStock || 0));
    // MARK 2026-11-19: 기본 정렬 = 주간 판매금액 높은 순(같으면 수량, 재고 순)
}
function calcTotals(filtered: Row[], stores: any[]) {
  const s = (fn: (r: Row) => number) => filtered.reduce((a, r) => a + (fn(r) || 0), 0);
    return {
      plan: s((r) => r.plan),
      inQty: s((r) => r.inQty),
      sold: s((r) => r.sold),
      stock: s((r) => r.stock),
      amt0: s((r) => r.amt[0]),
      amt1: s((r) => r.amt[1]),
      cumAmt: s((r) => r.cumAmt),
      qty: [0, 1, 2, 3].map((i) => s((r) => r.qty[i])),
      onl: [0, 1, 2, 3].map((i) => s((r) => r.onl?.[i] || 0)),
      totalStock: s((r) => r.totalStock),
      wh: s((r) => r.wh),
      store: s((r) => r.storeStockSum),
      stores: stores.map((_, i) => [s((r) => r.stores[i][1]), s((r) => r.stores[i][2])]),
    };
}

export default function WeeklyProductPanel() {
  const [week, setWeek] = useState("");
  const [mode, setMode] = useState<"style" | "color" | "size">("style");
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [nonce, setNonce] = useState(0);
  const [refresh, setRefresh] = useState(false);
  const [show, setShow] = useState<Record<string, boolean>>({ 카테고리: true, 가격: false, 라이프사이클: true, 랭킹: true, 금액판매: true, 수량판매: true, 온라인: false, 재고: true });
  const [grades, setGrades] = useState<Record<string, boolean>>({ S: true, A: true, B: false, C: false });
  const [f, setF] = useState({ year: "", season: "", cat: "", item: "", q: "", relaunch: false, lineup: "", salesOnly: false });
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    if (mode === "size") return;
    let alive = true;
    setLoading(true);
    setError("");
    const qs = new URLSearchParams({ mode });
    if (week) qs.set("week", week);
    if (refresh) qs.set("refresh", "1");
    fetch(`/api/weekly-product?${qs}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        if (j.ok) setData(j);
        else setError(j.error || "불러오지 못했어요.");
      })
      .catch(() => alive && setError("불러오지 못했어요."))
      .finally(() => {
        if (alive) {
          setLoading(false);
          setRefresh(false);
        }
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week, mode, nonce]);

  // MARK 2026-11-19: 러닝 합산 — 러닝 재런칭 품번(예: 에센셜 크루넥 가디건 WBD3L04501 → GF7LKC501)을 한 줄로 합쳐 판매·재고를 합산.
  // 연결은 MARK_DB 상품_기준표 "재런칭"(새 품번 → 통합 품번, ERP main_sty_cd와 같음). 합친 뒤 전사·매장 순위는 다시 계산.
  const [merge, setMerge] = useState(true);
  const [openMerged, setOpenMerged] = useState<Record<string, boolean>>({}); // 합쳐진 예전 품번 펼침(기본 닫힘)
  const [mainMap, setMainMap] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    try {
      const v = localStorage.getItem("weeklyMergeRunning");
      if (v === "0") setMerge(false);
    } catch {}
    fetch("/api/product-refs")
      .then((r) => r.json())
      .then((j) => j.ok && setMainMap(new Map(j.items.filter((x: any) => x.kind === "재런칭" && x.value).map((x: any) => [x.style, String(x.value).toUpperCase()]))))
      .catch(() => {});
  }, []);
  // MARK 2026-12-21 소천님: 온라인 판매(참고) — 온·오프 물류재고가 합쳐진 뒤 "재고가 매장에 묶여 온라인 매출이 안 나온다"를 확인하려고.
  // 보기에서 "온라인"을 켜면 그 주·2주전 온라인 채널("온라인_…", PIP 보관) 판매를 품번/컬러별로 붙임(오프라인 합계·랭킹엔 안 넣음).
  const [onl, setOnl] = useState<any>(null);
  const [onlBusy, setOnlBusy] = useState(false);
  useEffect(() => {
    if (!show.온라인 || !data?.weekStart || mode === "size") return;
    if (onl?.weekStart === data.weekStart) return;
    setOnlBusy(true);
    fetch(`/api/weekly-product?online=1&week=${data.weekStart}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => j.ok && setOnl(j))
      .catch(() => {})
      .finally(() => setOnlBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [show.온라인, data?.weekStart, mode]);
  const rawRows: Row[] = useMemo(() => {
    const rs: Row[] = data?.rows || [];
    if (!onl || onl.weekStart !== data?.weekStart) return rs;
    return rs.map((r) => ({ ...r, onl: (mode === "color" ? onl.color[`${r.style}|${r.color}`] : onl.style[r.style]) || [0, 0, 0, 0] }));
  }, [data, onl, mode]);
  const stores: any[] = data?.stores || [];
  const rows: Row[] = useMemo(() => buildRows(rawRows, stores, merge, mainMap, mode === "size" ? "style" : mode), [rawRows, merge, mainMap, mode, stores]);
  const opts = useMemo(() => {
    const u = (k: string) => [...new Set(rows.map((r) => r[k]).filter(Boolean))].sort();
    return { year: u("year"), season: u("season"), cat: u("cat"), item: u("item"), lineup: u("lineup") };
  }, [rows]);
  const filtered = useMemo(() => filterRows(rows, f), [rows, f]);
  useEffect(() => setLimit(PAGE), [f, mode, week]);

  const totals = useMemo(() => calcTotals(filtered, stores), [filtered, stores]);

  // 랭킹 3칸(각 44px)을 맨 왼쪽에 고정하고 품번은 그 오른쪽에 고정
  const PL = show.랭킹 ? "left-[132px]" : "left-0";
  // MARK 2026-11-20 소천님: 품명까지 틀고정 — 품번 110px · 컬러 72px(컬러구분) · 품명 170px 고정폭
  const BASE = show.랭킹 ? 132 : 0;
  const W_STYLE = 110, W_COLOR = 72, W_NAME = 170;
  const leftColor = BASE + W_STYLE;
  const leftName = BASE + W_STYLE + (mode === "color" ? W_COLOR : 0);
  const shownStores = stores.map((s, i) => ({ ...s, i })).filter((s) => grades[s.grade]);
  const weekStart = data?.weekStart || "";
  // MARK 2026-11-20: 그 주 서울 평균기온 vs 전년 같은 주(−364일) — 날씨 기록(실측, 전년은 Open-Meteo 과거자료)
  const [wx, setWx] = useState<any[]>([]);
  useEffect(() => {
    fetch("/api/weather", { cache: "no-store" }).then((r) => r.json()).then((j) => setWx((j.records || []).filter((w: any) => w.source === "actual" && (!w.region || w.region === "서울")))).catch(() => {});
  }, []);
  const wxAvg = (s: string) => {
    if (!s) return null;
    const e = addDays(s, 6);
    const xs = wx.filter((w) => w.date >= s && w.date <= e && (w.maxTemp || w.minTemp));
    return xs.length ? xs.reduce((a, w) => a + (Number(w.maxTemp) + Number(w.minTemp)) / 2, 0) / xs.length : null;
  };
  const tNow = wxAvg(weekStart), tLy = weekStart ? wxAvg(addDays(weekStart, -364)) : null;
  const sel = "rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold";

  // MARK 2026-12-03 소천님: 엑셀 다운로드 — 지금 화면 그대로(필터·러닝 합산·보기 섹션·매장 등급), 수식 없이 값만, 섹션별 색
  const [xlBusy, setXlBusy] = useState(false);
  async function downloadExcel() {
    if (!data) return;
    setXlBusy(true);
    try {
      const ExcelJS = (await import("exceljs")).default;
      const wb = new ExcelJS.Workbook();
      // 2026-12-03 소천님: 품번구분·컬러구분 두 시트를 한 번에 — 지금 안 보고 있는 쪽은 같은 주로 불러와서 같은 필터·러닝 합산 적용
      const addSheet = (sm: "style" | "color", d: any, fl: Row[], tt: ReturnType<typeof calcTotals>) => {
        const ws = wb.addWorksheet(sm === "style" ? "품번구분" : "컬러구분");
        const ss = (d.stores || []).map((x: any, i: number) => ({ ...x, i })).filter((x: any) => grades[x.grade]);
        const fill = (argb: string) => ({ type: "pattern" as const, pattern: "solid" as const, fgColor: { argb } });
        const thin = { style: "thin" as const, color: { argb: "FFD9DEE5" } };
        const border = { top: thin, bottom: thin, left: thin, right: thin };
        // 섹션 색: [머리 진한색, 머리 연한색, 몸 연한색(없으면 흰색)]
        const SEC: Record<string, [string, string, string]> = {
          랭킹: ["FF334155", "FFE2E8F0", "FFF8FAFC"],
          상품: ["FF1E293B", "FFE2E8F0", ""],
          카테고리: ["FF64748B", "FFF1F5F9", ""],
          가격: ["FF0F766E", "FFCCFBF1", ""],
          라이프사이클: ["FF7C3AED", "FFEDE9FE", ""],
          금액판매: ["FF1D4ED8", "FFDBEAFE", "FFF5F9FF"],
          수량판매: ["FF0369A1", "FFE0F2FE", ""],
          온라인: ["FF7E22CE", "FFF3E8FF", ""],
          재고: ["FFB45309", "FFFEF3C7", ""],
          S: ["FF7C3AED", "FFEDE9FE", ""],
          A: ["FF2563EB", "FFDBEAFE", ""],
          B: ["FF059669", "FFD1FAE5", ""],
          C: ["FF64748B", "FFF1F5F9", ""],
        };
        type Col = { sec: string; group: string; h: string; w: number; v: (r: Row) => any; t?: (r: Row) => any; fmt?: string; color?: (r: Row) => string | undefined; bold?: boolean };
        const N = "#,##0", P = "0%", P1 = "0.0%", W = "0.0";
        const nz = (x: number) => (x ? x : null);
        const cols: Col[] = [];
        if (show.랭킹) {
          cols.push({ sec: "랭킹", group: "랭킹", h: "랭킹", w: 6, v: (r) => (r.qty[0] || r.amt[0] ? r.rank : null), bold: true });
          cols.push({ sec: "랭킹", group: "랭킹", h: "전주", w: 6, v: (r) => (r.amt[1] ? r.prevRank : null) });
          cols.push({
            sec: "랭킹", group: "랭킹", h: "변동", w: 6,
            v: (r) => { const u = r.prevRank - r.rank; return r.amt[0] && r.amt[1] ? (u > 0 ? `▲${u}` : u < 0 ? `▼${-u}` : "-") : ""; },
            color: (r) => { const u = r.prevRank - r.rank; return u > 0 ? "FF2563EB" : u < 0 ? "FFE11D48" : "FF94A3B8"; },
          });
        }
        cols.push({ sec: "상품", group: "상품", h: "품번", w: 24, v: (r) => r.style + (r.merged?.length ? ` (+${r.merged.join(", ")})` : ""), bold: true });
        if (sm === "color") cols.push({ sec: "상품", group: "상품", h: "컬러", w: 12, v: (r) => `${r.color} ${r.colorName || ""}`.trim() });
        cols.push({ sec: "상품", group: "상품", h: "품명", w: 28, v: (r) => r.name });
        if (show.카테고리)
          for (const [h, k, w] of [["년도", "year", 6], ["시즌", "season", 10], ["품목", "cat", 10], ["복종", "bok", 10], ["아이템", "item", 12]] as const) cols.push({ sec: "카테고리", group: "카테고리", h, w, v: (r) => r[k] });
        if (show.카테고리) {
          cols.push({ sec: "카테고리", group: "카테고리", h: "재런칭", w: 8, v: (r) => (r.relaunch ? "재런칭" : ""), color: () => "FF7C3AED" });
          cols.push({ sec: "카테고리", group: "카테고리", h: "라인업", w: 16, v: (r) => r.lineup || "", color: () => "FF2563EB" });
        }
        if (show.가격) {
          cols.push({ sec: "가격", group: "상품가격", h: "원가", w: 9, v: (r) => nz(r.cost), fmt: N });
          cols.push({ sec: "가격", group: "상품가격", h: "TAG가", w: 9, v: (r) => nz(r.tag), fmt: N });
          cols.push({ sec: "가격", group: "상품가격", h: "판매가", w: 9, v: (r) => nz(r.price), fmt: N });
          cols.push({ sec: "가격", group: "상품가격", h: "OFF가", w: 9, v: (r) => nz(Math.round(r.price * 0.9)), fmt: N });
          cols.push({ sec: "가격", group: "상품가격", h: "프로모션가", w: 10, v: (r) => nz(Math.round(r.price * 0.8)), fmt: N });
        }
        if (show.라이프사이클) {
          cols.push({ sec: "라이프사이클", group: "제품라이프사이클", h: "기획", w: 8, v: (r) => nz(r.plan), fmt: N });
          cols.push({ sec: "라이프사이클", group: "제품라이프사이클", h: "입고%", w: 7, v: (r) => (r.plan ? r.inQty / r.plan : null), fmt: P });
          cols.push({ sec: "라이프사이클", group: "제품라이프사이클", h: "입고", w: 8, v: (r) => nz(r.inQty), fmt: N });
          cols.push({ sec: "라이프사이클", group: "제품라이프사이클", h: "판매", w: 8, v: (r) => nz(r.sold), fmt: N });
          cols.push({ sec: "라이프사이클", group: "제품라이프사이클", h: "재고", w: 8, v: (r) => nz(r.stock), fmt: N });
          cols.push({ sec: "라이프사이클", group: "제품라이프사이클", h: "판매%", w: 7, v: (r) => (r.inQty ? r.sold / r.inQty : null), fmt: P });
        }
        if (show.금액판매) {
          cols.push({ sec: "금액판매", group: "금액판매", h: "주간", w: 12, v: (r) => nz(r.amt[0]), fmt: N, bold: true });
          cols.push({ sec: "금액판매", group: "금액판매", h: "2주전", w: 12, v: (r) => nz(r.amt[1]), fmt: N });
          cols.push({ sec: "금액판매", group: "금액판매", h: "누계", w: 13, v: (r) => nz(r.cumAmt), fmt: N });
          cols.push({ sec: "금액판매", group: "금액판매", h: "비중", w: 7, v: (r) => r.share || null, fmt: P1 });
        }
        if (show.수량판매) ["주간", "2주전", "3주전", "4주전"].forEach((h, i) => cols.push({ sec: "수량판매", group: "수량판매", h, w: 7, v: (r) => nz(r.qty[i]), fmt: N, bold: i === 0 }));
        if (show.온라인 && onl) {
          cols.push({ sec: "온라인", group: "온라인(참고)", h: "주간수량", w: 8, v: (r) => nz(r.onl?.[0] || 0), fmt: N, bold: true });
          cols.push({ sec: "온라인", group: "온라인(참고)", h: "주간금액", w: 11, v: (r) => nz(r.onl?.[1] || 0), fmt: N });
          cols.push({ sec: "온라인", group: "온라인(참고)", h: "2주전수량", w: 8, v: (r) => nz(r.onl?.[2] || 0), fmt: N });
          cols.push({ sec: "온라인", group: "온라인(참고)", h: "2주전금액", w: 11, v: (r) => nz(r.onl?.[3] || 0), fmt: N });
          cols.push({ sec: "온라인", group: "온라인(참고)", h: "온라인비중", w: 8, v: (r) => (r.onl?.[1] + r.amt[0] > 0 ? r.onl[1] / (r.onl[1] + r.amt[0]) : null), fmt: P });
        }
        if (show.재고) {
          cols.push({ sec: "재고", group: "재고", h: "총재고", w: 8, v: (r) => nz(r.totalStock), fmt: N });
          cols.push({ sec: "재고", group: "재고", h: "물류", w: 8, v: (r) => nz(r.wh), fmt: N });
          cols.push({ sec: "재고", group: "재고", h: "점포", w: 8, v: (r) => nz(r.storeStockSum), fmt: N });
          cols.push({ sec: "재고", group: "재고", h: "주수", w: 6, v: (r) => (r.qty[0] > 0 ? r.wh / r.qty[0] : null), fmt: W });
        }
        for (const st of ss) {
          const g = `${st.name} (${st.grade})`;
          const i = st.i;
          cols.push({ sec: st.grade, group: g, h: "RANK", w: 6, v: (r) => r.stores[i][0] || null });
          cols.push({
            sec: st.grade, group: g, h: "전사비", w: 6, v: (r) => (r.stores[i][0] ? r.rank - r.stores[i][0] : null),
            color: (r) => { const d = r.stores[i][0] ? r.rank - r.stores[i][0] : 0; return d > 0 ? "FF2563EB" : d < 0 ? "FFE11D48" : "FF94A3B8"; },
          });
          cols.push({ sec: st.grade, group: g, h: "판매", w: 6, v: (r) => nz(r.stores[i][1]), fmt: N });
          cols.push({ sec: st.grade, group: g, h: "재고", w: 6, v: (r) => nz(r.stores[i][2]), fmt: N, color: (r) => (r.stores[i][2] < 0 ? "FFE11D48" : undefined) });
          cols.push({ sec: st.grade, group: g, h: "주수", w: 6, v: (r) => (r.stores[i][1] > 0 ? r.stores[i][2] / r.stores[i][1] : null), fmt: W });
        }

        // 제목 3줄
        const title = ws.addRow([`주간판매데이터 ${sm === "style" ? "품번구분" : "컬러구분(올해 상품)"} · ${d.weekStart} ~ ${d.weekEnd}`]);
        title.font = { bold: true, size: 14, color: { argb: "FF0F172A" } };
        const flt = [f.year && `년도 ${f.year}`, f.season && `시즌 ${f.season}`, f.cat && `품목 ${f.cat}`, f.item && `아이템 ${f.item}`, f.lineup && `라인업 ${f.lineup}`, f.relaunch && "재런칭만", f.salesOnly && "이번 주 판매 있는 것만", f.q && `검색 "${f.q}"`, merge && "러닝 합산"].filter(Boolean).join(" · ");
        ws.addRow([`오프라인 실판매(매장주문/반품·온라인 제외) · 랭킹=전사 주간 판매금액, 매장 RANK=매장 주간 판매수량 · 재고 기준일 ${d.stockDate || "-"}${tNow != null ? ` · 서울 평균기온 ${tNow.toFixed(1)}°C${tLy != null ? `(전년 ${tLy.toFixed(1)}°C)` : ""}` : ""}`]).font = { size: 9, color: { argb: "FF64748B" } };
        ws.addRow([`${fl.length.toLocaleString()}개${flt ? ` · ${flt}` : ""}`]).font = { size: 9, color: { argb: "FF64748B" } };

        // 머리 2줄(섹션 묶음 + 항목)
        const r4 = ws.addRow(cols.map((c) => c.group));
        const r5 = ws.addRow(cols.map((c) => c.h));
        let start = 1;
        for (let i = 1; i <= cols.length; i++) {
          if (i === cols.length || cols[i].group !== cols[start - 1].group) {
            if (i > start) ws.mergeCells(4, start, 4, i);
            start = i + 1;
          }
        }
        cols.forEach((c, i) => {
          const [dark, light] = SEC[c.sec];
          const a = r4.getCell(i + 1);
          a.fill = fill(dark); a.font = { bold: true, color: { argb: "FFFFFFFF" } }; a.alignment = { horizontal: "center", vertical: "middle" }; a.border = border;
          const b = r5.getCell(i + 1);
          b.fill = fill(light); b.font = { bold: true, size: 9, color: { argb: "FF1E293B" } }; b.alignment = { horizontal: "center", vertical: "middle" }; b.border = border;
        });
        r4.height = 20;

        // 합계 줄(값만)
        const tot: Record<string, any> = {
          "제품라이프사이클|기획": tt.plan, "제품라이프사이클|입고%": tt.plan ? tt.inQty / tt.plan : null, "제품라이프사이클|입고": tt.inQty,
          "제품라이프사이클|판매": tt.sold, "제품라이프사이클|재고": tt.stock, "제품라이프사이클|판매%": tt.inQty ? tt.sold / tt.inQty : null,
          "금액판매|주간": tt.amt0, "금액판매|2주전": tt.amt1, "금액판매|누계": tt.cumAmt, "금액판매|비중": d.total?.amt?.[0] ? tt.amt0 / d.total.amt[0] : null,
          "수량판매|주간": tt.qty[0], "수량판매|2주전": tt.qty[1], "수량판매|3주전": tt.qty[2], "수량판매|4주전": tt.qty[3],
          "온라인(참고)|주간수량": tt.onl[0], "온라인(참고)|주간금액": tt.onl[1], "온라인(참고)|2주전수량": tt.onl[2], "온라인(참고)|2주전금액": tt.onl[3],
          "온라인(참고)|온라인비중": tt.onl[1] + tt.amt0 > 0 ? tt.onl[1] / (tt.onl[1] + tt.amt0) : null,
          "재고|총재고": tt.totalStock, "재고|물류": tt.wh, "재고|점포": tt.store, "재고|주수": tt.qty[0] > 0 ? tt.wh / tt.qty[0] : null,
        };
        for (const st of ss) {
          const g = `${st.name} (${st.grade})`;
          tot[`${g}|판매`] = tt.stores[st.i][0];
          tot[`${g}|재고`] = tt.stores[st.i][1];
          tot[`${g}|주수`] = tt.stores[st.i][0] > 0 ? tt.stores[st.i][1] / tt.stores[st.i][0] : null;
        }
        const nameCol = cols.findIndex((c) => c.h === "품번");
        const tr = ws.addRow(cols.map((c, i) => (i === nameCol ? `합계 (${fl.length.toLocaleString()}개)` : tot[`${c.group}|${c.h}`] ?? null)));
        cols.forEach((c, i) => {
          const cell = tr.getCell(i + 1);
          cell.fill = fill("FFFEF3C7"); cell.font = { bold: true }; cell.border = border;
          if (c.fmt) cell.numFmt = c.fmt;
        });
        ws.views = [{ state: "frozen", xSplit: cols.findIndex((c) => c.h === "품명") + 1, ySplit: 6 }];

        // 본문
        fl.forEach((r, ri) => {
          const row = ws.addRow(cols.map((c) => { const x = c.v(r); return x === undefined ? null : x; }));
          cols.forEach((c, i) => {
            const cell = row.getCell(i + 1);
            const body = SEC[c.sec][2];
            if (body) cell.fill = fill(body);
            else if (ri % 2 === 1) cell.fill = fill("FFFAFAFB");
            cell.border = border;
            if (c.fmt) cell.numFmt = c.fmt;
            const color = c.color?.(r);
            if (color || c.bold) cell.font = { ...(color ? { color: { argb: color } } : {}), ...(c.bold ? { bold: true } : {}) };
            if (c.h === "변동" || c.h === "전사비" || c.h === "RANK" || c.h === "랭킹" || c.h === "전주") cell.alignment = { horizontal: "center" };
          });
          // 주간 판매 TOP10은 랭킹 칸 노랑
          if (r.rank && r.rank <= 10 && (r.qty[0] || r.amt[0])) {
            const ci = cols.findIndex((c) => c.h === "랭킹");
            if (ci >= 0) row.getCell(ci + 1).fill = fill("FFFDE68A");
          }
        });
        cols.forEach((c, i) => (ws.getColumn(i + 1).width = c.w));
        ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: cols.length } };
      };
      if (mode === "size") return;
      const other: "style" | "color" = mode === "style" ? "color" : "style";
      const od = await fetch(`/api/weekly-product?${new URLSearchParams({ mode: other, week: data.weekStart })}`, { cache: "no-store" }).then((r) => r.json());
      if (!od?.ok) throw new Error(od?.error || "다른 구분 데이터를 못 불러왔어요");
      const odRows = onl && show.온라인 ? (od.rows || []).map((r: Row) => ({ ...r, onl: (other === "color" ? onl.color[`${r.style}|${r.color}`] : onl.style[r.style]) || [0, 0, 0, 0] })) : od.rows || [];
      const oRows = buildRows(odRows, od.stores || [], merge, mainMap, other);
      const oFl = filterRows(oRows, f);
      const oTt = calcTotals(oFl, od.stores || []);
      const sheets: [("style" | "color"), any, Row[], ReturnType<typeof calcTotals>][] = [
        [mode as "style" | "color", data, filtered, totals],
        [other, od, oFl, oTt],
      ];
      sheets.sort((a, b) => (a[0] === "style" ? -1 : 1) - (b[0] === "style" ? -1 : 1));
      for (const [sm, d, fl, tt] of sheets) addSheet(sm, d, fl, tt);
      const buf = await wb.xlsx.writeBuffer();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
      a.download = `주간판매데이터_${data.weekStart}.xlsx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e: any) {
      window.alert(`엑셀 만들기 실패: ${e?.message || e}`);
    }
    setXlBusy(false);
  }

  return (
    <div className="mt-6 space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-black text-slate-400">WEEKLY SALES DATA</p>
          <h2 className="text-2xl font-black tracking-tight">
            주간판매데이터 {data ? `(${md(data.weekStart)}~${md(data.weekEnd)})` : ""}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            오프라인 실판매(매장주문/반품·온라인 제외) · 랭킹=전사 주간 판매금액, 매장 RANK=매장 주간 판매수량 · 상품/가격/재고=PIP
            {data?.stockDate ? `(재고 기준일 ${data.stockDate})` : ""}
          </p>
          {tNow != null && (
            <p className="mt-1 text-xs font-bold text-slate-600">
              🌡 주간 평균기온(서울) {tNow.toFixed(1)}°C
              {tLy != null && (
                <>
                  {" "}· 전년 같은 주 {tLy.toFixed(1)}°C ·{" "}
                  <span className={tNow - tLy >= 0 ? "text-rose-600" : "text-blue-600"}>
                    전년比 {tNow - tLy >= 0 ? "+" : ""}{(tNow - tLy).toFixed(1)}°C
                  </span>
                </>
              )}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-slate-200 bg-white p-0.5">
            {(["style", "color", "size"] as const).map((m) => (
              <button key={m} type="button" onClick={() => setMode(m)} className={`rounded-lg px-3 py-1.5 text-sm font-black ${mode === m ? "bg-slate-900 text-white" : "text-slate-500"}`}>
                {m === "style" ? "품번구분" : m === "color" ? "컬러구분(올해 상품)" : "사이즈별·결품"}
              </button>
            ))}
          </div>
          <button type="button" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-black" onClick={() => weekStart && setWeek(addDays(weekStart, -7))}>
            ◀ 전주
          </button>
          <input type="date" value={week || weekStart} onChange={(e) => e.target.value && setWeek(e.target.value)} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold" />
          <button type="button" className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-black" onClick={() => weekStart && setWeek(addDays(weekStart, 7))}>
            다음주 ▶
          </button>
          {mode !== "size" && <button
            type="button"
            disabled={loading || !data || xlBusy}
            onClick={downloadExcel}
            className="rounded-xl bg-emerald-600 px-3 py-2 text-sm font-black text-white disabled:opacity-50"
            title="품번구분·컬러구분 두 시트(지금 필터·러닝 합산·보기 섹션·매장 등급 그대로)"
          >
            {xlBusy ? "만드는 중…" : "⬇ 엑셀"}
          </button>}
          {mode !== "size" && <button
            type="button"
            disabled={loading}
            onClick={() => {
              if (!window.confirm("다시 계산하면 저장된 결과(월요일 아침 재고 기준)가 지금 재고 기준으로 바뀌어요. 계속할까요?")) return;
              setRefresh(true);
              setNonce((x) => x + 1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-black text-slate-500 disabled:opacity-50"
            title="저장된 결과 대신 지금 데이터로 다시 계산(1분 정도) — 재고가 지금 기준으로 바뀜"
          >
            다시 계산
          </button>}
        </div>
      </div>

      {mode === "size" && <WeeklySizePanel week={week || weekStart || ""} />}
      {/* 필터·보기 */}
      {mode !== "size" && <>
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2">
        <select className={sel} value={f.year} onChange={(e) => setF({ ...f, year: e.target.value })}>
          <option value="">년도 전체</option>
          {opts.year.map((v) => <option key={v}>{v}</option>)}
        </select>
        <select className={sel} value={f.season} onChange={(e) => setF({ ...f, season: e.target.value })}>
          <option value="">시즌 전체</option>
          {opts.season.map((v) => <option key={v}>{v}</option>)}
        </select>
        <select className={sel} value={f.cat} onChange={(e) => setF({ ...f, cat: e.target.value })}>
          <option value="">품목 전체</option>
          {opts.cat.map((v) => <option key={v}>{v}</option>)}
        </select>
        <select className={sel} value={f.item} onChange={(e) => setF({ ...f, item: e.target.value })}>
          <option value="">아이템 전체</option>
          {opts.item.map((v) => <option key={v}>{v}</option>)}
        </select>
        <select className={sel} value={f.lineup} onChange={(e) => setF({ ...f, lineup: e.target.value })}>
          <option value="">라인업 전체</option>
          {opts.lineup.map((v) => <option key={v}>{v}</option>)}
        </select>
        <label className="flex items-center gap-1 text-xs font-bold">
          <input type="checkbox" checked={f.relaunch} onChange={(e) => setF({ ...f, relaunch: e.target.checked })} /> 재런칭만
        </label>
        <label className="flex items-center gap-1 rounded-lg bg-violet-50 px-1.5 py-0.5 text-xs font-black text-violet-700" title="러닝 재런칭 품번(예전 품번 + 새 품번)을 한 줄로 합쳐서 판매·재고를 합산">
          <input
            type="checkbox"
            checked={merge}
            onChange={(e) => {
              setMerge(e.target.checked);
              try {
                localStorage.setItem("weeklyMergeRunning", e.target.checked ? "1" : "0");
              } catch {}
            }}
          />{" "}
          러닝 합산
        </label>
        <label className="flex items-center gap-1 text-xs font-bold">
          <input type="checkbox" checked={f.salesOnly} onChange={(e) => setF({ ...f, salesOnly: e.target.checked })} /> 이번 주 판매 있는 것만
        </label>
        <input value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} placeholder="품번·품명 검색" className="w-36 rounded-lg border border-slate-200 px-2 py-1 text-xs" />
        <span className="mx-1 h-5 w-px bg-slate-200" />
        <span className="text-[11px] font-black text-slate-400">보기</span>
        {SECTIONS.map((s) => (
          <label key={s} className={`flex cursor-pointer items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-bold ${show[s] ? "bg-slate-100" : "text-slate-400"}`}>
            <input type="checkbox" className="h-3 w-3" checked={!!show[s]} onChange={() => setShow({ ...show, [s]: !show[s] })} />
            {s}
          </label>
        ))}
        <span className="text-[11px] font-black text-slate-400">매장</span>
        {GRADES.map((g) => (
          <label key={g} className={`flex cursor-pointer items-center gap-1 rounded-lg px-1.5 py-0.5 text-[11px] font-bold ${grades[g] ? "bg-slate-100" : "text-slate-400"}`}>
            <input type="checkbox" className="h-3 w-3" checked={!!grades[g]} onChange={() => setGrades({ ...grades, [g]: !grades[g] })} />
            {g}등급
          </label>
        ))}
      </div>

      {loading && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">불러오는 중… (처음 계산하는 주는 1분 정도 걸려요)</div>}
      {error && <div className="rounded-2xl bg-rose-50 p-3 text-sm font-bold text-rose-700">{error}</div>}

      {!loading && data && (
        <div className="max-h-[78vh] overflow-auto rounded-2xl border border-slate-200 bg-white">
          <table className="text-[11px]">
            <thead className="sticky top-0 z-10 bg-slate-50 text-slate-500">
              <tr className="text-[10px]">
                {show.랭킹 && <th colSpan={3} className="sticky left-0 z-20 w-[132px] min-w-[132px] bg-slate-50 px-1 font-black">랭킹</th>}
                <th className={`sticky ${PL} z-20 bg-slate-50 px-2 py-1 text-left font-black`} colSpan={mode === "color" ? 3 : 2}>
                  상품
                </th>
                {show.카테고리 && <th colSpan={7} className="border-l border-slate-200 px-1 font-black">카테고리</th>}
                {show.가격 && <th colSpan={6} className="border-l border-slate-200 px-1 font-black">상품가격</th>}
                {show.라이프사이클 && <th colSpan={6} className="border-l border-slate-200 px-1 font-black">제품라이프사이클</th>}
                {show.금액판매 && <th colSpan={4} className="border-l border-slate-200 px-1 font-black">금액판매</th>}
                {show.수량판매 && <th colSpan={4} className="border-l border-slate-200 px-1 font-black">수량판매</th>}
                {show.온라인 && <th colSpan={6} className="border-l border-slate-200 bg-purple-50 px-1 font-black text-purple-700" title="온라인 채널(온라인_…) 판매 — 참고용, 랭킹·합계엔 안 들어감">온라인(참고){onlBusy ? " 불러오는 중…" : ""}</th>}
                {show.재고 && <th colSpan={4} className="border-l border-slate-200 px-1 font-black">재고</th>}
                {shownStores.map((s) => (
                  <th key={s.code} colSpan={5} className={`border-l border-slate-200 px-1 font-black ${s.grade === "S" ? "text-violet-600" : s.grade === "A" ? "text-blue-600" : s.grade === "B" ? "text-emerald-600" : "text-slate-500"}`}>
                    {s.grade}·{s.short}
                  </th>
                ))}
              </tr>
              <tr>
                {show.랭킹 &&
                  ["주간", "2주전", "등락"].map((h, i) => (
                    <th key={h} className={`${TH} sticky z-20 w-[44px] min-w-[44px] max-w-[44px] bg-slate-50 ${["left-0", "left-[44px]", "left-[88px]"][i]}`}>
                      {h}
                    </th>
                  ))}
                <th className={`sticky ${PL} z-20 bg-slate-50 px-2 py-1 text-left font-black`} style={{ width: W_STYLE, minWidth: W_STYLE, maxWidth: W_STYLE }}>품번</th>
                {mode === "color" && <th className="sticky z-20 bg-slate-50 px-1 text-left font-black" style={{ left: leftColor, width: W_COLOR, minWidth: W_COLOR, maxWidth: W_COLOR }}>컬러</th>}
                <th className="sticky z-20 border-r border-slate-200 bg-slate-50 px-1 text-left font-black" style={{ left: leftName, width: W_NAME, minWidth: W_NAME, maxWidth: W_NAME }}>품명</th>
                {show.카테고리 && ["년도", "시즌", "품목", "복종", "아이템", "재런칭", "라인업"].map((h, i) => <th key={h} className={`${TH} text-left ${i === 0 ? "border-l" : ""}`}>{h}</th>)}
                {show.가격 && ["원가", "TAG가", "판매가", "OFF가", "프로모션가", "할인율"].map((h, i) => <th key={h} className={`${TH} ${i === 0 ? "border-l" : ""}`}>{h}</th>)}
                {show.라이프사이클 && ["기획", "입고%", "입고", "판매", "재고", "판매%"].map((h, i) => <th key={h} className={`${TH} ${i === 0 ? "border-l" : ""}`}>{h}</th>)}
                {show.금액판매 && ["주간", "2주전", "누계", "비중"].map((h, i) => <th key={h} className={`${TH} ${i === 0 ? "border-l" : ""}`} title={h === "누계" ? `오프라인 실판매 금액 누계 ${data?.cum?.from ? `${data.cum.from}~${data.cum.to}` : ""} (PIP 보관, 매장주문 제외)` : ""}>{h}</th>)}
                {show.수량판매 && ["주간", "2주전", "3주전", "4주전"].map((h, i) => <th key={h} className={`${TH} ${i === 0 ? "border-l" : ""}`}>{h}</th>)}
                {show.온라인 && ["주간수량", "주간금액", "2주전수량", "2주전금액", "증감", "온라인비중"].map((h, i) => <th key={h} className={`${TH} bg-purple-50/60 ${i === 0 ? "border-l" : ""}`} title={h === "온라인비중" ? "주간 온라인 금액 ÷ (온라인 + 오프라인 금액)" : h === "증감" ? "온라인 주간 금액 ÷ 2주전 − 1" : ""}>{h}</th>)}
                {show.재고 && ["총재고", "물류", "점포", "주수"].map((h, i) => <th key={h} className={`${TH} ${i === 0 ? "border-l" : ""}`} title={h === "주수" ? "물류재고 ÷ 주간 판매수량" : ""}>{h}</th>)}
                {shownStores.map((s) => (
                  <Fragment key={s.code}>
                    <th className={`${TH} border-l`}>RANK</th>
                    <th className={TH} title="전사 랭킹 − 매장 랭킹">전사비</th>
                    <th className={TH}>판매</th>
                    <th className={TH}>재고</th>
                    <th className={TH}>주수</th>
                  </Fragment>
                ))}
              </tr>
              {/* 합계 줄 */}
              <tr className="bg-amber-50 text-slate-800">
                {show.랭킹 && <td colSpan={3} className="sticky left-0 z-20 bg-amber-50" />}
                <td className={`sticky ${PL} z-20 bg-amber-50 px-2 py-1 font-black`} colSpan={mode === "color" ? 3 : 2}>
                  합계 ({filtered.length.toLocaleString()}개)
                </td>
                {show.카테고리 && <td colSpan={7} className="border-l border-slate-200" />}
                {show.가격 && <td colSpan={6} className="border-l border-slate-200" />}
                {show.라이프사이클 && (
                  <>
                    <td className={`${TD} border-l border-slate-200 font-black`}>{num(totals.plan)}</td>
                    <td className={TD}>{pct(totals.plan ? totals.inQty / totals.plan : null)}</td>
                    <td className={`${TD} font-black`}>{num(totals.inQty)}</td>
                    <td className={`${TD} font-black`}>{num(totals.sold)}</td>
                    <td className={`${TD} font-black`}>{num(totals.stock)}</td>
                    <td className={TD}>{pct(totals.inQty ? totals.sold / totals.inQty : null)}</td>
                  </>
                )}
                {show.금액판매 && (
                  <>
                    <td className={`${TD} border-l border-slate-200 font-black`}>{num(totals.amt0)}</td>
                    <td className={`${TD} font-black`}>{num(totals.amt1)}</td>
                    <td className={`${TD} font-black`}>{num(totals.cumAmt)}</td>
                    <td className={TD}>{pct(data.total?.amt?.[0] ? totals.amt0 / data.total.amt[0] : null, 1)}</td>
                  </>
                )}
                {show.수량판매 && totals.qty.map((q, i) => <td key={i} className={`${TD} font-black ${i === 0 ? "border-l border-slate-200" : ""}`}>{num(q)}</td>)}
                {show.온라인 && (
                  <>
                    <td className={`${TD} border-l border-slate-200 font-black`}>{num(totals.onl[0])}</td>
                    <td className={`${TD} font-black`}>{num(totals.onl[1])}</td>
                    <td className={`${TD} font-black`}>{num(totals.onl[2])}</td>
                    <td className={`${TD} font-black`}>{num(totals.onl[3])}</td>
                    <td className={TD}>{totals.onl[3] > 0 ? pct(totals.onl[1] / totals.onl[3] - 1) : ""}</td>
                    <td className={TD}>{totals.onl[1] + totals.amt0 > 0 ? pct(totals.onl[1] / (totals.onl[1] + totals.amt0), 1) : ""}</td>
                  </>
                )}
                {show.재고 && (
                  <>
                    <td className={`${TD} border-l border-slate-200 font-black`}>{num(totals.totalStock)}</td>
                    <td className={`${TD} font-black`}>{num(totals.wh)}</td>
                    <td className={`${TD} font-black`}>{num(totals.store)}</td>
                    <td className={TD}>{totals.qty[0] > 0 ? wk(totals.wh / totals.qty[0]) : ""}</td>
                  </>
                )}
                {shownStores.map((s) => (
                  <Fragment key={s.code}>
                    <td className="border-l border-slate-200" colSpan={2} />
                    <td className={`${TD} font-black`}>{num(totals.stores[s.i][0])}</td>
                    <td className={`${TD} font-black`}>{num(totals.stores[s.i][1])}</td>
                    <td className={TD}>{totals.stores[s.i][0] > 0 ? wk(totals.stores[s.i][1] / totals.stores[s.i][0]) : ""}</td>
                  </Fragment>
                ))}
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, limit).map((r) => {
                const rankUp = r.prevRank - r.rank;
                return (
                  <tr key={r.k} className="border-t border-slate-100 hover:bg-slate-50">
                    {show.랭킹 && (
                      <>
                        <td className={`${TD} sticky left-0 z-[1] w-[44px] min-w-[44px] max-w-[44px] bg-white font-black text-slate-900`}>{r.qty[0] || r.amt[0] ? r.rank : ""}</td>
                        <td className={`${TD} sticky left-[44px] z-[1] w-[44px] min-w-[44px] max-w-[44px] bg-white`}>{r.amt[1] ? r.prevRank : ""}</td>
                        <td className={`${TD} sticky left-[88px] z-[1] w-[44px] min-w-[44px] max-w-[44px] bg-white ${rankUp > 0 ? "text-blue-600" : rankUp < 0 ? "text-rose-600" : "text-slate-400"}`}>{r.amt[0] && r.amt[1] ? (rankUp > 0 ? `▲${rankUp}` : rankUp < 0 ? `▼${-rankUp}` : "-") : ""}</td>
                      </>
                    )}
                    <td className={`sticky ${PL} z-[1] whitespace-nowrap bg-white px-2 py-1 font-black`} style={{ width: W_STYLE, minWidth: W_STYLE, maxWidth: W_STYLE }}>
                      {r.style}
                      {r.merged?.length ? (
                        <button
                          type="button"
                          onClick={() => setOpenMerged((o) => ({ ...o, [r.k]: !o[r.k] }))}
                          className="ml-1 rounded bg-violet-100 px-1 text-[10px] font-black text-violet-600"
                          title="러닝 합산된 예전 품번 보기"
                        >
                          {openMerged[r.k] ? "−" : "+"}
                        </button>
                      ) : null}
                      {r.merged?.length && openMerged[r.k] ? <div className="text-[10px] font-bold text-violet-500">{r.merged.join(", ")}</div> : null}
                    </td>
                    {mode === "color" && (
                      <td className="sticky z-[1] truncate whitespace-nowrap bg-white px-1 py-1 font-bold" style={{ left: leftColor, width: W_COLOR, minWidth: W_COLOR, maxWidth: W_COLOR }} title={`${r.color} ${r.colorName || ""}`}>
                        {r.color} <span className="font-normal text-slate-400">{r.colorName}</span>
                      </td>
                    )}
                    <td className="sticky z-[1] truncate border-r border-slate-200 bg-white px-1 py-1 text-slate-600" style={{ left: leftName, width: W_NAME, minWidth: W_NAME, maxWidth: W_NAME }} title={r.name}>
                      {r.name}
                    </td>
                    {show.카테고리 && (
                      <>
                        <td className="whitespace-nowrap border-l border-slate-100 px-1.5">{r.year}</td>
                        <td className="whitespace-nowrap px-1.5">{r.season}</td>
                        <td className="whitespace-nowrap px-1.5">{r.cat}</td>
                        <td className="whitespace-nowrap px-1.5">{r.bok}</td>
                        <td className="whitespace-nowrap px-1.5">{r.item}</td>
                        <td className="whitespace-nowrap px-1.5 font-bold text-violet-600">{r.relaunch ? "재런칭" : ""}</td>
                        <td className="whitespace-nowrap px-1.5 font-bold text-blue-600">{r.lineup}</td>
                      </>
                    )}
                    {show.가격 && (
                      <>
                        <td className={`${TD} border-l border-slate-100`}>{num(r.cost)}</td>
                        <td className={TD}>{num(r.tag)}</td>
                        <td className={TD}>{num(r.price)}</td>
                        <td className={TD}>{num(r.price * 0.9)}</td>
                        <td className={TD}>{num(r.price * 0.8)}</td>
                        <td className={TD}>20%</td>
                      </>
                    )}
                    {show.라이프사이클 && (
                      <>
                        <td className={`${TD} border-l border-slate-100`}>{num(r.plan)}</td>
                        <td className={TD}>{pct(r.plan ? r.inQty / r.plan : null)}</td>
                        <td className={TD}>{num(r.inQty)}</td>
                        <td className={TD}>{num(r.sold)}</td>
                        <td className={TD}>{num(r.stock)}</td>
                        <td className={TD}>{pct(r.inQty ? r.sold / r.inQty : null)}</td>
                      </>
                    )}
                    {show.금액판매 && (
                      <>
                        <td className={`${TD} border-l border-slate-100 font-black`}>{num(r.amt[0])}</td>
                        <td className={TD}>{num(r.amt[1])}</td>
                        <td className={TD} title={r.cumQty ? `누계 ${num(r.cumQty)}장` : ""}>{num(r.cumAmt)}</td>
                        <td className={TD}>{r.share ? pct(r.share, 1) : ""}</td>
                      </>
                    )}
                    {show.수량판매 && r.qty.map((q: number, i: number) => <td key={i} className={`${TD} ${i === 0 ? "border-l border-slate-100 font-black" : ""}`}>{q ? num(q) : ""}</td>)}
                    {show.온라인 && (() => {
                      const o = r.onl || [0, 0, 0, 0];
                      const ch = o[3] > 0 ? o[1] / o[3] - 1 : null;
                      return (
                        <>
                          <td className={`${TD} border-l border-slate-100 font-black text-purple-700`}>{o[0] ? num(o[0]) : ""}</td>
                          <td className={TD}>{o[1] ? num(o[1]) : ""}</td>
                          <td className={TD}>{o[2] ? num(o[2]) : ""}</td>
                          <td className={TD}>{o[3] ? num(o[3]) : ""}</td>
                          <td className={`${TD} ${ch !== null && ch < 0 ? "text-rose-600" : ch !== null && ch > 0 ? "text-blue-600" : ""}`}>{ch === null ? "" : pct(ch)}</td>
                          <td className={TD}>{o[1] + r.amt[0] > 0 ? pct(o[1] / (o[1] + r.amt[0]), 0) : ""}</td>
                        </>
                      );
                    })()}
                    {show.재고 && (
                      <>
                        <td className={`${TD} border-l border-slate-100`}>{num(r.totalStock)}</td>
                        <td className={TD}>{num(r.wh)}</td>
                        <td className={TD}>{num(r.storeStockSum)}</td>
                        <td className={TD}>{r.qty[0] > 0 ? wk(r.wh / r.qty[0]) : ""}</td>
                      </>
                    )}
                    {shownStores.map((s) => {
                      const [rk, q, st] = r.stores[s.i];
                      const diff = rk ? r.rank - rk : null;
                      return (
                        <Fragment key={s.code}>
                          <td className={`${TD} border-l border-slate-100`}>{rk || ""}</td>
                          <td className={`${TD} ${diff && diff > 0 ? "text-blue-600" : diff && diff < 0 ? "text-rose-600" : "text-slate-400"}`}>{diff === null ? "" : diff}</td>
                          <td className={TD}>{q ? num(q) : ""}</td>
                          <td className={`${TD} ${st < 0 ? "text-rose-600" : ""}`}>{st ? num(st) : ""}</td>
                          <td className={TD}>{q > 0 ? wk(st / q) : ""}</td>
                        </Fragment>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length > limit && (
            <div className="p-3 text-center">
              <button type="button" onClick={() => setLimit((x) => x + PAGE)} className="rounded-xl border border-slate-200 px-4 py-1.5 text-xs font-black">
                {limit.toLocaleString()} / {filtered.length.toLocaleString()} — 더 보기
              </button>
            </div>
          )}
        </div>
      )}
      </>}
      {data && mode !== "size" && (
        <p className="text-[11px] text-slate-400">
          저장 {data.generatedAt}(재고 {data.stockDate}) · 주간 {md(data.weeks?.[0]?.start)}~{md(data.weeks?.[0]?.end)}, 2주전 {md(data.weeks?.[1]?.start)}~ · 3주전 {md(data.weeks?.[2]?.start)}~ · 4주전 {md(data.weeks?.[3]?.start)}~ ·
          OFF가=판매가×0.9, 프로모션가=판매가×0.8 · 금액 누계 = {data.cum?.from ? `${data.cum.from}~${data.cum.to} 오프라인 실판매(PIP 보관, 매장주문 제외)` : "계산 실패"}
        </p>
      )}
    </div>
  );
}
