// MARK 2026-12-26 소천님: PC 데이터 서버(erp-agent 옆 mark-db\server.js, Cloudflare 임시 터널로 밖에서 들어옴)
// 구글 시트 대신 PC에서 읽어 빠르게 + 시트 읽기 한도(서비스 계정 하나를 모두가 같이 씀) 피하기. PC가 안 되면 늘 구글 시트로(플랜 B).
// 잠금 비밀값 = 서비스 계정 키에서 계산(PC .env와 Vercel 환경변수에 이미 있는 같은 키) — 따로 주고받지 않음, server.js KEY와 같은 식.
// 주소: 임시 터널이라 PC가 켤 때마다 바뀜 → PC가 서명해서 POST /api/pc-db/register → MARK_DB `PC_DB_연결` A2(주소·등록시각·저장시각·지문·버전).
import crypto from "crypto";
import zlib from "zlib";
import { getDbSheetId, ensureSheetExistsById, getSheetValuesById, safeReplaceSheetValuesById } from "@/lib/googleSheets";

const REG_TAB = "PC_DB_연결";
const REG_HEAD = ["주소", "등록시각(ms)", "저장시각", "지문", "버전"];

function keyParts() {
  const email = (process.env.GOOGLE_CLIENT_EMAIL || "").trim().toLowerCase();
  const pk = (process.env.GOOGLE_PRIVATE_KEY || "").replace(/\\n/g, "\n").trim().replace(/^["']|["']$/g, "");
  if (!email || !pk) return null;
  // 키 글자 모양(줄바꿈·따옴표)이 PC .env와 Vercel에서 달라도 같은 값이 나오게 실제 키 데이터(DER)로 바꿔서 씀
  let der = pk;
  try { der = crypto.createPrivateKey(pk).export({ type: "pkcs8", format: "der" }).toString("base64"); } catch {}
  return { email, der, parsed: der !== pk };
}
const h = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
export function pcDbKey(): string {
  const k = keyParts();
  return k ? h(`mark-pc-db-v2|${k.email}|${k.der}`) : "";
}
export function pcDbKeyDiag() {
  const k = keyParts();
  return k ? { email: h(k.email).slice(0, 8), pk: h(k.der).slice(0, 8), parsed: k.parsed } : {};
}
export function pcDbFingerprint() {
  const k = pcDbKey();
  return k ? crypto.createHash("sha256").update(k).digest("hex").slice(0, 8) : "";
}
function hmac(s: string) {
  return crypto.createHmac("sha256", pcDbKey()).update(s).digest("hex");
}
export function verifyPcSig(url: string, at: number, sig: string) {
  if (!pcDbKey() || !sig) return false;
  const want = hmac(`${url}|${at}`);
  return want.length === sig.length && crypto.timingSafeEqual(Buffer.from(want), Buffer.from(sig));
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
  return fetch(reg.url + pathname, { ...rest, headers: { ...(rest.headers || {}), "x-mark-key": pcDbKey() }, signal: AbortSignal.timeout(timeoutMs), cache: "no-store" });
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
