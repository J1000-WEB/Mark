// 2026-12-18 소천님: VMD팀 대시보드(https://daeun31.github.io/vmd-dashboard/)의 라운딩 일정을 캘린더 "일정" 줄에 같이 보여줌(읽기만).
// 그 대시보드가 라운딩 일정을 두 군데서 합쳐 씀 — 똑같이 합침:
//  ① 일정 시트(웹에 게시된 CSV: 날짜 "2026. 5. 15" · 구분(민지/다은/전체/기타) · 내용(매장명 또는 "다은 대휴" 같은 개인 일정)) — 5~11월 초 기록
//  ② 업무일지(Apps Script ?action=list, items[] kind "라운딩"·date·who·text(매장명)) — 요즘 일정은 여기에 들어감
// 휴가·반차·기타 일정은 빼고 매장 라운딩만. 같은 날·같은 매장은 한 번만.
import type { CalEvent } from "@/lib/googleCalendar";

const SCHEDULE_CSV =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vSh97mBwhOpIFBkqqZ5MNfh9hHOCjRlb7E2L2wZ5Y5biQmAZolWIzKnArYbZk-jDP4d5Z1T53AJVs7g/pub?gid=2038188993&single=true&output=csv";
const WORKLOG_URL = "https://script.google.com/macros/s/AKfycbwMKJ37itabdIITiPDUwD7kegyLnbV8TOu3DDM16S1B3Q1GDG-7sCafCTlI3njMA_VrOw/exec?action=list";
export const VMD_ROUNDING_NAME = "VMD 라운딩";

const NOT_ROUNDING = /(대휴|반차|반반차|연차|휴가|출장|경조|패밀리\s*데이|휴무|교육|이사)/;

let cache: { at: number; events: CalEvent[]; errors: string[] } | null = null;

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; }
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cur); cur = ""; }
    else if (c === "\n") { row.push(cur.replace(/\r$/, "")); rows.push(row); row = []; cur = ""; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur.replace(/\r$/, "")); rows.push(row); }
  return rows;
}

function ymdFrom(s: string): string {
  const m = String(s || "").match(/(\d{4})\D+(\d{1,2})\D+(\d{1,2})/);
  if (!m) return "";
  return `${m[1]}-${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}`;
}

function whoLabel(w: string) {
  const s = String(w || "").trim();
  return !s || s === "전체" || s === "공동" ? "" : s;
}

async function fetchText(url: string) {
  const r = await fetch(url, { cache: "no-store", redirect: "follow" });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.text();
}

export async function readVmdRounding({ fresh = false } = {}): Promise<{ events: CalEvent[]; errors: string[] }> {
  if (!fresh && cache && Date.now() - cache.at < 10 * 60 * 1000) return { events: cache.events, errors: cache.errors };
  const errors: string[] = [];
  const byKey = new Map<string, CalEvent>();
  const add = (date: string, store: string, who: string, done: boolean | null, src: string) => {
    store = String(store || "").trim();
    if (!date || !store || NOT_ROUNDING.test(store)) return;
    const key = `${date}|${store.replace(/\s+/g, "")}`;
    if (byKey.has(key)) return;
    const w = whoLabel(who);
    byKey.set(key, {
      id: `vmdr-${key}`,
      calendarId: "vmd-dashboard",
      calendarName: VMD_ROUNDING_NAME,
      title: `${store}${w ? ` (${w})` : ""}`, // 이름표가 이미 "VMD 라운딩"이라 제목엔 매장명만
      startDate: date,
      endDate: date,
      allDay: true,
      description: `VMD 대시보드 라운딩${w ? ` · 담당 ${w}` : " · 공동"}${done === true ? " · 완료" : ""} (${src})`,
    });
  };

  // ② 업무일지가 최신이라 먼저(같은 날·매장이면 이쪽 담당자 표기를 씀)
  try {
    const j = JSON.parse(await fetchText(WORKLOG_URL));
    for (const it of j?.items || []) {
      if (it?.kind !== "라운딩") continue;
      add(ymdFrom(it.date), it.text, it.who, !!it.done, "업무일지");
    }
  } catch (e: any) {
    errors.push(`업무일지: ${String(e?.message || e).slice(0, 120)}`);
  }
  try {
    const rows = parseCsv(await fetchText(SCHEDULE_CSV));
    for (const r of rows.slice(1)) {
      const [d, who, text] = r;
      if (String(who || "").trim() === "기타") continue;
      add(ymdFrom(d), text, who, null, "일정 시트");
    }
  } catch (e: any) {
    errors.push(`일정 시트: ${String(e?.message || e).slice(0, 120)}`);
  }
  const events = [...byKey.values()].sort((a, b) => a.startDate.localeCompare(b.startDate));
  if (events.length || !cache) cache = { at: Date.now(), events, errors };
  return { events: events.length ? events : cache?.events || [], errors };
}
