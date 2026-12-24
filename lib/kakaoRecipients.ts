// MARK 2026-12-07 소천님: 카톡 알림을 다른 사람(팀장님 등)에게도 — 받는 사람마다 각자 MARK 카카오 연결(나에게 보내기)을 한 번 하면 그 사람 "나와의 채팅"으로 같은 알림이 감.
// 준비: 카카오 개발자 앱에 받는 사람을 팀원으로 등록(심사 전엔 팀원만 연결 가능). 연결 링크 = /api/kakao/login?r=<이름>
// 저장: MARK_DB "카카오_수신자" — A 이름 · B 토큰(JSON) · C 연결시각 · D 받을 알림(daily,weekly,midday,digest / all, 비우면 daily,weekly,midday) · E 마지막 결과
import { getDbSheetId, ensureSheetExistsById, getSheetValuesById, updateValuesById, appendValuesById } from "@/lib/googleSheets";
import { kakaoKey, kakaoEnabled, KAKAO_REDIRECT, refreshVerified, tokenWorks } from "@/lib/kakao";

const TAB = "카카오_수신자";
const HEADER = ["이름", "토큰(JSON)", "연결시각", "받을알림", "마지막결과"];
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || process.env.MARK_BASE_URL || "https://mark-khaki.vercel.app").replace(/\/$/, "");
const stamp = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
const DEFAULT_KINDS = "daily,weekly,midday";
type Tok = { access: string; refresh: string; accessExp: number; refreshExp: number };

export function recipientLoginUrl(name: string) {
  const q = new URLSearchParams({ client_id: kakaoKey(), redirect_uri: KAKAO_REDIRECT, response_type: "code", scope: "talk_message", state: `r:${encodeURIComponent(name)}`, prompt: "login" });
  return `https://kauth.kakao.com/oauth/authorize?${q}`;
}

// 2026-12-15: 15시 리뷰가 팀장님·한선아님께 안 감 — 이 목록 읽기가 시트 읽기 한도(429)로 실패하면 빈 목록으로 넘어가
// 아무에게도 안 보내고 기록도 안 남았음. 이제 10·20·30초 뒤 다시 읽고, 그래도 안 되면 오류를 냄(로그에 남음).
async function readAll() {
  const id = getDbSheetId();
  let v: any[][] = [], last: any = null;
  for (let i = 0; i < 4; i++) {
    try {
      await ensureSheetExistsById(id, TAB, HEADER);
      v = ((await getSheetValuesById(id, TAB, "A:E")) || []) as any[][];
      last = null;
      break;
    } catch (e) { last = e; if (i < 3) await new Promise((res) => setTimeout(res, 10000 * (i + 1))); }
  }
  if (last) throw new Error(`받는 사람 목록 못 읽음: ${String(last?.message || last).slice(0, 120)}`);
  return v.map((r, i) => ({ row: i + 1, name: String(r?.[0] || "").trim(), tok: (() => { try { return JSON.parse(String(r?.[1] || "null")) as Tok | null; } catch { return null; } })(), at: String(r?.[2] || ""), kinds: String(r?.[3] || "").trim(), last: String(r?.[4] || "") })).slice(1).filter((x) => x.name);
}
async function writeRow(row: number | null, vals: any[]) {
  const id = getDbSheetId();
  if (row) await updateValuesById(id, `'${TAB}'!A${row}:E${row}`, [vals]);
  else await appendValuesById(id, `'${TAB}'!A:E`, [vals]);
}

async function tokenRequest(params: Record<string, string>) {
  const body = new URLSearchParams({ client_id: kakaoKey(), ...params });
  if (process.env.KAKAO_CLIENT_SECRET?.trim()) body.set("client_secret", process.env.KAKAO_CLIENT_SECRET.trim());
  const r = await fetch("https://kauth.kakao.com/oauth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" }, body });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`카카오 토큰 실패: ${j.error_description || j.error || r.status}`);
  return j;
}

