// MARK 2026-11-27 소천님: 알림을 카카오톡 "나에게 보내기"로도(메일과 같이). 받은 메시지는 카톡에서 팀방으로 전달.
// 준비: Vercel 환경변수 KAKAO_REST_KEY(카카오 개발자 앱 REST API 키, 선택 KAKAO_CLIENT_SECRET), 카카오 로그인 Redirect URI = <사이트>/api/kakao/callback,
//       동의항목 "카카오톡 메시지 전송(talk_message)". 소천님이 /api/kakao/login 한 번 열어서 허락 → 토큰을 MARK_DB "카카오_토큰" A2에 저장.
// 토큰: access 약 6시간·refresh 약 2개월. 보낼 때마다 access가 끝났으면 refresh로 새로 받고, refresh가 1달 안 남으면 카카오가 새 refresh를 줘서 같이 저장.
import { getDbSheetId, ensureSheetExistsById, getSheetValuesById, getSheetsClient } from "@/lib/googleSheets";

const TAB = "카카오_토큰";
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || process.env.MARK_BASE_URL || "https://mark-khaki.vercel.app").replace(/\/$/, "");
export const KAKAO_REDIRECT = `${SITE}/api/kakao/callback`;

type Tok = { access: string; refresh: string; accessExp: number; refreshExp: number; savedAt?: string };

export function kakaoKey() {
  return (process.env.KAKAO_REST_KEY || "").trim();
}
export function kakaoLoginUrl() {
  const q = new URLSearchParams({ client_id: kakaoKey(), redirect_uri: KAKAO_REDIRECT, response_type: "code", scope: "talk_message" });
  return `https://kauth.kakao.com/oauth/authorize?${q}`;
}

async function readTok(): Promise<Tok | null> {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, TAB, ["토큰(JSON)", "저장시각"]);
  const v = await getSheetValuesById(id, TAB, "A2:A2").catch(() => [] as any[][]);
  try {
    return JSON.parse(String(v?.[0]?.[0] || "null"));
  } catch {
    return null;
  }
}
async function writeTok(t: Tok) {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, TAB, ["토큰(JSON)", "저장시각"]);
  const stamp = new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
  const sheets = await getSheetsClient();
  await sheets.spreadsheets.values.update({ spreadsheetId: id, range: `'${TAB}'!A2:B2`, valueInputOption: "RAW", requestBody: { values: [[JSON.stringify({ ...t, savedAt: stamp }), stamp]] } });
}

/** 2026-12-08: 15시 리뷰 때 새로 받은 토큰이 받자마자(그리고 1시간 넘게) -401 "already expired"였음(소천님·팀장님 둘 다).
 *  같은 refresh로 다시 받은 토큰은 바로 됨 → 새로 받으면 access_token_info로 바로 확인하고, 안 되면 3초·6초 쉬고 다시 받음(최대 3번). */
export async function tokenWorks(access: string) {
  const r = await fetch("https://kapi.kakao.com/v1/user/access_token_info", { headers: { Authorization: `Bearer ${access}` } }).catch(() => null);
  return !!r && r.status === 200;
}
export async function refreshVerified(refresh: string) {
  let j: any = null;
  for (let i = 0; i < 3; i++) {
    if (i) await new Promise((res) => setTimeout(res, 3000 * i));
    j = await tokenRequest({ grant_type: "refresh_token", refresh_token: refresh });
    if (await tokenWorks(j.access_token)) return j;
    if (j.refresh_token) refresh = j.refresh_token;
  }
  return j;
}

export async function tokenRequest(params: Record<string, string>) {
  const body = new URLSearchParams({ client_id: kakaoKey(), ...params });
  if (process.env.KAKAO_CLIENT_SECRET?.trim()) body.set("client_secret", process.env.KAKAO_CLIENT_SECRET.trim());
  const r = await fetch("https://kauth.kakao.com/oauth/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" }, body });
  const j: any = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw new Error(`카카오 토큰 실패: ${j.error_description || j.error || r.status}`);
  return j;
}

/** 로그인 콜백: code → 토큰 저장 */
export async function kakaoExchangeCode(code: string) {
  const j = await tokenRequest({ grant_type: "authorization_code", redirect_uri: KAKAO_REDIRECT, code });
  const now = Date.now();
  await writeTok({ access: j.access_token, refresh: j.refresh_token, accessExp: now + (j.expires_in || 21599) * 1000, refreshExp: now + (j.refresh_token_expires_in || 5183999) * 1000 });
  return { scope: j.scope || "" };
}

