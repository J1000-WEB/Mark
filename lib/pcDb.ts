// MARK 2026-12-26 소천님: PC 데이터 서버(erp-agent 옆 mark-db\server.js, Cloudflare 임시 터널로 밖에서 들어옴)
// 구글 시트 대신 PC에서 읽어 빠르게 + 시트 읽기 한도(서비스 계정 하나를 모두가 같이 씀) 피하기. PC가 안 되면 늘 구글 시트로(플랜 B).
// 주소: 임시 터널이라 PC가 켤 때마다 바뀜 → PC가 서명해서 POST /api/pc-db/register → MARK_DB `PC_DB_연결` A2(주소·등록시각·저장시각·지문·버전).
import crypto from "crypto";
import zlib from "zlib";
import { getDbSheetId, ensureSheetExistsById, getSheetValuesById, safeReplaceSheetValuesById } from "@/lib/googleSheets";

const REG_TAB = "PC_DB_연결";
const REG_HEAD = ["주소", "등록시각(ms)", "저장시각", "지문", "버전"];

// 잠금(2026-12-26 바꿈): PC .env와 Vercel의 서비스 계정 키가 같은 계정의 **다른 키**라 공유 비밀을 못 만듦 →
// 각자 자기 개인키로 서명, 상대는 구글이 공개하는 그 서비스 계정의 공개 인증서(x509)로 확인. 비밀을 주고받지 않음.
function privKey() {
  return (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n").trim().replace(/^["']|["']$/g, "");
}
const SA_EMAIL = () => (process.env.GOOGLE_CLIENT_EMAIL || "").trim();
export function pcSign(msg: string) {
  return crypto.sign("RSA-SHA256", Buffer.from(msg), privKey()).toString("base64url");
}
let certCache: { at: number; pems: string[] } | null = null;
async function googleCerts(force = false) {
  if (!force && certCache && Date.now() - certCache.at < 60 * 60 * 1000) return certCache.pems;
  const r = await fetch(`https://www.googleapis.com/robot/v1/metadata/x509/${encodeURIComponent(SA_EMAIL())}`, { cache: "no-store", signal: AbortSignal.timeout(8000) });
  const j = (await r.json()) as Record<string, string>;
  certCache = { at: Date.now(), pems: Object.values(j || {}) };
  return certCache.pems;
}
export async function pcVerify(msg: string, sig: string) {
  if (!sig) return false;
  const check = (pems: string[]) => pems.some((pem) => { try { return crypto.verify("RSA-SHA256", Buffer.from(msg), pem, Buffer.from(sig, "base64url")); } catch { return false; } });
  if (check(await googleCerts())) return true;
  if (certCache && Date.now() - certCache.at > 5 * 60 * 1000) return check(await googleCerts(true));
  return false;
}
function authHeader(method: string, pathname: string) {
  const at = Date.now();
  return `${at}.${pcSign(`${method} ${pathname} ${at}`)}`;
}

type Reg = { url: string; at: number; savedAt: string; fp: string; version: string };
let regCache: { at: number; reg: Reg | null } | null = null;
export async function readPcRegistration(force = false): Promise<Reg | null> {
  if (!force && regCache && Date.now() - regCache.at < 3 * 60 * 1000) return regCache.reg;
  const id = getDbSheetId();
  const row = (((await getSheetValuesById(id, REG_TAB, "A2:E2").catch(() => [])) || [])[0] || []) as any[];
  const reg = row[0] ? { url: String(row[0]), at: Number(row[1]) || 0, savedAt: String(row[2] || ""), fp: String(row[3] || ""), version: String(row[4] || "") } : null;
  regCache = { at: Date.now(), reg };
  return reg;
}
export async function writePcRegistration(reg: Omit<Reg, "savedAt">) {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, REG_TAB, REG_HEAD);
  const savedAt = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 19).replace("T", " ");
  await safeReplaceSheetValuesById(id, REG_TAB, [REG_HEAD, [reg.url, String(reg.at), savedAt, reg.fp, reg.version]]);
  regCache = { at: Date.now(), reg: { ...reg, savedAt } };
}

// 마지막 결과(상태 화면·점검용, 서버 인스턴스 메모리)
export const pcDbStatus: { lastGet?: { name: string; ok: boolean; ms: number; why?: string; at: string }; lastPut?: { name: string; ok: boolean; ms: number; why?: string; at: string } } = {};
// 등록이 25분 넘게 안 갱신됐으면(PC가 10분마다 다시 등록함) PC가 꺼진 걸로 보고 바로 시트로
const STALE_MS = 25 * 60 * 1000;
let downUntil = 0; // 연달아 실패하면 1분 동안은 PC를 안 거치고 바로 시트로(화면이 3.5초씩 늦어지지 않게)

