"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import NavTabs from "@/components/NavTabs";
import { IntakeRow, IntakeDetail, CalendarSettings, type IntakeEvent } from "@/components/ScheduleExtras";

function text(v: any) {
  return String(v ?? "").trim();
}

function toDate(value: string) {
  if (!value) return null;
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

function ymd(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function displayDay(date: Date) {
  return `${date.getMonth() + 1}/${date.getDate()}`;
}

function dayName(date: Date) {
  return ["일", "월", "화", "수", "목", "금", "토"][date.getDay()];
}

function normalizeWeatherText(raw: any) {
  const value = text(raw).toLowerCase();
  if (!value || value === "-") return "-";

  const rules: Array<[RegExp, string]> = [
    [/thunder|천둥|뇌우/, "⛈️ 뇌우"],
    [/snow|sleet|눈|진눈깨비/, "❄️ 눈"],
    [/shower|소나기/, "⛈ 소나기"],
    [/rain|drizzle|비|실 비|가벼운 비|약한 비/, "🌧 비"],
    [/mist|fog|haze|박무|안개|연무/, "🌫 안개"],
    [/clear|맑음/, "☀️ 맑음"],
    [/few clouds|구름조금/, "🌤 구름조금"],
    [/scattered clouds|broken clouds|튼구름|구름 많/, "⛅ 구름많음"],
    [/overcast clouds|clouds|온흐림|흐림/, "☁️ 흐림"],
  ];

  for (const [pattern, label] of rules) {
    if (pattern.test(value)) return label;
  }

  return text(raw) || "-";
}

function monthTitle(date: Date) {
  return `${date.getFullYear()}년 ${date.getMonth() + 1}월`;
}

function monthStart(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

function monthEnd(date: Date) {
  return new Date(date.getFullYear(), date.getMonth() + 1, 0);
}

function dateRange(start: Date, end: Date) {
  const out: Date[] = [];
  const cur = new Date(start);
  while (cur <= end) {
    out.push(new Date(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

function diffDays(a: Date, b: Date) {
  const day = 24 * 60 * 60 * 1000;
  return Math.round((ymd(b as Date) as any, (b.getTime() - a.getTime()) / day));
}

function clampDate(date: Date, start: Date, end: Date) {
  if (date < start) return start;
  if (date > end) return end;
  return date;
}

function categoryClass(category: string) {
  if (category === "promotion") return "bg-rose-500 text-white";
  if (category === "special_offer_week") return "bg-orange-500 text-white";
  if (category === "vmd") return "bg-emerald-500 text-white";
  if (category === "meeting") return "bg-violet-500 text-white";
  if (category === "product") return "bg-cyan-500 text-white";
  if (category === "schedule") return "bg-blue-600 text-white";
  if (category === "performance") return "bg-amber-300 text-slate-900";
  if (category === "gcal") return "bg-indigo-500 text-white";
  return "bg-slate-300 text-slate-800";
}

// 구글캘린더 이름표별 색(세일즈·VMD·팀공통·전사, 그 밖은 차례로)
const GCAL_COLORS: Record<string, string> = { 세일즈: "bg-indigo-500 text-white", VMD: "bg-pink-500 text-white", 팀공통: "bg-amber-400 text-slate-900", 전사: "bg-rose-500 text-white" };
const GCAL_EXTRA = ["bg-sky-500 text-white", "bg-violet-500 text-white", "bg-teal-500 text-white", "bg-orange-500 text-white"];
function gcalClass(name: string) {
  const k = String(name || "").replace(/\s+/g, "");
  const hit = Object.keys(GCAL_COLORS).find((x) => k.toUpperCase().includes(x.toUpperCase()));
  if (hit) return GCAL_COLORS[hit];
  let h = 0; for (const c of k) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return GCAL_EXTRA[h % GCAL_EXTRA.length];
}

// 스페셜오퍼위크: 상태 = 세부일정 G열(준비·진행·완료), 비었으면 날짜로
function sowInfo(event: any) {
  const today = ymd(new Date());
  let status = String(event.status || event.group || "").trim();
  if (!/^(준비|진행|완료)$/.test(status)) status = today < event.startDate ? "준비" : today > (event.endDate || event.startDate) ? "완료" : "진행";
  const sales = Number(event.salesAmount || 0);
  const target = Number(event.targetAmount || 0);
  const rate = target > 0 ? (sales / target) * 100 : 0;
  return { status, sales, target, rate };
}
function sowClass(status: string) {
  if (status === "완료") return "bg-orange-200 text-orange-950";
  if (status === "진행") return "bg-orange-100 text-orange-950 ring-2 ring-inset ring-orange-600";
  return "bg-orange-50 text-orange-700 border border-dashed border-orange-300";
}
function manwon(v: number) {
  if (!v) return "0";
  if (Math.abs(v) >= 1e8) return `${(v / 1e8).toFixed(2).replace(/\.?0+$/, "")}억`;
  return `${Math.round(v / 1e4).toLocaleString("ko-KR")}만`;
}

function categorySoftClass(category: string) {
  if (category === "industry") return "border-teal-100 bg-teal-50 text-teal-800";
  if (category === "promotion")
    return "border-rose-100 bg-rose-50 text-rose-700";
  if (category === "special_offer_week")
    return "border-orange-100 bg-orange-50 text-orange-700";
  if (category === "vmd")
    return "border-emerald-100 bg-emerald-50 text-emerald-700";
  if (category === "meeting")
    return "border-violet-100 bg-violet-50 text-violet-700";
  if (category === "product") return "border-cyan-100 bg-cyan-50 text-cyan-700";
  if (category === "schedule")
    return "border-blue-100 bg-blue-50 text-blue-700";
  if (category === "performance")
    return "border-amber-100 bg-amber-50 text-amber-700";
  if (category === "gcal") return "border-indigo-100 bg-indigo-50 text-indigo-700";
  return "border-slate-100 bg-slate-50 text-slate-600";
}

const TEAM_MEMBERS = [
  "지승현",
  "최다은",
  "손민지",
  "한선아",
  "소재천",
  "이주은",
]; // 2026-12-17 소천님: 이용훈·조지현 빼고 이주은

const CATEGORY_ROWS_TOP = [
  { key: "industry", label: "업계", category: "industry" }, // 2026-12-23 소천님: 플랫폼 프로모션·비교 브랜드 오픈(매일 아침 자동 조사), 맨 위
  { key: "promotion", label: "프로모션" },
  { key: "vmd", label: "IMC" }, // 2026-12-17 소천님: VMD 칸 → IMC, 스페셜오퍼위크 위로
  { key: "special_offer_week", label: "스페셜오퍼위크" },
];

// 2026-12-23: 업계 줄 색 — 플랫폼별, 브랜드는 한 색
const INDUSTRY_COLOR: Record<string, string> = {
  무신사: "border-slate-800 bg-slate-900 text-white",
  "29CM": "border-zinc-400 bg-white text-zinc-900",
  지그재그: "border-pink-200 bg-pink-100 text-pink-800",
  에이블리: "border-rose-200 bg-rose-50 text-rose-700",
};
function industryClass(ev: any) {
  const base = ev.kind === "브랜드" ? "border-teal-200 bg-teal-50 text-teal-800" : INDUSTRY_COLOR[ev.target] || "border-slate-200 bg-slate-100 text-slate-700";
  return `${base} border ${ev.status === "확인필요" ? "border-dashed" : ""} cursor-pointer`;
}

// 2026-12-17 소천님: 팀원 일정·기타 일정 줄은 빼고, 그 자리에 구글캘린더 "일정" 한 줄(세일즈·VMD·팀공통·전사 캘린더를 이름표로 구분)
const CATEGORY_ROWS_BOTTOM = [
  { key: "meeting", label: "회의" },
  { key: "gcal", label: "일정", category: "gcal" },
  { key: "general", label: "기타" },
];

const CATEGORY_ROWS = [...CATEGORY_ROWS_TOP, ...CATEGORY_ROWS_BOTTOM];

function eventDurationDays(event: any) {
  const s = toDate(event.startDate);
  const e = toDate(event.endDate || event.startDate);
  if (!s || !e) return 1;
  return Math.max(1, diffDays(s, e) + 1);
}

function EventBar({
  event,
  monthStartDate,
  monthEndDate,
  dayWidth,
  compact = false,
  onHover,
}: {
  event: any;
  monthStartDate: Date;
  monthEndDate: Date;
  dayWidth: number;
  compact?: boolean;
  onHover?: (e: any, ev: React.MouseEvent | null) => void;
}) {
  const start = toDate(event.startDate) || monthStartDate;
  const end = toDate(event.endDate || event.startDate) || start;
  const visibleStart = clampDate(start, monthStartDate, monthEndDate);
  const visibleEnd = clampDate(
    end < start ? start : end,
    monthStartDate,
    monthEndDate,
  );
  const left = diffDays(monthStartDate, visibleStart) * dayWidth;
  const width = (diffDays(visibleStart, visibleEnd) + 1) * dayWidth - 8;
  const isLong = eventDurationDays(event) > 1;
  const isSow = event.category === "special_offer_week";
  const sow = isSow ? sowInfo(event) : null as any;

  return (
    <div
      className={`absolute overflow-hidden rounded-xl font-black shadow-sm ${isSow ? sowClass(sow.status) : event.category === "gcal" ? gcalClass(event.calendarName) : event.category === "industry" ? industryClass(event) : categoryClass(event.category)} ${isSow ? "top-0.5 h-[32px] px-2.5 py-0.5 text-xs" : event.category === "gcal" ? "top-0.5 h-[42px] px-2 py-0.5" : compact ? "top-0.5 h-6 px-2 py-1 text-[10px]" : `top-0.5 h-7 px-3 py-1.5 text-xs`}`}
      style={{
        left: `${left + 4}px`,
        width: `${Math.max(compact ? 76 : 90, width)}px`,
      }}
      onClick={event.category === "industry" && onHover ? (m) => onHover({ ...event, __click: true }, m) : undefined}
      onMouseEnter={event.imc && onHover ? (m) => onHover(event, m) : undefined}
      onMouseMove={event.imc && onHover ? (m) => onHover(event, m) : undefined}
      onMouseLeave={event.imc && onHover ? () => onHover(null, null) : undefined}
      title={event.imc ? undefined : event.category === "industry" ? `[${event.target}] ${event.title}\n${event.startDate}${event.endDate !== event.startDate ? ` ~ ${event.endDate}` : ""}${event.place ? `\n📍 ${event.place}` : ""}\n${event.status}${event.memo ? ` · ${event.memo}` : ""}\n(누르면 기사·확정)` : event.category === "gcal" ? `${event.calendarName}\n${event.startDate}${event.endDate !== event.startDate ? ` ~ ${event.endDate}` : ""}${event.time ? ` ${event.time}` : ""}\n${event.title}${event.location ? `\n📍 ${event.location}` : ""}${event.description ? `\n${event.description}` : ""}` : `${event.startDate}${event.endDate && event.endDate !== event.startDate ? ` ~ ${event.endDate}` : ""} / ${event.person || ""} / ${event.group || ""} / ${event.content || event.title}${isSow ? `\n상태: ${sow.status}\n실적: ${Math.round(sow.sales).toLocaleString("ko-KR")}원${sow.target ? `\n목표: ${Math.round(sow.target).toLocaleString("ko-KR")}원 (달성 ${sow.rate.toFixed(1)}%)` : ""}` : ""}`}
    >
      {isSow ? (
        // 2026-12-17 소천님: 스페셜오퍼위크 — 상태별 색(완료·진행·준비) + 실적/목표·달성률, 달성률만큼 막대를 칠함
        <>
          {sow.rate > 0 && (
            <div className={`absolute inset-y-0 left-0 ${sow.status === "완료" ? "bg-orange-500" : "bg-orange-400"}`} style={{ width: `${Math.min(100, sow.rate)}%` }} />
          )}
          <div className="relative flex h-full flex-col justify-center leading-[13px]">
            <div className="flex items-center gap-1 truncate">
              <span className={`shrink-0 rounded px-1 text-[9px] ${sow.status === "완료" ? "bg-orange-900 text-white" : sow.status === "진행" ? "bg-white text-orange-700" : "bg-orange-200 text-orange-800"}`}>{sow.status}</span>
              <span className="truncate">{event.displayTitle || event.title}</span>
            </div>
            <div className="truncate text-[10px] font-bold">
              {sow.status === "준비" && !sow.sales ? `목표 ${manwon(sow.target)}` : `${manwon(sow.sales)}${sow.target ? ` / ${manwon(sow.target)}` : ""}`}
              {sow.target ? <span className="ml-1 font-black">{sow.rate.toFixed(0)}%</span> : null}
            </div>
          </div>
        </>
      ) : event.category === "industry" ? (
        <div className="truncate leading-4">
          <span className="mr-1 rounded bg-black/10 px-1 text-[9px]">{event.target}</span>
          {event.kind === "브랜드" ? `${event.type} · ` : ""}
          {event.title}
        </div>
      ) : event.category === "gcal" ? (
        // 구글캘린더: 윗줄 작은 이름표(세일즈 등), 아랫줄 제목
        <div className="flex h-full flex-col justify-center leading-tight">
          <div className="truncate text-[10px] font-bold opacity-85">{event.calendarName}</div>
          <div className="line-clamp-2 whitespace-normal break-all text-[11px] leading-[13px]">{event.displayTitle || event.title}</div>
        </div>
      ) : (
        <div className="truncate leading-4">
          {isLong ? (compact ? "━ " : "━━ ") : "● "}{" "}
          {event.displayTitle || event.title}
        </div>
      )}
    </div>
  );
}

const GCAL_ORDER = ["팀공통", "전사", "세일즈", "VMD"];
function gcalRank(name: string) {
  const k = String(name || "").replace(/\s+/g, "").toUpperCase();
  const i = GCAL_ORDER.findIndex((x) => k.includes(x.toUpperCase()));
  return i < 0 ? GCAL_ORDER.length : i;
}
// 캘린더별로 따로 쌓아서 순서대로 이어 붙임(팀공통 줄이 항상 세일즈보다 위)
function stackByCalendar(events: any[]) {
  const groups = new Map<number, any[]>();
  for (const e of events) {
    const r = gcalRank(e.calendarName);
    (groups.get(r) || groups.set(r, []).get(r)!).push(e);
  }
  return Array.from(groups.keys()).sort((a, b) => a - b).flatMap((r) => stackEvents(groups.get(r)!));
}

function stackEvents(events: any[]) {
  const sorted = [...events].sort((a, b) => {
    const aStart = text(a.startDate);
    const bStart = text(b.startDate);
    if (aStart !== bStart) return aStart.localeCompare(bStart);
    return eventDurationDays(b) - eventDurationDays(a);
  });

  const lanes: any[][] = [];
  for (const event of sorted) {
    const s = toDate(event.startDate);
    const e = toDate(event.endDate || event.startDate);
    const startMs = s?.getTime() || 0;
    const endMs = e?.getTime() || startMs;

    let placed = false;
    for (const lane of lanes) {
      const last = lane[lane.length - 1];
      const lastEnd = toDate(last.endDate || last.startDate)?.getTime() || 0;
      if (startMs > lastEnd) {
        lane.push(event);
        placed = true;
        break;
      }
    }
    if (!placed) lanes.push([event]);
  }
  return lanes;
}

export default function ScheduleDashboard() {
  const [data, setData] = useState<any>(null);
  const [query, setQuery] = useState("");
  const [currentMonth, setCurrentMonth] = useState(new Date());
  // 2026-12-21 소천님: 들어오면·"오늘" 누르면 오늘 날짜가 가운데로
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [centerReq, setCenterReq] = useState(1);
  const hiddenSchedule = true; // 2026-12-17: 휴무 버튼 뺌(팀원 일정 줄이 없어져 의미 없음), 휴무는 계속 숨김
  const [weatherData, setWeatherData] = useState<any[]>([]);
  // 2026-12-17: 입고 스케줄 + 구글캘린더
  const [extra, setExtra] = useState<any>(null);
  const [intakeSel, setIntakeSel] = useState("");
  // 2026-12-17 소천님: IMC 줄 = 팀 IMC_OBT 시트, 커서 올리면 M열 그림
  const [imc, setImc] = useState<any>(null);
  const [imcTip, setImcTip] = useState<{ ev: any; x: number; y: number } | null>(null);
  async function loadImc(fresh = false) {
    const r = await fetch(`/api/imc-schedule${fresh ? "?fresh=1" : ""}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    setImc(r);
  }
  useEffect(() => {
    loadImc().catch(() => {});
  }, []);
  const [indSel, setIndSel] = useState<any>(null);
  const onImcHover = (ev: any, m: React.MouseEvent | null) => {
    if (ev?.__click) { setIndSel(ev); return; }
    setImcTip(ev && m ? { ev, x: m.clientX, y: m.clientY } : null);
  }; // 2026-12-17 소천님: 팀원 일정은 기본 접힘
  const [seasons, setSeasons] = useState<string[]>(["26FW", "27SS"]);
  async function loadExtra(fresh = false) {
    const s = ymd(monthStart(currentMonth));
    const e = ymd(monthEnd(currentMonth));
    const r = await fetch(`/api/schedule-extra?from=${s}&to=${e}${fresh ? "&fresh=1" : ""}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    setExtra(r);
  }
  useEffect(() => {
    loadExtra().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMonth]);

  function weatherApiUrl() {
    // 판매전체상 날씨는 브라우저 기준 하루 1회만 OpenWeather를 갱신합니다.
    // 같은 날 다시 열면 Weather_History만 읽어서 API 호출을 줄입니다.
    const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Seoul" });
    try {
      const key = "mark_weather_refresh_day";
      if (typeof window !== "undefined" && localStorage.getItem(key) !== today) {
        localStorage.setItem(key, today);
        return "/api/weather?refresh=1";
      }
    } catch {}
    return "/api/weather";
  }

  async function load() {
    const [scheduleRes, weatherRes] = await Promise.allSettled([
      fetch("/api/schedule", { cache: "no-store" }),
      fetch(weatherApiUrl(), { cache: "no-store" }),
    ]);

    if (scheduleRes.status === "fulfilled" && scheduleRes.value.ok) {
      const json = await scheduleRes.value
        .json()
        .catch(() => ({
          ok: false,
          error: "판매전체상 데이터를 불러오지 못했습니다.",
          events: [],
        }));
      setData(json);
    } else {
      setData({
        ok: false,
        error: "판매전체상 데이터를 불러오지 못했습니다.",
        events: [],
      });
    }

    if (weatherRes.status === "fulfilled" && weatherRes.value.ok) {
      const weatherJson = await weatherRes.value
        .json()
        .catch(() => ({ records: [] }));
      setWeatherData(
        Array.isArray(weatherJson.records) ? weatherJson.records : [],
      );
    } else {
      setWeatherData([]);
    }

    // MARK 4.91: 판매전체상 기준일은 항상 오늘 기준으로 시작합니다.
    // 과거/미래 첫 일정으로 자동 이동하지 않습니다.
  }

  useEffect(() => {
    load().catch(() =>
      setData({
        ok: false,
        error: "판매전체상 데이터를 불러오지 못했습니다.",
        events: [],
      }),
    );
  }, []);

  // 2026-12-17: 구글캘린더는 "일정" 한 줄 — 여러 캘린더에 같은 일정(같은 날·시간·제목)이 있으면 한 번만
  const gcalEvents = useMemo(() => {
    const seen = new Set<string>();
    const out: any[] = [];
    for (const e of extra?.gcal?.events || []) {
      const k = `${e.startDate}|${e.endDate}|${e.time || ""}|${String(e.title || "").trim()}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ ...e, category: "gcal", rowKey: "gcal", displayTitle: e.title, raw: { calendar: e.calendarName, location: e.location } });
    }
    return out;
  }, [extra]);
  const gcalRows: any[] = [];
  const intakeMaps = useMemo(() => {
    const main = new Map<string, IntakeEvent[]>();
    const re = new Map<string, IntakeEvent[]>();
    for (const e of (extra?.intake?.events || []) as IntakeEvent[]) {
      if (!seasons.includes(e.season)) continue;
      const q = query.trim().toLowerCase();
      if (q && !`${e.style} ${e.prod} ${e.vendor}`.toLowerCase().includes(q)) continue;
      const m = e.grp === "main" ? main : re;
      (m.get(e.date) || m.set(e.date, []).get(e.date)!).push(e);
    }
    return { main, re };
  }, [extra, seasons, query]);
  // 2026-12-23 소천님: 업계 줄(플랫폼 프로모션·브랜드 오픈) — MARK_DB 업계동향
  const [industry, setIndustry] = useState<any[]>([]);
  async function loadIndustry() {
    const s = ymd(monthStart(currentMonth));
    const e = ymd(monthEnd(currentMonth));
    const r = await fetch(`/api/industry-events?from=${s}&to=${e}`, { cache: "no-store" }).then((x) => x.json()).catch(() => null);
    setIndustry(r?.events || []);
  }
  useEffect(() => {
    loadIndustry().catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentMonth]);
  async function editIndustry(id: string, patch: any) {
    await fetch("/api/industry-events", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, ...patch }) }).catch(() => null);
    setIndSel(null);
    loadIndustry().catch(() => {});
  }
  // 2026-12-23 소천님: 업계는 기본 무신사·29CM만, 나머지(지그재그·에이블리·브랜드)는 펼쳐서
  const [indAll, setIndAll] = useState(false);
  useEffect(() => { try { setIndAll(localStorage.getItem("schedIndAll") === "1"); } catch {} }, []);
  const toggleIndAll = () => setIndAll((v) => { try { localStorage.setItem("schedIndAll", v ? "0" : "1"); } catch {} return !v; });
  const IND_MAIN = ["무신사", "29CM"];
  const indHidden = industry.filter((e: any) => !IND_MAIN.includes(e.target)).length;
  const industryEvents = useMemo(
    () => industry.filter((e: any) => indAll || IND_MAIN.includes(e.target)).map((e: any) => ({ ...e, id: `ind-${e.id}`, rawId: e.id, category: "industry", rowKey: "industry", startDate: e.start, endDate: e.end, displayTitle: e.title, raw: { target: e.target, place: e.place, memo: e.memo } })),
    [industry, indAll],
  );
  const imcEvents = useMemo(
    () => (imc?.events || []).map((e: any) => ({ ...e, imc: true, category: "vmd", rowKey: "vmd", displayTitle: e.title, raw: { desc: e.desc } })),
    [imc],
  );
  const events = [...(data?.events || []), ...gcalEvents, ...imcEvents, ...industryEvents];
  const dailyRevenue = data?.dailyRevenue || [];
  const monthStartDate = monthStart(currentMonth);
  const monthEndDate = monthEnd(currentMonth);
  const days = dateRange(monthStartDate, monthEndDate);
  const dayWidth = 96;
  const timelineWidth = days.length * dayWidth;
  const todayIdx = days.findIndex((d) => ymd(d) === ymd(new Date()));
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || todayIdx < 0) return;
    const go = () => {
      const label = 144; // 왼쪽 구분 칸(w-36)
      el.scrollLeft = Math.max(0, label + todayIdx * dayWidth + dayWidth / 2 - label - (el.clientWidth - label) / 2);
    };
    const id = requestAnimationFrame(() => requestAnimationFrame(go));
    return () => cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [centerReq, todayIdx, days.length, !!data]);

  const filteredEvents = useMemo(() => {
    const q = query.trim().toLowerCase();
    return events.filter((event: any) => {
      const s = toDate(event.startDate);
      const e = toDate(event.endDate || event.startDate);
      const overlaps = s && e && e >= monthStartDate && s <= monthEndDate;
      if (!overlaps) return false;
      if (
        hiddenSchedule &&
        event.category === "schedule" &&
        /휴무/.test(
          `${event.title} ${event.group} ${event.content} ${event.displayTitle}`,
        )
      )
        return false;
      if (!q) return true;
      const raw = Object.values(event.raw || {}).join(" ");
      return `${event.title} ${event.displayTitle || ""} ${event.person || ""} ${event.group} ${event.largeCategory} ${raw}`
        .toLowerCase()
        .includes(q);
    });
  }, [events, query, currentMonth, hiddenSchedule]);

  const eventsByCategory = useMemo(() => {
    const map = new Map<string, any[]>();
    for (const row of CATEGORY_ROWS) map.set(row.key, []);
    for (const row of gcalRows) map.set(row.key, []);
    for (const event of filteredEvents) {
      const key = event.rowKey || event.category || "general";
      if (!map.has(key)) {
        const fallbackKey = event.category || "general";
        if (!map.has(fallbackKey)) map.set(fallbackKey, []);
        map.get(fallbackKey)!.push(event);
      } else {
        map.get(key)!.push(event);
      }
    }
    return map;
  }, [filteredEvents, gcalRows]);

  const counts = useMemo(() => {
    const base: Record<string, number> = {};
    for (const row of CATEGORY_ROWS) base[row.key] = 0;
    for (const event of filteredEvents)
      base[event.category || "general"] =
        (base[event.category || "general"] || 0) + 1;
    return base;
  }, [filteredEvents]);

  const weatherByDate = useMemo(() => {
    const map = new Map<string, any>();
    for (const row of weatherData) {
      if (!row?.date) continue;
      const prev = map.get(row.date);
      if (
        !prev ||
        row.source === "actual" ||
        text(row.savedAt) > text(prev.savedAt)
      ) {
        map.set(row.date, row);
      }
    }
    return map;
  }, [weatherData]);

  const revenueByDate = useMemo(() => {
    const map = new Map<string, any>();
    for (const row of dailyRevenue) {
      if (row?.date) map.set(row.date, row);
    }
    return map;
  }, [dailyRevenue]);

  // 아래쪽 일정 줄 하나(IMC·회의·팀원·기타)
  const renderRow = (row: any) => {
                const categoryEvents = eventsByCategory.get(row.key) || [];
                // 2026-12-17 소천님: 일정 줄은 캘린더 순서(팀공통 → 전사 → 세일즈 → VMD → 그 밖)대로 위에서부터 쌓음
                const lanes = row.key === "gcal" ? stackByCalendar(categoryEvents) : stackEvents(categoryEvents);
                const isCompactRow =
                  row.key.startsWith("staff:") || row.key === "schedule";
                const isGcal = row.key === "gcal";
                const laneHeight = isCompactRow ? 28 : isGcal ? 46 : 36; // 2026-12-21 팀장님: 행 높이 줄임
                const rowHeight = Math.max(
                  isCompactRow ? 34 : 42,
                  lanes.length * laneHeight + 6,
                );

                return (
                  <div key={row.key} className="flex border-b border-slate-100">
                    <div
                      className={`sticky left-0 z-20 flex w-36 shrink-0 items-center justify-between border-r border-slate-200 bg-white ${isCompactRow ? "px-2 py-1" : "px-3 py-1.5"} ${categorySoftClass((row as any).category || row.key)}`}
                    >
                      <div>
                        <p
                          className={`${isCompactRow ? "text-xs" : "text-sm"} font-black`}
                        >
                          {row.label}
                        </p>
                        <p className="mt-0.5 text-[10px] font-bold opacity-70">
                          {categoryEvents.length}건
                        </p>
                        {row.key === "industry" && indHidden > 0 ? (
                          <button onClick={toggleIndAll} title="지그재그·에이블리·비교 브랜드" className="mt-0.5 rounded border border-teal-300 bg-white px-1.5 py-0.5 text-[10px] font-black text-teal-700">
                            {indAll ? "접기 ▲" : `+ 나머지 ${indHidden}건 ▼`}
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <div
                      className="relative"
                      style={{
                        width: `${timelineWidth}px`,
                        height: `${rowHeight}px`,
                      }}
                    >
                      <div
                        className="absolute inset-0 grid"
                        style={{
                          gridTemplateColumns: `repeat(${days.length}, ${dayWidth}px)`,
                        }}
                      >
                        {days.map((day) => (
                          <div
                            key={ymd(day)}
                            className={`border-r border-slate-100 ${day.getDay() === 0 || day.getDay() === 6 ? "bg-slate-50" : ""}`}
                          />
                        ))}
                      </div>

                      {lanes.map((lane, laneIndex) => (
                        <div
                          key={`${row.key}-lane-${laneIndex}`}
                          className="absolute left-0 right-0"
                          style={{
                            top: `${laneIndex * laneHeight + 3}px`,
                            height: `${isCompactRow ? 26 : isGcal ? 44 : 34}px`,
                          }}
                        >
                          {lane.map((event: any) => (
                            <EventBar
                              key={event.id}
                              event={event}
                              monthStartDate={monthStartDate}
                              monthEndDate={monthEndDate}
                              dayWidth={dayWidth}
                              compact={isCompactRow}
                              onHover={onImcHover}
                            />
                          ))}
                        </div>
                      ))}
                    </div>
                  </div>
                );
  };

  function moveMonth(delta: number) {
    setCurrentMonth(
      (prev) => new Date(prev.getFullYear(), prev.getMonth() + delta, 1),
    );
  }

  return (
    <main className="min-h-screen p-6">
      <div className="mx-auto max-w-[1800px] space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">판매전체상 · 캘린더</h1>
            <p className="mt-1 text-sm text-slate-500">
              Schedule_Simple 기준 전체 판매 운영 로드맵입니다.
            </p>
            <p className="mt-1 text-xs font-semibold text-blue-600">
              {data?.sheetName
                ? `${data.sheetName} · 메인 스프레드시트 실시간 데이터`
                : "Schedule_Simple"}
            </p>
          </div>
          <div className="flex flex-col items-start gap-2 sm:items-end">
            <NavTabs active="schedule" />
            {/* MARK 2026-09-25: 판매전체상이 독립 탭에서 빠지고 매출 탭 안으로 들어가서, 돌아가는 길을 남겨둡니다. */}
            <a href="/store-sales" className="text-xs font-black text-slate-400 hover:text-slate-600">
              ← 매출로 돌아가기
            </a>
          </div>
        </header>

        <section className="rounded-[2rem] bg-slate-950 p-6 text-white shadow-sm">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-xs font-black text-slate-400">
                MARK 4.80 SCHEDULE ROADMAP
              </p>
              <h2 className="mt-2 text-3xl font-black">
                {monthTitle(currentMonth)}
              </h2>
              <p className="mt-2 text-sm font-semibold text-slate-300">
                가로는 날짜, 세로는 운영 구분입니다. 기간 일정은 막대로
                연결됩니다.
              </p>
            </div>

            <div className="grid grid-cols-6 gap-2 text-center">
              <div className="rounded-2xl bg-white/10 px-4 py-3">
                <p className="text-2xl font-black">{filteredEvents.length}</p>
                <p className="text-[11px] font-bold text-slate-400">전체</p>
              </div>
              <div className="rounded-2xl bg-rose-500/20 px-4 py-3">
                <p className="text-2xl font-black">{counts.promotion || 0}</p>
                <p className="text-[11px] font-bold text-rose-200">프로모션</p>
              </div>
              <div className="rounded-2xl bg-emerald-500/20 px-4 py-3">
                <p className="text-2xl font-black">{counts.vmd || 0}</p>
                <p className="text-[11px] font-bold text-emerald-200">IMC</p>
              </div>
              <div className="rounded-2xl bg-violet-500/20 px-4 py-3">
                <p className="text-2xl font-black">{counts.marketing || 0}</p>
                <p className="text-[11px] font-bold text-violet-200">마케팅</p>
              </div>
              <div className="rounded-2xl bg-cyan-500/20 px-4 py-3">
                <p className="text-2xl font-black">{counts.product || 0}</p>
                <p className="text-[11px] font-bold text-cyan-200">상품</p>
              </div>
              <div className="rounded-2xl bg-blue-500/20 px-4 py-3">
                <p className="text-2xl font-black">{counts.schedule || 0}</p>
                <p className="text-[11px] font-bold text-blue-200">스케줄</p>
              </div>
            </div>
          </div>
        </section>

        {data && !data.ok ? (
          <section className="rounded-3xl border border-rose-200 bg-rose-50 p-5 text-sm font-black text-rose-700">
            {data.error}
          </section>
        ) : null}

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => moveMonth(-1)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-black text-slate-700 hover:bg-slate-50"
              >
                이전달
              </button>
              <button
                type="button"
                onClick={() => { setCurrentMonth(new Date()); setCenterReq((n) => n + 1); }}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-black text-slate-700 hover:bg-slate-50"
              >
                오늘
              </button>
              <button
                type="button"
                onClick={() => moveMonth(1)}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm font-black text-slate-700 hover:bg-slate-50"
              >
                다음달
              </button>
              <button
                type="button"
                onClick={() => { load(); loadExtra(true); loadImc(true); }}
                className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-black text-white"
              >
                새로고침
              </button>
              <span className="ml-1 text-xs font-black text-slate-400">입고</span>
              {["26FW", "27SS"].map((ss) => (
                <button
                  key={ss}
                  type="button"
                  onClick={() => setSeasons((v) => (v.includes(ss) ? v.filter((x) => x !== ss) : [...v, ss]))}
                  className={`rounded-xl px-3 py-2 text-xs font-black ${seasons.includes(ss) ? "bg-teal-600 text-white" : "bg-slate-100 text-slate-400"}`}
                >
                  {ss}
                </button>
              ))}
            </div>

            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="행사/구분/내용 검색"
              className="w-full rounded-2xl border border-slate-200 px-4 py-3 text-sm font-bold outline-none focus:border-slate-400 lg:w-[360px]"
            />
          </div>
        </section>

        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
          {/* 2026-12-17: 날짜 머리 고정 — 표 영역 안에서 세로로도 스크롤(창 높이에 맞춤) */}
          <div ref={scrollRef} className="overflow-auto" style={{ maxHeight: "calc(100vh - 96px)" }}>
            {/* 2026-12-17: 옆으로 넘길 때 왼쪽 구분 칸이 같이 사라지던 것 — 안쪽 폭을 타임라인 전체로(sticky가 붙어 있게) */}
            <div className="w-max min-w-full">
            <div className="sticky top-0 z-40 flex border-b border-slate-200 bg-slate-50 shadow-sm">
              <div className="sticky left-0 z-30 flex w-36 shrink-0 items-center border-r border-slate-200 bg-slate-50 px-3 py-1 text-xs font-black text-slate-500">
                구분
              </div>
              <div
                className="grid"
                style={{
                  gridTemplateColumns: `repeat(${days.length}, ${dayWidth}px)`,
                  width: `${timelineWidth}px`,
                }}
              >
                {days.map((day) => {
                  const isToday = ymd(day) === ymd(new Date());
                  const isWeekend = day.getDay() === 0 || day.getDay() === 6;
                  return (
                    <div
                      key={ymd(day)}
                      className={`border-r border-slate-200 px-2 py-1 text-center ${isToday ? "bg-slate-900 text-white" : isWeekend ? "bg-slate-100" : "bg-white"}`}
                    >
                      <p className="text-xs font-black">{displayDay(day)}</p>
                      <p className="text-[11px] font-bold opacity-70">
                        {dayName(day)}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            <div>
              {CATEGORY_ROWS_TOP.map((row: any) => renderRow(row))}

              <div className="flex border-b border-slate-100 bg-emerald-50/60">
                <div className="sticky left-0 z-20 flex w-36 shrink-0 items-center border-r border-slate-200 bg-emerald-50 px-3 py-1.5">
                  <div>
                    <p className="text-sm font-black text-emerald-800">매출</p>
                    <p className="mt-1 text-[11px] font-bold text-emerald-600">핵심 오프라인</p>
                  </div>
                </div>
                <div
                  className="grid"
                  style={{
                    gridTemplateColumns: `repeat(${days.length}, ${dayWidth}px)`,
                    width: `${timelineWidth}px`,
                  }}
                >
                  {days.map((day) => {
                    const key = ymd(day);
                    // 2026-12-17: 오늘(집계 중)·미래 날짜는 숫자를 안 보여줌(오늘 3만 −100%처럼 깨져 보였음)
                    const revenue = key < ymd(new Date()) ? revenueByDate.get(key) : undefined;
                    const amount = Number(revenue?.amount || 0);
                    const growthRate = revenue ? Number(revenue.growthRate || 0) : null;
                    const lyRate = revenue && Number(revenue.lyAmount) > 0 ? Number(revenue.lyGrowthRate || 0) : null;
                    const won = (v: any) => `${Math.round(Number(v || 0)).toLocaleString("ko-KR")}원`;
                    const tooltip = revenue
                      ? `일자: ${key}\n매출: ${won(amount)}\n전주 동요일(${revenue.prevDate}) ${won(revenue.prevAmount)} 대비: ${growthRate! >= 0 ? "+" : ""}${growthRate!.toFixed(1)}%` +
                        (lyRate != null ? `\n전년 동요일(${revenue.lyDate}) ${won(revenue.lyAmount)} 대비: ${lyRate >= 0 ? "+" : ""}${lyRate.toFixed(1)}%` : "\n전년 동요일: 매출 없음")
                      : "매출 데이터 없음";

                    return (
                      <div
                        key={`revenue-${key}`}
                        title={tooltip}
                        className={`min-h-[46px] border-r border-emerald-100 px-1.5 py-1 text-center ${day.getDay() === 0 || day.getDay() === 6 ? "bg-emerald-100/40" : ""}`}
                      >
                        {revenue ? (
                          <>
                            <p className="truncate text-[11px] font-black text-emerald-900">
                              {amount >= 10000 ? `${Math.round(amount / 10000).toLocaleString("ko-KR")}만` : Math.round(amount).toLocaleString("ko-KR")}
                            </p>
                            <p className={`mt-0.5 truncate text-[10px] font-bold ${growthRate! >= 0 ? "text-blue-600" : "text-rose-600"}`}>
                              <span className="font-semibold text-slate-400">주 </span>{growthRate! >= 0 ? "+" : ""}{growthRate!.toFixed(0)}%
                            </p>
                            <p className={`truncate text-[10px] font-bold ${lyRate == null ? "text-slate-300" : lyRate >= 0 ? "text-blue-600" : "text-rose-600"}`}>
                              <span className="font-semibold text-slate-400">년 </span>{lyRate == null ? "-" : `${lyRate >= 0 ? "+" : ""}${lyRate.toFixed(0)}%`}
                            </p>
                          </>
                        ) : (
                          <p className="text-[11px] font-bold text-emerald-300">-</p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* 2026-12-17: 기획생산팀 입고 스케줄 */}
              <IntakeRow label="입고 · 메인" sub={extra?.intake ? `기획생산팀` : "불러오는 중"} tone="main" days={days} dayWidth={dayWidth} timelineWidth={timelineWidth} byDate={intakeMaps.main} selected={intakeSel} onSelect={setIntakeSel} />
              <IntakeRow label="입고 · 리오더" sub="기획생산팀" tone="re" days={days} dayWidth={dayWidth} timelineWidth={timelineWidth} byDate={intakeMaps.re} selected={intakeSel} onSelect={setIntakeSel} />

              {CATEGORY_ROWS_BOTTOM.flatMap((row: any) => {
                return [renderRow(row)];
              })}

              <div className="flex border-b border-slate-100 bg-sky-50/60">
                <div className="sticky left-0 z-20 flex w-36 shrink-0 items-center border-r border-slate-200 bg-sky-50 px-3 py-1.5">
                  <div>
                    <p className="text-sm font-black text-sky-800">서울 날씨</p>
                    <p className="mt-1 text-[11px] font-bold text-sky-600">
                      OpenWeather
                    </p>
                  </div>
                </div>
                <div
                  className="grid"
                  style={{
                    gridTemplateColumns: `repeat(${days.length}, ${dayWidth}px)`,
                    width: `${timelineWidth}px`,
                  }}
                >
                  {days.map((day) => {
                    const key = ymd(day);
                    const weather = weatherByDate.get(key);
                    const displayWeather = weather
                      ? normalizeWeatherText(weather.weather)
                      : "-";
                    const tooltip = weather
                      ? `구분: ${weather.source === "actual" ? "전일 확정" : "예보"}\n날씨: ${displayWeather}\n최고기온: ${weather.maxTemp ?? "-"}℃\n최저기온: ${weather.minTemp ?? "-"}℃\n강수확률: ${weather.rainChance ?? "-"}%\n강수량: ${weather.rainMm ?? "-"}mm\n습도: ${weather.humidity ?? "-"}%\n풍속: ${weather.windSpeed ?? "-"}m/s\n저장시간: ${weather.savedAt || "-"}`
                      : "날씨 데이터 없음";

                    return (
                      <div
                        key={`weather-${key}`}
                        title={tooltip}
                        className={`min-h-[48px] border-r border-sky-100 px-1.5 py-1 text-center ${day.getDay() === 0 || day.getDay() === 6 ? "bg-sky-100/50" : ""}`}
                      >
                        {weather ? (
                          <>
                            <p className="truncate text-[11px] font-black text-sky-900">
                              {displayWeather}
                            </p>
                            <p className="mt-1 text-[11px] font-bold text-sky-700">
                              {Math.round(Number(weather.maxTemp || 0))}° /{" "}
                              {Math.round(Number(weather.minTemp || 0))}°
                            </p>
                          </>
                        ) : (
                          <p className="pt-3 text-[11px] font-bold text-slate-300">
                            -
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
            </div>
          </div>
        </section>

        <IntakeDetail selKey={intakeSel} byDateMain={intakeMaps.main} byDateRe={intakeMaps.re} onClose={() => setIntakeSel("")} />

        {extra?.intake?.errors?.length ? (
          <section className="rounded-3xl border border-amber-200 bg-amber-50 p-4 text-xs font-bold text-amber-800">
            입고 스케줄 일부를 못 읽었어요: {extra.intake.errors.join(" / ")}
          </section>
        ) : null}

        <CalendarSettings serviceEmail={extra?.serviceEmail || ""} calendars={extra?.gcal?.calendars || []} onSaved={() => loadExtra()} />

        <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-xl font-black">4.80 운영 메모</h2>
          <div className="mt-3 grid gap-3 text-sm font-semibold leading-6 text-slate-600 md:grid-cols-3">
            <div className="rounded-2xl bg-slate-50 p-4">
              자동 Snapshot: 매일 12:00 Daily_Sales_History 저장
            </div>
            <div className="rounded-2xl bg-slate-50 p-4">
              주간 Snapshot: 매주 월요일 12:10 Product/Store/RT Performance 저장
              예정
            </div>
            <div className="rounded-2xl bg-slate-50 p-4">
              Agent Growth Loop: Logic_Master → 성과검산 → 개선제안 로드맵 반영
            </div>
          </div>
        </section>
      </div>
      {indSel ? (
        <div className="fixed bottom-6 right-6 z-[60] w-[340px] rounded-xl border border-slate-200 bg-white p-4 shadow-xl">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-[11px] font-black text-slate-500">{indSel.kind} · {indSel.target} · {indSel.type}</p>
              <p className="mt-0.5 text-sm font-black text-slate-900">{indSel.title}</p>
            </div>
            <button onClick={() => setIndSel(null)} className="text-slate-400 hover:text-slate-700">✕</button>
          </div>
          <p className="mt-1 text-xs font-bold text-slate-600">{indSel.startDate}{indSel.endDate !== indSel.startDate ? ` ~ ${indSel.endDate}` : ""}{indSel.place ? ` · ${indSel.place}` : ""}</p>
          <p className={`mt-1 text-[11px] font-black ${indSel.status === "확정" ? "text-emerald-600" : "text-amber-600"}`}>{indSel.status}{indSel.memo ? <span className="ml-1 font-semibold text-slate-500">{indSel.memo}</span> : null}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-xs font-black">
            {indSel.url ? <a href={indSel.url} target="_blank" rel="noreferrer" className="rounded-lg bg-slate-900 px-3 py-1.5 text-white">기사·공지 열기</a> : null}
            {indSel.status !== "확정" ? <button onClick={() => editIndustry(indSel.rawId, { status: "확정" })} className="rounded-lg border border-emerald-300 px-3 py-1.5 text-emerald-700">확정</button> : <button onClick={() => editIndustry(indSel.rawId, { status: "확인필요" })} className="rounded-lg border border-slate-300 px-3 py-1.5 text-slate-600">확인필요로</button>}
            <button onClick={() => editIndustry(indSel.rawId, { status: "숨김" })} className="rounded-lg border border-rose-200 px-3 py-1.5 text-rose-600">숨김</button>
          </div>
        </div>
      ) : null}
      {imcTip ? (
        <div
          className="pointer-events-none fixed z-[100] w-[300px] rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl"
          style={{
            left: Math.min(imcTip.x + 16, (typeof window !== "undefined" ? window.innerWidth : 1600) - 316),
            top: Math.max(8, Math.min(imcTip.y + 16, (typeof window !== "undefined" ? window.innerHeight : 900) - (imcTip.ev.image ? 470 : 180))),
          }}
        >
          <p className="text-sm font-black text-emerald-800">{imcTip.ev.title}</p>
          <p className="mt-0.5 text-[11px] font-bold text-slate-500">
            {imcTip.ev.startDate} ~ {imcTip.ev.endDate}
          </p>
          {imcTip.ev.image ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imcTip.ev.image} alt="" className="mt-2 max-h-[300px] w-full rounded-lg bg-slate-50 object-contain" />
          ) : (
            <p className="mt-2 rounded-lg bg-slate-50 p-2 text-[11px] font-bold text-slate-400">M열(POP) 그림 없음</p>
          )}
          {imcTip.ev.desc ? <p className="mt-2 line-clamp-6 whitespace-pre-line text-[11px] leading-4 text-slate-600">{imcTip.ev.desc}</p> : null}
        </div>
      ) : null}
    </main>
  );
}