/** 유효한 access 토큰(필요하면 새로 받음). force=true면 access가 남아 있어도 갱신(refresh 연장용) */
// 같은 실행 안에서 여러 통 보낼 때 시트를 매번 읽지 않게(구글 시트 1분 읽기 한도)
// 2026-11-30: 따뜻한 서버(전날 실행)가 들고 있던 예전 토큰을 다시 쓰다 거절당할 수 있어 메모리 캐시는 3분만
let memTok: Tok | null = null;
let memAt = 0;
export async function kakaoAccess(force = false): Promise<string> {
  if (!force && memTok?.access && Date.now() - memAt < 3 * 60 * 1000 && memTok.accessExp - Date.now() > 5 * 60 * 1000) return memTok.access;
  const t = await readTok();
  memTok = t;
  memAt = Date.now();
  if (!t?.refresh) throw new Error("카카오 연결 안 됨 — /api/kakao/login 에서 한 번 로그인해 주세요.");
  const now = Date.now();
  if (!force && t.access && t.accessExp - now > 5 * 60 * 1000) return t.access;
  if (t.refreshExp && t.refreshExp < now) throw new Error("카카오 연결이 만료됐어요 — /api/kakao/login 에서 다시 로그인해 주세요.");
  const j = await refreshVerified(t.refresh);
  const next: Tok = {
    access: j.access_token,
    accessExp: now + (j.expires_in || 21599) * 1000,
    refresh: j.refresh_token || t.refresh, // 만료 1달 안 남았을 때만 새로 줌
    refreshExp: j.refresh_token ? now + (j.refresh_token_expires_in || 5183999) * 1000 : t.refreshExp,
  };
  await writeTok(next);
  memTok = next;
  memAt = Date.now();
  return next.access;
}

export async function kakaoStatus() {
  const t = await readTok().catch(() => null);
  return {
    hasKey: !!kakaoKey(),
    keyLen: kakaoKey().trim().length, // 보통 32
    keyHasSpace: kakaoKey() !== kakaoKey().trim(),
    hasSecret: !!process.env.KAKAO_CLIENT_SECRET,
    secretLen: (process.env.KAKAO_CLIENT_SECRET || "").trim().length,
    secretHasSpace: (process.env.KAKAO_CLIENT_SECRET || "") !== (process.env.KAKAO_CLIENT_SECRET || "").trim(),
    connected: !!t?.refresh,
    refreshUntil: t?.refreshExp ? new Date(t.refreshExp + 9 * 3600 * 1000).toISOString().slice(0, 10) : "",
    savedAt: t?.savedAt || "",
  };
}

/** 2026-12-24 소천님: 카톡 알림 끔(텔레그램으로 대신 받음). 다시 켜려면 Vercel 환경변수 KAKAO_ENABLED=1.
 *  꺼져 있으면 보낸 걸로 처리(ok + skipped) — 재시도 크론이 같은 리뷰를 다시 만들거나 텔레그램을 또 보내지 않게. */
export function kakaoEnabled() { return (process.env.KAKAO_ENABLED || "").trim() === "1"; }

