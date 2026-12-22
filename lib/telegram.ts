// MARK 2026-12-21 소천님: 카톡 "나에게 보내기"는 알림이 안 울려서 텔레그램 봇으로도 보냄(알림 옴, 이미지도 원본 크기로 보임).
// 준비: BotFather로 만든 봇 토큰을 Vercel env TELEGRAM_BOT_TOKEN에. 받을 사람·단톡방은 봇에게(또는 봇이 들어간 그룹에서) 말을 한 번 걸면
// GET /api/telegram?setup=1 이 getUpdates로 찾아 MARK_DB "텔레그램_수신"에 저장.
// 저장: A 대화ID · B 이름 · C 종류(private/group…) · D 받을알림(daily,weekly,midday,digest / all — 비우면 daily,weekly,midday,digest) · E 연결시각 · F 마지막결과
import { getDbSheetId, ensureSheetExistsById, getSheetValuesById, updateValuesById, appendValuesById } from "@/lib/googleSheets";

const TAB = "텔레그램_수신";
const HEADER = ["대화ID", "이름", "종류", "받을알림", "연결시각", "마지막결과"];
const DEFAULT_KINDS = "daily,weekly,midday,digest"; // stockout(월·목 온라인결품 PDF)은 골라서
const stamp = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);

export const telegramReady = () => !!process.env.TELEGRAM_BOT_TOKEN?.trim();
// 흔한 붙여넣기 실수(앞에 "bot" 붙음·따옴표·공백) 정리
const token = () => String(process.env.TELEGRAM_BOT_TOKEN || "").trim().replace(/^["'`]+|["'`]+$/g, "").replace(/^bot/i, "").replace(/\s+/g, "");
const api = (m: string) => `https://api.telegram.org/bot${token()}/${m}`;

async function tg(method: string, body?: any) {
  if (!telegramReady()) throw new Error("TELEGRAM_BOT_TOKEN이 없어요(Vercel 환경변수).");
  const r = await fetch(api(method), body instanceof FormData ? { method: "POST", body } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
  const j: any = await r.json().catch(() => ({}));
  if (!j.ok) throw new Error(`텔레그램 ${method} 실패: ${j.description || r.status}`);
  return j.result;
}

export type TgChat = { row: number; id: string; name: string; type: string; kinds: string; at: string; last: string };
export async function readTgChats(): Promise<TgChat[]> {
  const id = getDbSheetId();
  let v: any[][] = [], last: any = null;
  for (let i = 0; i < 3; i++) {
    try {
      await ensureSheetExistsById(id, TAB, HEADER);
      v = ((await getSheetValuesById(id, TAB, "A:F")) || []) as any[][];
      last = null;
      break;
    } catch (e) { last = e; await new Promise((r) => setTimeout(r, 8000 * (i + 1))); }
  }
  if (last) throw new Error(`텔레그램 받는 곳 목록 못 읽음: ${String(last?.message || last).slice(0, 100)}`);
  return v.slice(1).map((r, i) => ({ row: i + 2, id: String(r?.[0] || "").trim(), name: String(r?.[1] || ""), type: String(r?.[2] || ""), kinds: String(r?.[3] || "").trim(), at: String(r?.[4] || ""), last: String(r?.[5] || "") })).filter((x) => x.id);
}
async function setLast(c: TgChat, msg: string) {
  await updateValuesById(getDbSheetId(), `'${TAB}'!F${c.row}`, [[`${stamp()} ${msg}`.slice(0, 300)]]).catch(() => {});
}

/** 봇에게 온 메시지(최근 24시간 쌓인 것)에서 대화방을 찾아 저장 */
export async function discoverTgChats() {
  const me = await tg("getMe");
  const hook: any = await tg("getWebhookInfo").catch((e) => ({ error: String(e?.message || e) }));
  // 웹훅이 걸려 있으면 getUpdates가 비어서 옴 → 지움(쓰는 곳 없음)
  if (hook?.url) await tg("deleteWebhook", { drop_pending_updates: false }).catch(() => {});
  const ups: any[] = await tg("getUpdates", { timeout: 0, allowed_updates: [] });
  const found = new Map<string, { name: string; type: string }>();
  for (const u of ups) {
    const ch = u.message?.chat || u.my_chat_member?.chat || u.channel_post?.chat;
    if (!ch?.id) continue;
    const name = ch.title || [ch.first_name, ch.last_name].filter(Boolean).join(" ") || ch.username || String(ch.id);
    found.set(String(ch.id), { name, type: ch.type });
  }
  const cur = await readTgChats();
  const added: string[] = [];
  for (const [cid, v] of found) {
    if (cur.some((c) => c.id === cid)) continue;
    await appendValuesById(getDbSheetId(), `'${TAB}'!A:F`, [[cid, v.name, v.type, DEFAULT_KINDS, stamp(), "연결"]]);
    added.push(`${v.name}(${v.type})`);
  }
  return { bot: `@${me.username}`, canReadGroup: !!me.can_read_all_group_messages, joinGroups: me.can_join_groups, webhook: hook?.url || "", pending: hook?.pending_update_count, updates: ups.length, rawTypes: ups.map((u) => Object.keys(u).filter((k) => k !== "update_id").join("/")), added, chats: await readTgChats() };
}

const wants = (c: TgChat, kind: string) => {
  const k = (c.kinds || DEFAULT_KINDS).split(/[,\s]+/).filter(Boolean);
  return k.includes("all") || k.includes(kind.split("-")[0]);
};

/** 글 한 통(링크 버튼 선택) */
export async function sendTgText(chatId: string, text: string, link?: string, button = "자세히 보기") {
  return tg("sendMessage", {
    chat_id: chatId,
    text: text.slice(0, 4000),
    disable_web_page_preview: true,
    ...(link ? { reply_markup: { inline_keyboard: [[{ text: button, url: link }]] } } : {}),
  });
}
/** 이미지(PNG) 한 장 + 설명(1024자) */
export async function sendTgPhoto(chatId: string, png: Buffer, caption: string, link?: string, asDocument = false) {
  const fd = new FormData();
  fd.set("chat_id", chatId);
  fd.set("caption", caption.slice(0, 1000));
  if (link) fd.set("reply_markup", JSON.stringify({ inline_keyboard: [[{ text: "대시보드에서 보기", url: link }]] }));
  // 아주 긴 이미지는 사진(압축·잘림) 대신 파일로 보내야 원본 그대로 확대해서 볼 수 있음
  fd.set(asDocument ? "document" : "photo", new Blob([new Uint8Array(png)], { type: "image/png" }), "review.png");
  return tg(asDocument ? "sendDocument" : "sendPhoto", fd);
}

/** 이 종류 알림을 받는 텔레그램 대화방 모두에 보냄. png가 있으면 이미지 + 글, 없으면 글만. 실패해도 오류를 던지지 않음. */
export async function sendTgAll(kind: string, text: string, link?: string, png?: Buffer | null) {
  if (!telegramReady()) return [{ name: "-", ok: false, error: "TELEGRAM_BOT_TOKEN 없음" }];
  let chats: TgChat[] = [];
  try { chats = (await readTgChats()).filter((c) => wants(c, kind)); } catch (e: any) { return [{ name: "목록", ok: false, error: String(e?.message || e) }]; }
  const out: { name: string; ok: boolean; error?: string }[] = [];
  for (const c of chats) {
    try {
      if (png) {
        // 세로로 아주 길면(사진 비율 1:20 넘음) 파일로
        const tall = png.length > 0 && (() => { try { const h = png.readUInt32BE(20), w = png.readUInt32BE(16); return h / Math.max(1, w) > 10; } catch { return false; } })();
        await sendTgPhoto(c.id, png, text, link, tall);
      } else await sendTgText(c.id, text, link);
      out.push({ name: c.name, ok: true });
      await setLast(c, `${kind} ok`);
    } catch (e: any) {
      out.push({ name: c.name, ok: false, error: String(e?.message || e).slice(0, 160) });
      await setLast(c, `${kind} 실패 ${String(e?.message || e).slice(0, 120)}`);
    }
  }
  return out;
}

/** 파일(PDF 등) + 설명 — 이 종류를 받는 대화방 모두에. 파일이 없으면 글만. */
export async function sendTgFileAll(kind: string, file: Buffer | null, filename: string, caption: string, link?: string) {
  if (!telegramReady()) return [{ name: "-", ok: false, error: "TELEGRAM_BOT_TOKEN 없음" }];
  let chats: TgChat[] = [];
  try { chats = (await readTgChats()).filter((c) => wants(c, kind)); } catch (e: any) { return [{ name: "목록", ok: false, error: String(e?.message || e) }]; }
  const out: { name: string; ok: boolean; error?: string }[] = [];
  for (const c of chats) {
    try {
      if (file) {
        const fd = new FormData();
        fd.set("chat_id", c.id);
        fd.set("caption", caption.slice(0, 1000));
        if (link) fd.set("reply_markup", JSON.stringify({ inline_keyboard: [[{ text: "대시보드에서 보기", url: link }]] }));
        fd.set("document", new Blob([new Uint8Array(file)], { type: filename.endsWith(".pdf") ? "application/pdf" : "application/octet-stream" }), filename);
        await tg("sendDocument", fd);
      } else await sendTgText(c.id, `${caption}\n(보고서 파일 만들기 실패 — 대시보드에서 확인)`, link);
      out.push({ name: c.name, ok: true });
      await setLast(c, `${kind} ok`);
    } catch (e: any) {
      out.push({ name: c.name, ok: false, error: String(e?.message || e).slice(0, 160) });
      await setLast(c, `${kind} 실패 ${String(e?.message || e).slice(0, 120)}`);
    }
  }
  return out;
}
