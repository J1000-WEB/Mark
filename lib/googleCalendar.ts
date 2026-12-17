/**
 * 2026-12-17 소천님: 판매전체상 캘린더에 구글캘린더 일정.
 * 방식 = 캘린더를 대시보드 서비스 계정(GOOGLE_CLIENT_EMAIL)에 "일정 보기" 권한으로 공유 → Calendar API로 읽기.
 * 읽을 캘린더 목록 = MARK_DB `캘린더_설정`(A 캘린더ID · B 이름 · C 저장시각) — 판매전체상 화면에서 추가/삭제.
 * ⚠ GCP 프로젝트에 Google Calendar API 사용 설정 필요(안 돼 있으면 오류 메시지에 그대로 나옴).
 */
import { google } from "googleapis";
import { getPrivateKey, getDbSheetId, getSheetValuesById, ensureSheetExistsById, replaceSheetValuesById } from "@/lib/googleSheets";

const TAB = "캘린더_설정";
const HEADER = ["캘린더ID", "이름", "저장시각"];

let tokenCache: { at: number; token: string } | null = null;
async function token() {
  if (tokenCache && Date.now() - tokenCache.at < 30 * 60 * 1000) return tokenCache.token;
  const auth = new google.auth.JWT({ email: process.env.GOOGLE_CLIENT_EMAIL, key: getPrivateKey(), scopes: ["https://www.googleapis.com/auth/calendar.readonly"] });
  const t = await auth.authorize();
  tokenCache = { at: Date.now(), token: String(t.access_token) };
  return tokenCache.token;
}

export function serviceAccountEmail() {
  return String(process.env.GOOGLE_CLIENT_EMAIL || "");
}

export type CalSetting = { id: string; name: string };
export async function readCalendarSettings(): Promise<CalSetting[]> {
  await ensureSheetExistsById(getDbSheetId(), TAB, HEADER);
  const rows = await getSheetValuesById(getDbSheetId(), TAB, "A:C");
  return rows.slice(1).map((r) => ({ id: String(r[0] || "").trim(), name: String(r[1] || "").trim() })).filter((x) => x.id);
}
export async function saveCalendarSettings(list: CalSetting[]) {
  await ensureSheetExistsById(getDbSheetId(), TAB, HEADER);
  const now = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
  const seen = new Set<string>();
  const rows = list.map((x) => ({ id: String(x.id || "").trim(), name: String(x.name || "").trim() })).filter((x) => x.id && !seen.has(x.id) && seen.add(x.id)).map((x) => [x.id, x.name, now]);
  await replaceSheetValuesById(getDbSheetId(), TAB, [HEADER, ...rows], "A:C");
}

export type CalEvent = { id: string; calendarId: string; calendarName: string; title: string; startDate: string; endDate: string; allDay: boolean; time?: string; location?: string; description?: string };

const kstDate = (iso: string) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(0, 10);
const kstTime = (iso: string) => new Date(Date.parse(iso) + 9 * 3600e3).toISOString().slice(11, 16);
const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/** from~to(YYYY-MM-DD, 포함) 사이 일정 */
export async function readCalendarEvents(from: string, to: string) {
  const cals = await readCalendarSettings();
  const out: CalEvent[] = [];
  const status: { id: string; name: string; ok: boolean; count: number; error?: string }[] = [];
  if (!cals.length) return { events: out, calendars: status };
  let tk = "";
  try { tk = await token(); } catch (e: any) {
    return { events: out, calendars: cals.map((c) => ({ id: c.id, name: c.name || c.id, ok: false, count: 0, error: `로그인 실패: ${String(e?.message || e).slice(0, 150)}` })) };
  }
  const timeMin = new Date(Date.parse(`${from}T00:00:00+09:00`)).toISOString();
  const timeMax = new Date(Date.parse(`${addDay(to, 1)}T00:00:00+09:00`)).toISOString();
  for (const cal of cals) {
    try {
      let pageToken = "";
      let n = 0;
      let calName = cal.name;
      do {
        const q = new URLSearchParams({ timeMin, timeMax, singleEvents: "true", orderBy: "startTime", maxResults: "250", timeZone: "Asia/Seoul" });
        if (pageToken) q.set("pageToken", pageToken);
        const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(cal.id)}/events?${q}`, { headers: { Authorization: `Bearer ${tk}` }, cache: "no-store" });
        const j: any = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j?.error?.message || `HTTP ${r.status}`);
        if (!calName) calName = String(j.summary || cal.id);
        for (const e of j.items || []) {
          if (e.status === "cancelled") continue;
          const allDay = !!e.start?.date;
          const startDate = allDay ? e.start.date : kstDate(e.start?.dateTime);
          // 종일 일정의 end.date는 다음 날(배타) → 하루 빼서 포함 끝으로
          const endDate = allDay ? addDay(e.end?.date || e.start.date, -1) : kstDate(e.end?.dateTime || e.start?.dateTime);
          out.push({ id: `gcal-${e.id}`, calendarId: cal.id, calendarName: calName, title: String(e.summary || "(제목 없음)"), startDate, endDate: endDate < startDate ? startDate : endDate,
            allDay, time: allDay ? undefined : `${kstTime(e.start.dateTime)}${e.end?.dateTime ? `~${kstTime(e.end.dateTime)}` : ""}`, location: e.location || undefined, description: e.description ? String(e.description).slice(0, 300) : undefined });
          n++;
        }
        pageToken = j.nextPageToken || "";
      } while (pageToken);
      status.push({ id: cal.id, name: calName, ok: true, count: n });
    } catch (e: any) {
      status.push({ id: cal.id, name: cal.name || cal.id, ok: false, count: 0, error: String(e?.message || e).slice(0, 200) });
    }
  }
  return { events: out, calendars: status };
}
