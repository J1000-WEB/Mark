/**
 * 2026-12-17 소천님: 판매전체상 캘린더에 기획생산팀 입고 스케줄(26FW 메인·리오더, 27SS 메인).
 * 원본 = production-hub(기획생산팀 PIP TEAM) 입고스케줄 화면과 같은 소스:
 *   26FW  구글시트 1Ju2e1Kih…(메인 gid 969977087 · 리오더 gid 717752562) CSV
 *   27SS  /ss27/intake/intake-data.js (27SS 생산스케줄 엑셀에서 만든 파일, 리오더는 아직 없음 — SS27_REORDER가 생기면 같이 읽음)
 * 날짜 규칙은 그 화면의 calEvents()를 그대로 따름(같은 숫자가 나오게):
 *   파샬입고계획 1~5차 날짜·수량 → 오늘 이후면 "입고예정", 지난 날이면 "입고완료"
 *   남은 수량(지시 − 입고 − 예정)은 상태 칸 메모 "12/23" 날짜에 "잔량 예정"
 * 여기에 소천님 요청(예정일도)으로: 남은 수량인데 메모 날짜도 없으면 예정일(납기) 칸에 "예정"(지났으면 "지연").
 */
import vm from "node:vm";

const HUB = "https://production-hub-indol.vercel.app";
const FW_SHEET = "1Ju2e1KihpRVh1tJuMRuktcqElJA-UbSfal69Q3ar9NM";
const FW_TABS = { main: 969977087, re: 717752562 } as const;
const SIZES = ["F", "XS", "S", "M", "L", "XL", "XXL"];
// 26FW 시트 열 위치(production-hub fw-intake의 BRANDS.gi.im 그대로)
const IM = { ord: 1, gender: 2, otype: 3, style: 4, prod: 5, cc: 6, color: 7, vendor: 8, cost: 9, sz: 10, total: 17, input: 18, dueCols: [20, 19], status: 22, note: 23, rl: 31, pb: 41, pstride: 9, ptotOff: 8 };

type Partial = { n: number; date: string; total: number; future?: boolean };
type Rec = {
  season: "26FW" | "27SS"; grp: "main" | "re"; ord: string; gender: string; otype: string; style: string; prod: string;
  cc: string; color: string; vendor: string; total: number; recv: number; status: string; note: string; dueDate: string; partials: Partial[];
};
export type IntakeEvent = {
  date: string; season: string; grp: "main" | "re"; ord: string; style: string; prod: string; vendor: string; qty: number;
  kind: "done" | "future" | "rem" | "due" | "late"; note?: string; colors: { cc: string; color: string; qty: number }[];
};

const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

