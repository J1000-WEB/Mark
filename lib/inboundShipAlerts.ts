// MARK 2026-12-07 소천님: 재고CTRL 출고 화면 아래 "📦 입고 알림"(기본 접힘).
// 전일자 PIP 물류재고 vs 금일자 PIP 물류재고(재고입고이력 — PIP 업로드 때마다 스타일+컬러 물류재고(PIP 25열)를 날짜별 저장, 10일 보관)를 비교해
// 늘어난 스타일·컬러 = 입고 → 출고 대기 목록에 올림. 사은품처럼 바로 낼 필요 없는 건 "출고X"로 목록에서 뺌.
// 다음 날 물류재고가 빠졌으면(입고 뒤 재고에서 입고량의 30% 이상·5장 이상 줄면 = 출고) 자동으로 목록에서 뺌. 14일 지나면 정리.
// 저장: MARK_DB "입고알림_출고" — 스타일·칼라·입고일·입고전·입고후·입고량·상태(대기/출고X/출고됨/만료)·처리시각
import { getDbSheetId, ensureSheetExistsById, getSheetValuesById, safeReplaceSheetValuesById } from "@/lib/googleSheets";

const HISTORY = "재고입고이력";
const TAB = "입고알림_출고";
const HEADER = ["스타일", "칼라", "입고일", "입고전", "입고후", "입고량", "상태", "처리시각"];
const MIN_IN = 200; // 이만큼 이상 늘어야 입고로 봄 — 2026-12-08 소천님 10→200장(그 아래 대기 줄은 목록에서 정리)
const SHIP_RATIO = 0.3;
const SHIP_MIN = 5;
const KEEP_DAYS = 14;
const stamp = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };

type Row = { style: string; color: string; inDate: string; before: number; after: number; qty: number; status: string; at: string };

async function readHistory() {
  const v = await getSheetValuesById(getDbSheetId(), HISTORY, "A:D").catch(() => [] as any[][]);
  const by = new Map<string, Map<string, number>>();
  for (const r of v.slice(1)) {
    const d = String(r?.[0] || "").trim();
    if (!d) continue;
    if (!by.has(d)) by.set(d, new Map());
    by.get(d)!.set(`${String(r[1]).trim()}|${String(r[2]).trim()}`, Number(r[3]) || 0);
  }
  return by;
}
let lastDone = ""; // 헤더 I1 = "처리:YYYY-MM-DD"(이 날짜 이력까지 비교 끝)
async function readRows(): Promise<Row[]> {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, TAB, HEADER);
  const v = await getSheetValuesById(id, TAB, "A:I").catch(() => [] as any[][]);
  lastDone = String(v?.[0]?.[8] || "").replace(/^처리:/, "");
  return v.slice(1).filter((r) => r?.[0]).map((r) => ({ style: String(r[0]), color: String(r[1]), inDate: String(r[2]), before: Number(r[3]) || 0, after: Number(r[4]) || 0, qty: Number(r[5]) || 0, status: String(r[6] || "대기"), at: String(r[7] || "") }));
}
async function writeRows(rows: Row[]) {
  await safeReplaceSheetValuesById(getDbSheetId(), TAB, [[...HEADER, lastDone ? `처리:${lastDone}` : ""], ...rows.map((r) => [r.style, r.color, r.inDate, r.before, r.after, r.qty, r.status, r.at, ""])]);
}