/** 로그인 콜백(state r:이름): 그 사람 토큰 저장(같은 이름이면 덮어씀, 받을 알림 설정은 유지) */
export async function saveRecipientFromCode(name: string, code: string) {
  const j = await tokenRequest({ grant_type: "authorization_code", redirect_uri: KAKAO_REDIRECT, code });
  const now = Date.now();
  const tok: Tok = { access: j.access_token, refresh: j.refresh_token, accessExp: now + (j.expires_in || 21599) * 1000, refreshExp: now + (j.refresh_token_expires_in || 5183999) * 1000 };
  const all = await readAll();
  const cur = all.find((x) => x.name === name);
  await writeRow(cur?.row || null, [name, JSON.stringify(tok), stamp(), cur?.kinds || DEFAULT_KINDS, "연결"]);
  return { scope: String(j.scope || ""), tok };
}

async function accessFor(r: { row: number; name: string; tok: Tok | null; at: string; kinds: string; last: string }, force = false) {
  const t = r.tok;
  if (!t?.refresh) throw new Error("연결 안 됨");
  const now = Date.now();
  if (!force && t.access && t.accessExp - now > 5 * 60 * 1000) return t.access;
  if (t.refreshExp && t.refreshExp < now) throw new Error("연결 만료 — 다시 연결 필요");
  const j = await refreshVerified(t.refresh);
  const next: Tok = { access: j.access_token, accessExp: now + (j.expires_in || 21599) * 1000, refresh: j.refresh_token || t.refresh, refreshExp: j.refresh_token ? now + (j.refresh_token_expires_in || 5183999) * 1000 : t.refreshExp };
  r.tok = next;
  await writeRow(r.row, [r.name, JSON.stringify(next), r.at, r.kinds, r.last]);
  return next.access;
}

async function memo(access: string, text: string, link: string, button: string | false) {
  const msg = text.length > 200 ? text.slice(0, 197) + "…" : text;
  const template: any = { object_type: "text", text: msg, link: { web_url: link, mobile_web_url: link } };
  if (button === false) template.buttons = [];
  else template.button_title = button;
  const r = await fetch("https://kapi.kakao.com/v2/api/talk/memo/default/send", {
    method: "POST",
    headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
    body: new URLSearchParams({ template_object: JSON.stringify(template) }),
  });
  const j: any = await r.json().catch(() => ({}));
  return r.ok && j.result_code === 0 ? "" : `${r.status}:${j?.code ?? ""}:${String(j?.msg || "").slice(0, 60)}`;
}

/** kind(daily·weekly·midday·digest·test)를 받기로 한 사람들에게 보냄. only = 이름 하나만 */
export async function sendToRecipients(kind: string, text: string, link = SITE, opts: { button?: string | false; only?: string; onlyMissing?: boolean } = {}) {
  if (!kakaoKey()) return [];
  if (!kakaoEnabled() && kind !== "test") return []; // 2026-12-24 카톡 끔(연결 시험만 허용)
  const all = await readAll();
  const out: { name: string; ok: boolean; error?: string }[] = [];
  const today = stamp().slice(0, 10);
  for (const r of all) {
    if (opts.only && r.name !== opts.only) continue;
    // 재시도 크론: 오늘 이 종류를 이미 받은 분은 건너뜀(마지막 기록이 "오늘 … 종류 ok")
    if (opts.onlyMissing && r.last.startsWith(today) && r.last.includes(` ${kind} ok`)) continue;
    const kinds = (r.kinds || DEFAULT_KINDS).split(/[,\s]+/).filter(Boolean);
    if (!opts.only && kind !== "test" && !kinds.includes("all") && !kinds.includes(kind)) continue;
    let err = "";
    try {
      err = await memo(await accessFor(r), text, link, opts.button ?? "자세히 보기");
      if (err) {
        // 토큰이 죽었으면 바로 새로(확인된) 받고, 살아 있으면 20초 쉬고 다시
        const cur = r.tok?.access || "";
        if (cur && (await tokenWorks(cur))) await new Promise((res) => setTimeout(res, 20000));
        err = await memo(await accessFor(r, true), text, link, opts.button ?? "자세히 보기");
      }
    } catch (e: any) {
      err = String(e?.message || e);
    }
    r.last = `${stamp()} ${kind} ${err ? `실패 ${err}` : "ok"}`;
    await writeRow(r.row, [r.name, JSON.stringify(r.tok), r.at, r.kinds, r.last]).catch(() => {});
    out.push({ name: r.name, ok: !err, ...(err ? { error: err } : {}) });
  }
  return out;
}