function parseCsv(t: string): string[][] {
  const rows: string[][] = []; let row: string[] = []; let cur = ""; let q = false;
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (q) { if (ch === '"') { if (t[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cur); cur = ""; }
    else if (ch === "\n") { row.push(cur); rows.push(row); row = []; cur = ""; }
    else if (ch !== "\r") cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
function dateOf(v: string): string {
  const t = String(v || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
  const k = t.match(/^(\d{2}|\d{4})[.\/\-]\s*(\d{1,2})[.\/\-]\s*(\d{1,2})\.?$/);
  if (k) return `${k[1].length === 2 ? "20" + k[1] : k[1]}-${String(+k[2]).padStart(2, "0")}-${String(+k[3]).padStart(2, "0")}`;
  return "";
}
function num(v: string): number | null {
  const s = String(v ?? "").replace(/[, ]/g, "");
  if (!s) return null;
  const n = parseFloat(s);
  return Number.isFinite(n) ? Math.round(n) : null;
}

async function fetchText(url: string) {
  const r = await fetch(url, { cache: "no-store", redirect: "follow" });
  if (!r.ok) throw new Error(`${r.status} ${url.slice(0, 80)}`);
  return r.text();
}
/** 시트 CSV — 구글에서 바로(링크 공개면) → 안 되면 production-hub 중계 */
async function sheetCsv(gid: number) {
  try {
    const t = await fetchText(`https://docs.google.com/spreadsheets/d/${FW_SHEET}/export?format=csv&gid=${gid}`);
    if (!/^\s*<!DOCTYPE|<html/i.test(t)) return t;
  } catch {}
  return fetchText(`${HUB}/api/sheet-csv?id=${FW_SHEET}&gid=${gid}`);
}

function rowGen(c: string[], grp: "main" | "re"): Rec | null {
  const S = (i: number) => String(c[i] ?? "").trim();
  const style = S(IM.style);
  if (!/^[A-Z]{1,4}\d/.test(style)) return null;
  const total = num(S(IM.total)) || 0;
  const status = S(IM.status);
  const rl = num(S(IM.rl)) ?? 0;
  const partials: Partial[] = [];
  for (let b = 0; b < 5; b++) {
    const dc = IM.pb + b * IM.pstride;
    const tot = num(S(dc + IM.ptotOff)) || 0;
    let sz = 0; for (let i = 0; i < SIZES.length; i++) sz += num(S(dc + 1 + i)) || 0;
    if (tot || sz) partials.push({ n: b + 1, date: dateOf(S(dc)) || S(dc), total: tot });
  }
  const assumed = /종결|입고완료/.test(status) && rl === 0 && total > 0;
  let dueDate = ""; for (const i of IM.dueCols) { const d = dateOf(S(i)); if (d) { dueDate = d; break; } }
  return { season: "26FW", grp, ord: S(IM.ord), gender: S(IM.gender), otype: S(IM.otype) || "메인", style, prod: S(IM.prod), cc: S(IM.cc), color: S(IM.color),
    vendor: S(IM.vendor), total, recv: assumed ? total : rl, status, note: S(IM.note), dueDate, partials };
}

/** 같은 스타일·차수에서 일부 컬러만 파샬 날짜가 비면 형제 컬러 날짜를 물려받음(원본 inheritPartialDates) */
function inheritPartialDates(list: Rec[]) {
  const map: Record<string, Rec[]> = {};
  list.forEach((x) => (map[`${x.ord}|${x.style}`] ||= []).push(x));
  Object.values(map).forEach((g) => {
    for (let n = 1; n <= 5; n++) {
      let d = "";
      g.forEach((x) => x.partials.forEach((p) => { if (p.n === n && p.date && !d) d = p.date; }));
      if (d) g.forEach((x) => x.partials.forEach((p) => { if (p.n === n && !p.date) p.date = d; }));
    }
  });
}
/** 오늘 이후 파샬은 아직 안 들어온 것 — 입고량에서 뺌(원본 applyFutureIntake) */
function applyFutureIntake(list: Rec[], today: string) {
  list.forEach((x) => {
    let fut = 0;
    x.partials.forEach((p) => { const m = (p.date || "").match(/\d{4}-\d{2}-\d{2}/); p.future = !!(m && m[0] >= today); if (p.future) fut += p.total || 0; });
    if (fut > 0) x.recv = Math.max(0, (x.recv || 0) - fut);
  });
}

async function read26FW(): Promise<{ recs: Rec[]; errors: string[] }> {
  const errors: string[] = [];
  const recs: Rec[] = [];
  for (const [grp, gid] of Object.entries(FW_TABS) as ["main" | "re", number][]) {
    try {
      const rows = parseCsv(await sheetCsv(gid));
      const list = rows.map((r) => rowGen(r, grp)).filter(Boolean) as Rec[];
      if (grp === "main" && list.length < 100) throw new Error(`메인 줄이 너무 적음(${list.length})`);
      recs.push(...list);
    } catch (e: any) { errors.push(`26FW ${grp === "main" ? "메인" : "리오더"}: ${String(e?.message || e).slice(0, 120)}`); }
  }
  return { recs, errors };
}

async function read27SS(): Promise<{ recs: Rec[]; errors: string[]; updated?: string; fixedDates: string[] }> {
  const fixedDates: string[] = [];
  try {
    const code = await fetchText(`${HUB}/ss27/intake/intake-data.js`);
    const win: any = {};
    vm.runInNewContext(code, { window: win, location: { search: "" }, URLSearchParams }, { timeout: 2000 });
    const map = (arr: any[], grp: "main" | "re"): Rec[] => (Array.isArray(arr) ? arr : []).map((x: any) => {
      let due = dateOf(x.dueDate);
      // 27SS인데 예정일이 2026년 상반기(예: 2026-01-08)로 적힌 줄 — 2027년 오타로 보고 고침(원본은 note에)
      if (/^2026-0[1-6]/.test(due)) { fixedDates.push(`${x.style} ${x.cc} ${due}`); due = "2027" + due.slice(4); }
      return { season: "27SS" as const, grp, ord: String(x.ord || ""), gender: String(x.gender || ""), otype: String(x.otype || "메인"), style: String(x.style || ""), prod: String(x.prod || ""),
        cc: String(x.cc || ""), color: String(x.color || ""), vendor: String(x.vendor || ""), total: Number(x.total) || 0, recv: Number(x.recv) || 0, status: String(x.status || ""),
        note: String(x.note || ""), dueDate: due, partials: (x.partials || []).map((p: any) => ({ n: Number(p.n) || 0, date: dateOf(p.date) || String(p.date || ""), total: Number(p.total) || 0 })) };
    }).filter((r) => /^[A-Z]{1,4}\d/.test(r.style));
    return { recs: [...map(win.SS27_INTAKE, "main"), ...map(win.SS27_REORDER, "re")], errors: [], updated: win.SS27_UPDATED, fixedDates };
  } catch (e: any) {
    return { recs: [], errors: [`27SS: ${String(e?.message || e).slice(0, 120)}`], fixedDates };
  }
}

/** 원본 calEvents() + 예정일 보충 → 날짜·시즌·구분·차수·스타일 단위 */
function toEvents(recs: Rec[], today: string): IntakeEvent[] {
  const ev = new Map<string, IntakeEvent>();
  const add = (key: string, base: Omit<IntakeEvent, "qty" | "colors">, x: Rec, qty: number) => {
    if (!qty) return;
    const e = ev.get(key) || { ...base, qty: 0, colors: [] };
    e.qty += qty;
    const c = e.colors.find((y) => y.cc === x.cc);
    if (c) c.qty += qty; else e.colors.push({ cc: x.cc, color: x.color, qty });
    ev.set(key, e);
  };
  for (const x of recs) {
    const base = { season: x.season, grp: x.grp, ord: x.ord, style: x.style, prod: x.prod, vendor: x.vendor || "-" };
    for (const p of x.partials) {
      const m = (p.date || "").match(/\d{4}-\d{2}-\d{2}/);
      if (!m) continue;
      const kind = p.future ? "future" : "done";
      add(`${m[0]}|${x.season}|${x.grp}|${x.ord}|${x.style}|${kind}`, { ...base, date: m[0], kind }, x, p.total || 0);
    }
    const futSum = x.partials.reduce((s, p) => s + (p.future ? p.total || 0 : 0), 0);
    const remQ = Math.max(0, (x.total || 0) - (x.recv || 0) - futSum);
    if (remQ <= 0 || /종결|입고완료/.test(x.status)) continue;
    const md = (x.status || "").match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
    if (md) {
      // 메모의 "12/23" — 원본은 올해로 봄. 오늘보다 4달 넘게 전이면 내년으로(연말 1·2월 메모)
      let y = Number(today.slice(0, 4));
      const d0 = `${y}-${String(+md[1]).padStart(2, "0")}-${String(+md[2]).padStart(2, "0")}`;
      if (Date.parse(d0) < Date.parse(today) - 120 * 864e5) y += 1;
      const d = `${y}-${d0.slice(5)}`;
      add(`${d}|${x.season}|${x.grp}|${x.ord}|${x.style}|rem`, { ...base, date: d, kind: "rem", note: x.status }, x, remQ);
    } else if (x.dueDate) {
      const kind = x.dueDate < today ? "late" : "due";
      add(`${x.dueDate}|${x.season}|${x.grp}|${x.ord}|${x.style}|${kind}`, { ...base, date: x.dueDate, kind, note: x.status || undefined }, x, remQ);
    }
  }
  return [...ev.values()].sort((a, b) => a.date.localeCompare(b.date) || b.qty - a.qty);
}

let cache: { at: number; data: any } | null = null;
export async function readIntakeSchedule(opts: { fresh?: boolean } = {}) {
  if (!opts.fresh && cache && Date.now() - cache.at < 10 * 60 * 1000) return cache.data;
  const today = kstToday();
  const [fw, ss] = await Promise.all([read26FW(), read27SS()]);
  const fwRecs = fw.recs; inheritPartialDates(fwRecs.filter((r) => r.grp === "main")); inheritPartialDates(fwRecs.filter((r) => r.grp === "re"));
  const ssRecs = ss.recs;
  applyFutureIntake(fwRecs, today); applyFutureIntake(ssRecs, today);
  const events = toEvents([...fwRecs, ...ssRecs], today);
  const data = {
    ok: !fw.errors.length || fwRecs.length > 0 || ssRecs.length > 0,
    today, events,
    counts: { fwMain: fwRecs.filter((r) => r.grp === "main").length, fwReorder: fwRecs.filter((r) => r.grp === "re").length, ssMain: ssRecs.filter((r) => r.grp === "main").length, ssReorder: ssRecs.filter((r) => r.grp === "re").length },
    ss27Updated: ss.updated, ss27FixedDates: ss.fixedDates,
    errors: [...fw.errors, ...ss.errors],
    source: `${HUB}/pip-team/27ss-intake`,
  };
  if (data.ok) cache = { at: Date.now(), data };
  return data;
}