/** 최신 이력 날짜 기준으로 목록 갱신(새 입고 추가·출고된 것 빼기·오래된 것 정리) 후 대기 목록 돌려줌 */
/** 아직 비교 안 한 이력 날짜 쌍을 차례로(전일 vs 금일) 처리 — 새 입고 추가·출고된 것 빼기·오래된 것 정리. from = 이 날짜 다음 이력부터 다시(처음 채울 때) */
export async function syncInboundAlerts(from?: string) {
  const hist = await readHistory();
  const dates = [...hist.keys()].sort();
  const D = dates[dates.length - 1];
  let rows = await readRows();
  if (from) lastDone = from;
  let changed = !!from;
  const key = (r: Row) => `${r.style}|${r.color}`;
  // 처음(기록 없음)엔 최신 쌍만
  const startIdx = lastDone ? dates.findIndex((d) => d > lastDone) : dates.length - 1;
  for (let i = Math.max(1, startIdx); startIdx >= 0 && i < dates.length; i++) {
    const P = dates[i - 1], T = dates[i];
    const cur = hist.get(T)!, prev = hist.get(P)!;
    // 2026-12-04 PIP 년도 범위가 4→5년으로 늘며 예전 품번 줄이 한꺼번에 새로 생김 → 줄 수가 5%↑ 늘어난 날엔 전날 없던 품번은 입고로 안 봄
    const structuralJump = cur.size > prev.size * 1.05;
    const waiting = new Map(rows.filter((r) => r.status === "대기").map((r) => [key(r), r]));
    // ① 출고 확인: 입고 뒤 재고에서 입고량의 30%↑·5장↑ 빠졌으면 출고된 걸로
    for (const r of rows) {
      if (r.status !== "대기" || r.inDate >= T) continue;
      const now = cur.get(key(r));
      if (now == null) continue;
      if (r.after - now >= Math.max(SHIP_MIN, r.qty * SHIP_RATIO)) { r.status = "출고됨"; r.at = `${stamp()} (${T.slice(5)} 물류재고 ${r.after}→${now})`; }
    }
    // ② 새 입고
    for (const [k, after] of cur) {
      if (!prev.has(k) && structuralJump) continue;
      const before = prev.get(k) || 0;
      const inc = after - before;
      if (inc < MIN_IN) continue;
      const w = waiting.get(k);
      if (w && w.status === "대기") { w.qty += inc; w.after = after; w.inDate = T; w.at = stamp(); }
      else { const [style, color] = k.split("|"); rows.push({ style, color, inDate: T, before, after, qty: inc, status: "대기", at: stamp() }); }
    }
    lastDone = T;
    changed = true;
  }
  if (D) {
    // ③ 오래된 것 정리(대기는 만료로, 끝난 기록은 삭제)
    const cut = addDays(D, -KEEP_DAYS);
    const n0 = rows.length;
    rows = rows.filter((r) => r.inDate >= cut || r.status === "대기");
    // 기준(MIN_IN)보다 적게 늘어난 대기 줄은 정리(기준을 올렸을 때 예전 줄이 남지 않게)
    const before = rows.length;
    rows = rows.filter((r) => !(r.status === "대기" && r.qty < MIN_IN));
    if (rows.length !== before) changed = true;
    for (const r of rows) if (r.status === "대기" && r.inDate < cut) { r.status = "만료"; changed = true; }
    if (rows.length !== n0) changed = true;
  }
  if (changed) await writeRows(rows);
  return { latest: D || "", prev: dates[dates.length - 2] || "", rows, hist: D ? hist.get(D)! : new Map<string, number>() };
}

export async function listInboundAlerts(from?: string) {
  const { latest, prev, rows, hist } = await syncInboundAlerts(from);
  const waiting = rows.filter((r) => r.status === "대기" && r.qty >= MIN_IN);
  // 상품명·컬러명·가용(오프)
  const [info, wh] = await Promise.all([
    import("@/lib/weeklyTrend").then((m) => m.readStyleInfo()).catch(() => ({} as Record<string, string[]>)),
    import("@/lib/dataBuilder").then((m) => m.readWarehouseStockSnapshot()).catch(() => ({ rows: [] as any[], meta: null })),
  ]);
  const avail = new Map<string, number>();
  for (const r of wh.rows) { const k = `${String(r.styleCode).toUpperCase()}|${String(r.color).toUpperCase()}`; avail.set(k, (avail.get(k) || 0) + (r.offlineStock || 0)); }
  const items = waiting
    .map((r) => ({
      ...r,
      name: String((info as any)[r.style.toUpperCase()]?.[5] || ""),
      nowStock: hist.get(`${r.style}|${r.color}`) ?? null,
      availOff: avail.get(`${r.style.toUpperCase()}|${r.color.toUpperCase()}`) ?? null,
    }))
    .sort((a, b) => (a.inDate < b.inDate ? 1 : a.inDate > b.inDate ? -1 : b.qty - a.qty));
  const doneRecent = rows.filter((r) => r.status === "출고됨" || r.status === "출고X").sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 20);
  return { latest, prev, items, doneRecent, availAt: (wh as any).meta?.uploadedAt || "", minIn: MIN_IN };
}

/** 출고X(바로 낼 필요 없음) / 되돌리기 */
export async function markInbound(style: string, color: string, status: "출고X" | "대기") {
  const rows = await readRows();
  const r = rows.filter((x) => x.style === style && x.color === color && (status === "출고X" ? x.status === "대기" : x.status === "출고X")).sort((a, b) => (a.inDate < b.inDate ? 1 : -1))[0];
  if (!r) return false;
  r.status = status;
  r.at = stamp();
  await writeRows(rows);
  return true;
}

/** 점검용: 이력의 날짜 쌍마다 MIN_IN장↑ 늘어난 스타일·컬러 수(쓰지 않음) */
export async function probeInbound() {
  const hist = await readHistory();
  const dates = [...hist.keys()].sort();
  const out: any[] = [];
  for (let i = 1; i < dates.length; i++) {
    const a = hist.get(dates[i - 1])!, b = hist.get(dates[i])!;
    const inc: [string, number][] = [];
    for (const [k, v] of b) { const d = v - (a.get(k) || 0); if (d >= MIN_IN) inc.push([k, d]); }
    inc.sort((x, y) => y[1] - x[1]);
    out.push({ from: dates[i - 1], to: dates[i], keys: b.size, count: inc.length, total: inc.reduce((s, x) => s + x[1], 0), top: inc.slice(0, 5) });
  }
  return out;
}