export async function listRecipients() {
  return (await readAll()).map((r) => ({
    name: r.name, connected: !!r.tok?.refresh, connectedAt: r.at, kinds: r.kinds || DEFAULT_KINDS, last: r.last,
    refreshUntil: r.tok?.refreshExp ? new Date(r.tok.refreshExp + 9 * 3600 * 1000).toISOString().slice(0, 10) : "",
    loginLink: `${SITE}/api/kakao/login?r=${encodeURIComponent(r.name)}`,
  }));
}
export async function setRecipientKinds(name: string, kinds: string) {
  const r = (await readAll()).find((x) => x.name === name);
  if (!r) throw new Error("그 이름이 없어요");
  await writeRow(r.row, [r.name, JSON.stringify(r.tok), r.at, kinds, r.last]);
}
export async function removeRecipient(name: string) {
  const r = (await readAll()).find((x) => x.name === name);
  if (!r) return false;
  await writeRow(r.row, ["", "", "", "", ""]);
  return true;
}
/** 매일 크론: refresh가 1달 안 남은 사람은 연장 */
/** 2026-12-09: 발송 전에 받는 분 토큰도 미리 새로 받기(만료된 뒤 처음 새로 받은 토큰이 한동안 거절되는 일 — 15시 리뷰 이틀 연속) */
export async function warmRecipients() {
  const out: { name: string; ok: boolean; error?: string }[] = [];
  for (const r of await readAll().catch(() => [])) {
    if (!r.tok?.refresh) continue;
    try { const a = await accessFor(r, true); out.push({ name: r.name, ok: await tokenWorks(a) }); }
    catch (e: any) { out.push({ name: r.name, ok: false, error: String(e?.message || e).slice(0, 80) }); }
  }
  return out;
}
export async function recipientsKeepAlive() {
  const out: string[] = [];
  for (const r of await readAll().catch(() => [])) {
    if (!r.tok?.refresh || r.tok.refreshExp - Date.now() > 31 * 24 * 3600 * 1000) continue;
    await accessFor(r, true).then(() => out.push(r.name)).catch(() => {});
  }
  return out;
}

/** 점검: 받는 분 토큰 상태(값은 안 돌려줌). 저장 토큰 → 새로 받기 3번 각각 access_token_info 결과 */
export async function diagRecipient(name: string) {
  const r = (await readAll()).find((x) => x.name === name);
  if (!r?.tok?.refresh) return { ok: false, error: "연결 안 됨" };
  const info = async (tok: string) => {
    const x = await fetch("https://kapi.kakao.com/v1/user/access_token_info", { headers: { Authorization: `Bearer ${tok}` } });
    const j: any = await x.json().catch(() => ({}));
    return { status: x.status, code: j.code, msg: j.msg, app_id: j.app_id };
  };
  const out: any = { stored: await info(r.tok.access), refreshUntil: new Date(r.tok.refreshExp + 9 * 3600 * 1000).toISOString().slice(0, 16), tries: [] };
  for (let i = 0; i < 3; i++) {
    try {
      const j = await tokenRequest({ grant_type: "refresh_token", refresh_token: r.tok.refresh });
      const inf = await info(j.access_token);
      out.tries.push({ newRefresh: !!j.refresh_token, scope: j.scope, ...inf });
      if (inf.status === 200) {
        r.tok = { ...r.tok, access: j.access_token, accessExp: Date.now() + (j.expires_in || 21599) * 1000 };
        await writeRow(r.row, [r.name, JSON.stringify(r.tok), r.at, r.kinds, r.last]);
        break;
      }
    } catch (e: any) { out.tries.push({ error: String(e?.message || e) }); }
    await new Promise((res) => setTimeout(res, 3000));
  }
  return { ok: true, ...out };
}
