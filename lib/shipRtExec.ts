// MARK 2026-12-22 소천님: 출고·RT 제안이 실제로 나갔는지 — 계산할 때마다 그날 제안(출고·RT)을 저장해 두고,
// ERP 실적(출고현황 = lib/shipReturn "출고", RT = 이동 지시 현황 RT_지시이력)과 대조.
//  출고: 그 매장·SKU에 제안일~+2일 물류 출고가 있으면 이행(제안 수량까지), 일부만이면 일부.
//  RT: 같은 보낼·받을 매장·SKU로 제안일~+2일 ERP 이동지시가 있으면 지시됨, 이행량(보낸 수량)·확정일(받은 매장 입고확정)까지.
import zlib from "zlib";
import { ensureSheetExistsById, getDbSheetId, getSheetValuesById, safeReplaceSheetValuesById } from "@/lib/googleSheets";
import { readMoves } from "@/lib/shipReturn";
import { readRtOrders } from "@/lib/rtOrders";

const SHEET = "출고RT_제안";
const HEAD = ["날짜", "저장시각", "출고줄", "출고수량", "RT줄", "RT수량", "조각수"];
const CH = 45000;
const t = (v: any) => (v == null ? "" : String(v).trim());
const n = (v: any) => { const x = Number(String(v ?? "").replace(/,/g, "")); return Number.isFinite(x) ? x : 0; };
const kst = () => new Date(Date.now() + 9 * 3600 * 1000);
const today = () => kst().toISOString().slice(0, 10);
const stamp = () => kst().toISOString().replace("T", " ").slice(0, 16);
const addDays = (d: string, k: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + k); return x.toISOString().slice(0, 10); };
const ns = (s: any) => t(s).toUpperCase().replace(/^0+(?=[A-Z0-9])/, "");

type Ship = [string, string, string, string, string, number]; // 매장코드, 매장명, 스타일, 칼라, 사이즈, 수량
type Rt = [string, string, string, string, string, string, string, number]; // 보낼코드, 보낼명, 받을코드, 받을명, 스타일, 칼라, 사이즈, 수량

/** 출고·RT 계산 결과에서 그날 제안을 저장(같은 날 다시 계산하면 바꿈, 30일 보관) */
export async function saveShipRtSuggestion(result: any) {
  const ship: Ship[] = (result?.chulgoRows || []).filter((r: any) => n(r.qty) > 0).map((r: any) => [t(r.storeCode), t(r.storeName), t(r.style).toUpperCase(), t(r.color).toUpperCase(), ns(r.size), n(r.qty)]);
  const rt: Rt[] = (result?.rtUpload || []).filter((r: any) => n(r.지시수량) > 0).map((r: any) => [t(r.보낼채널코드), t(r.보낼매장명), t(r.받을채널코드), t(r.받을매장명), t(r.스타일).toUpperCase(), t(r.칼라).toUpperCase(), ns(r.사이즈), n(r.지시수량)]);
  if (!ship.length && !rt.length) return;
  const id = getDbSheetId();
  await ensureSheetExistsById(id, SHEET, HEAD);
  const cur = ((await getSheetValuesById(id, SHEET, "A2:Z200").catch(() => [])) || []) as any[][];
  const d = today();
  const b64 = zlib.gzipSync(Buffer.from(JSON.stringify({ ship, rt }))).toString("base64");
  const parts: string[] = [];
  for (let i = 0; i < b64.length; i += CH) parts.push(b64.slice(i, i + CH));
  const keep = cur.filter((r) => t(r[0]) && t(r[0]) !== d && t(r[0]) >= addDays(d, -30));
  await safeReplaceSheetValuesById(id, SHEET, [HEAD, [d, stamp(), ship.length, ship.reduce((a, r) => a + r[5], 0), rt.length, rt.reduce((a, r) => a + r[7], 0), parts.length, ...parts], ...keep]);
}