/** 카톡 "나와의 채팅"으로 텍스트(200자까지) + 대시보드 버튼 */
export async function sendKakaoMemo(text: string, link = SITE, opts: { button?: string | false } = {}): Promise<{ ok: boolean; error?: string; tries?: string[]; retried?: string[]; skipped?: string }> {
  if (!kakaoEnabled()) return { ok: true, skipped: "카톡 끔(KAKAO_ENABLED 아님)" };
  if (!kakaoKey()) return { ok: false, error: "KAKAO_REST_KEY 환경변수가 없어요." };
  try {
    let access = await kakaoAccess();
    const msg = text.length > 200 ? text.slice(0, 197) + "…" : text;
    const template: any = { object_type: "text", text: msg, link: { web_url: link, mobile_web_url: link } };
    // 버튼 없이(점검 알림) = buttons: [] / 기본 "대시보드 열기"
    if (opts.button === false) template.buttons = [];
    else template.button_title = opts.button || "대시보드 열기";
    const send = () =>
      fetch("https://kapi.kakao.com/v2/api/talk/memo/default/send", {
        method: "POST",
        headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/x-www-form-urlencoded;charset=utf-8" },
        body: new URLSearchParams({ template_object: JSON.stringify(template) }),
      });
    let r = await send();
    let j: any = await r.json().catch(() => ({}));
    // 2026-11-29~30: 아침 크론에서 "access token is already expired"(-401)로 거절, 몇 분 뒤 같은 토큰은 잘 됨 →
    // 실패하면 30초·1분 쉬고(2026-11-30 소천님, 10분 뒤는 따로 도는 재시도 크론) 시트에서 토큰을 다시 읽어(다른 실행이 새로 받았을 수 있음) 다시 보냄, 같은 토큰으로 두 번 실패하면 그때 새로 받음
    const errs: string[] = [];
    const tried = new Map<string, number>();
    for (const wait of [30000, 60000]) {
      if (r.ok && j.result_code === 0) break;
      errs.push(`${r.status}:${j?.code ?? ""}:${String(j?.msg || "").slice(0, 60)}`);
      tried.set(access, (tried.get(access) || 0) + 1);
      // 2026-12-08: 토큰 자체가 죽었으면(access_token_info도 401) 기다리지 않고 바로 새로 받음(확인된 토큰)
      if (!(await tokenWorks(access))) {
        memTok = null;
        access = await kakaoAccess(true);
      } else {
        await new Promise((res) => setTimeout(res, wait));
        memTok = null;
        const fromSheet = await kakaoAccess().catch(() => "");
        access = fromSheet && (tried.get(fromSheet) || 0) < 2 ? fromSheet : await kakaoAccess(true);
      }
      r = await send();
      j = await r.json().catch(() => ({}));
    }
    if (!r.ok || j.result_code !== 0) {
      errs.push(`${r.status}:${j?.code ?? ""}:${String(j?.msg || "").slice(0, 60)}`);
      return { ok: false, error: j.msg || `카톡 발송 실패(${r.status})`, tries: errs };
    }
    if (errs.length) return { ok: true, retried: errs };
    return { ok: true };
  } catch (e: any) {
    return { ok: false, error: e?.message || String(e) };
  }
}

/** 2026-12-01 점검: 저장된 토큰을 카카오 access_token_info로 확인(토큰 값은 안 돌려줌). refresh=true면 새로 받은 뒤 바로 확인 */
export async function kakaoDiag(refresh = false) {
  const info = async (tok: string) => {
    const r = await fetch("https://kapi.kakao.com/v1/user/access_token_info", { headers: { Authorization: `Bearer ${tok}` } });
    const j: any = await r.json().catch(() => ({}));
    return { status: r.status, code: j.code, msg: j.msg, expires_in: j.expires_in, app_id: j.app_id, id: j.id ? "있음" : "" };
  };
  const t = await readTok();
  if (!t?.access) return { ok: false, error: "토큰 없음" };
  const now = Date.now();
  const out: any = { savedAt: t.savedAt, localExpiresInSec: Math.round((t.accessExp - now) / 1000), tokenLen: t.access.length, stored: await info(t.access) };
  if (refresh) {
    const j = await tokenRequest({ grant_type: "refresh_token", refresh_token: t.refresh });
    out.refreshResp = { expires_in: j.expires_in, token_type: j.token_type, newRefresh: !!j.refresh_token, scope: j.scope, sameAsStored: j.access_token === t.access };
    out.fresh = await info(j.access_token);
    out.oldAfterRefresh = await info(t.access);
    const next: Tok = { access: j.access_token, accessExp: now + (j.expires_in || 21599) * 1000, refresh: j.refresh_token || t.refresh, refreshExp: j.refresh_token ? now + (j.refresh_token_expires_in || 5183999) * 1000 : t.refreshExp };
    await writeTok(next);
    memTok = next;
    memAt = Date.now();
  }
  return { ok: true, ...out };
}

/** 매일 크론에서 불러 refresh 토큰이 끊기지 않게(1달 안 남으면 카카오가 새로 줌) */
export async function kakaoKeepAlive() {
  const t = await readTok().catch(() => null);
  if (!t?.refresh || !kakaoKey()) return { skipped: true };
  if (t.refreshExp - Date.now() > 31 * 24 * 3600 * 1000) return { skipped: true, refreshUntil: new Date(t.refreshExp).toISOString().slice(0, 10) };
  await kakaoAccess(true);
  return { refreshed: true };
}