async function pcFetch(pathname: string, init: RequestInit & { timeoutMs?: number } = {}) {
  const reg = await readPcRegistration();
  if (!reg?.url) throw new Error("PC 주소 없음");
  if (Date.now() - reg.at > STALE_MS) throw new Error("PC 등록이 오래됨(PC 꺼짐?)");
  const { timeoutMs = 3500, ...rest } = init;
  return fetch(reg.url + pathname, { ...rest, headers: { ...(rest.headers || {}), "x-mark-auth": authHeader(String(rest.method || "GET"), pathname.split("?")[0]) }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
}

export async function pcDbGet<T = any>(name: string, timeoutMs = 3500): Promise<{ data: T; meta: any; savedAt: string } | null> {
  if (Date.now() < downUntil) return null;
  const t0 = Date.now();
  try {
    const r = await pcFetch(`/data/${name}`, { timeoutMs });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const gz = Buffer.from(await r.arrayBuffer());
    const data = JSON.parse(zlib.gunzipSync(gz).toString("utf8"));
    let meta: any = {};
    try { meta = JSON.parse(decodeURIComponent(r.headers.get("x-mark-meta") || "{}")); } catch {}
    pcDbStatus.lastGet = { name, ok: true, ms: Date.now() - t0, at: new Date().toISOString() };
    return { data, meta, savedAt: r.headers.get("x-mark-saved-at") || "" };
  } catch (e: any) {
    const why = e?.message || String(e);
    pcDbStatus.lastGet = { name, ok: false, ms: Date.now() - t0, why, at: new Date().toISOString() };
    if (!/없음|HTTP 404|오래됨/.test(why)) { downUntil = Date.now() + 60 * 1000; regCache = null; }
    return null;
  }
}

export async function pcDbPut(name: string, data: any, meta: any = {}, timeoutMs = 20000) {
  const t0 = Date.now();
  try {
    const gz = zlib.gzipSync(Buffer.from(JSON.stringify(data)));
    const r = await pcFetch(`/data/${name}`, { method: "PUT", body: gz, headers: { "Content-Type": "application/octet-stream", "x-mark-meta": encodeURIComponent(JSON.stringify(meta)) }, timeoutMs });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok || !j.ok) throw new Error(j.error || `HTTP ${r.status}`);
    pcDbStatus.lastPut = { name, ok: true, ms: Date.now() - t0, at: new Date().toISOString() };
    return { ok: true as const, bytes: gz.length, ms: Date.now() - t0 };
  } catch (e: any) {
    const why = e?.message || String(e);
    pcDbStatus.lastPut = { name, ok: false, ms: Date.now() - t0, why, at: new Date().toISOString() };
    return { ok: false as const, error: why };
  }
}

export async function pcDbHealth() {
  try {
    const r = await pcFetch("/health", { timeoutMs: 8000 });
    return await r.json();
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  }
}

// ── 날짜별 보관 파일(2026-12-26): PC pip-archive.js가 시트와 같이 씀 → 대시보드는 PC 먼저, 없는 날짜만 시트 ──
export type PcDayKind = "sales-day" | "stock-day" | "stock-week";
const dayListCache = new Map<PcDayKind, { at: number; set: Set<string> }>();
export async function pcDbDayList(kind: PcDayKind): Promise<Set<string> | null> {
  const c = dayListCache.get(kind);
  if (c && Date.now() - c.at < 2 * 60 * 1000) return c.set;
  if (Date.now() < downUntil) return null;
  try {
    const r = await pcFetch(`/days/${kind}/list`, { timeoutMs: 4000 });
    const j: any = await r.json();
    if (!j?.ok) return null;
    const set = new Set<string>(j.dates || []);
    dayListCache.set(kind, { at: Date.now(), set });
    return set;
  } catch {
    downUntil = Date.now() + 60 * 1000;
    return null;
  }
}
/** 그 날짜들의 gzip(JSON) 원본. PC가 안 되면 null, 없는 날짜는 Map에서 빠짐 */
export async function pcDbDays(kind: PcDayKind, dates: string[]): Promise<Map<string, Buffer> | null> {
  const list = await pcDbDayList(kind);
  if (!list) return null;
  const want = [...new Set(dates)].filter((d) => list.has(d)).sort();
  const out = new Map<string, Buffer>();
  if (!want.length) return out;
  const t0 = Date.now();
  const perDayMs = kind === "sales-day" ? 150 : 800;
  try {
    for (let i = 0; i < want.length; i += 120) {
      const part = want.slice(i, i + 120);
      const r = await pcFetch(`/days/${kind}?dates=${part.join(",")}`, { timeoutMs: 8000 + part.length * perDayMs });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const buf = Buffer.from(await r.arrayBuffer());
      for (let p = 0; p < buf.length; ) {
        const dl = buf.readUInt8(p);
        const d = buf.toString("ascii", p + 1, p + 1 + dl);
        const len = buf.readUInt32BE(p + 1 + dl);
        out.set(d, buf.subarray(p + 5 + dl, p + 5 + dl + len));
        p += 5 + dl + len;
      }
    }
    pcDbStatus.lastGet = { name: `${kind}×${want.length}`, ok: true, ms: Date.now() - t0, at: new Date().toISOString() };
    return out;
  } catch (e: any) {
    pcDbStatus.lastGet = { name: `${kind}×${want.length}`, ok: false, ms: Date.now() - t0, why: e?.message || String(e), at: new Date().toISOString() };
    downUntil = Date.now() + 60 * 1000;
    return null;
  }
}