async function readSuggestions(from: string, to: string) {
  const id = getDbSheetId();
  const cur = ((await getSheetValuesById(id, SHEET, "A2:Z200").catch(() => [])) || []) as any[][];
  const out: { date: string; savedAt: string; ship: Ship[]; rt: Rt[] }[] = [];
  for (const r of cur) {
    const d = t(r[0]);
    if (!d || d < from || d > to) continue;
    try {
      const j = JSON.parse(zlib.gunzipSync(Buffer.from(r.slice(7, 7 + n(r[6])).join(""), "base64")).toString());
      out.push({ date: d, savedAt: t(r[1]), ship: j.ship || [], rt: j.rt || [] });
    } catch {}
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

/** 최근 days일 제안 대조. lag = 제안 뒤 며칠까지 실적으로 볼지(기본 2) */
export async function shipRtExecution(days = 7, lag = 2) {
  const to = today();
  const from = addDays(to, -days);
  const sugg = await readSuggestions(from, to);
  if (!sugg.length) return { ok: true, dates: [], note: "저장된 제안이 아직 없어요(출고·RT 계산을 한 날부터 쌓여요)." };
  const [out, rto] = await Promise.all([readMoves("출고", from, addDays(to, lag)), readRtOrders(from, addDays(to, lag))]);
  // 출고 실적: 매장|SKU → 날짜별 수량
  const outBy = new Map<string, Map<string, number>>();
  for (const m of out.rows) {
    const k = `${m.shopCd}|${m.style}|${m.color}|${m.size}`;
    const mm = outBy.get(k) || outBy.set(k, new Map()).get(k)!;
    mm.set(m.date, (mm.get(m.date) || 0) + m.qty);
  }
  const rtBy = new Map<string, { date: string; ord: number; done: number; status: string; fix: string }[]>();
  for (const o of rto.rows) {
    const k = `${o.fromCode}|${o.toCode}|${o.style.toUpperCase()}|${o.color.toUpperCase()}|${ns(o.size)}`;
    (rtBy.get(k) || rtBy.set(k, []).get(k)!).push({ date: o.date, ord: o.ordQty, done: o.doneQty, status: o.status, fix: o.fixDate });
  }
  const used = new Map<string, number>(); // 같은 실적을 두 날 제안에 겹쳐 세지 않게(오래된 제안부터 씀)
  const res = [...sugg].reverse().map((s) => {
    const win = Array.from({ length: lag + 1 }, (_, i) => addDays(s.date, i));
    const ship = s.ship.map(([code, name, st, co, sz, q]) => {
      const k = `${code}|${st}|${co}|${sz}`;
      const mm = outBy.get(k);
      let got = 0;
      for (const d of win) { const uk = `${k}|${d}`; const avail = (mm?.get(d) || 0) - (used.get(uk) || 0); if (avail > 0 && got < q) { const take = Math.min(avail, q - got); got += take; used.set(uk, (used.get(uk) || 0) + take); } }
      return { code, name, style: st, color: co, size: sz, qty: q, done: got, status: got >= q ? "이행" : got > 0 ? "일부" : "미이행" };
    });
    const rt = s.rt.map(([fc, fn, tc, tn, st, co, sz, q]) => {
      const list = (rtBy.get(`${fc}|${tc}|${st}|${co}|${sz}`) || []).filter((x) => win.includes(x.date));
      const ord = list.reduce((a, x) => a + x.ord, 0), done = list.reduce((a, x) => a + x.done, 0);
      const fix = list.map((x) => x.fix).filter(Boolean).sort().pop() || "";
      return { from: fn || fc, to: tn || tc, fromCode: fc, toCode: tc, style: st, color: co, size: sz, qty: q, ordered: ord, done, fixDate: fix, status: !ord ? "지시 안 됨" : done >= Math.min(q, ord) && done > 0 ? (fix ? "입고확정" : "보냄") : "지시됨" };
    });
    const sum = (a: any[], k: string) => a.reduce((x, r) => x + (r[k] || 0), 0);
    const pending = s.date >= addDays(to, -lag); // 아직 기간 안 끝남
    return {
      date: s.date, savedAt: s.savedAt, pending,
      ship: { lines: ship.length, qty: sum(ship, "qty"), done: sum(ship, "done"), rate: sum(ship, "qty") ? sum(ship, "done") / sum(ship, "qty") : null, rows: ship },
      rt: { lines: rt.length, qty: sum(rt, "qty"), ordered: rt.filter((r) => r.ordered).reduce((a, r) => a + Math.min(r.qty, r.ordered), 0), done: rt.reduce((a, r) => a + Math.min(r.qty, r.done), 0), rows: rt },
    };
  }).reverse();
  return { ok: true, lag, outSavedAt: out.savedAt, dates: res };
}
