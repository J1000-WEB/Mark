"use client";
// MARK 2026-12-24 소천님: 팀장님 "전체판매상 보드"(muse.ai) 디자인 그대로 매출탭 맨 위 "보드" 탭으로.
// 데이터는 모두 MARK 것: 매출탭 점포별(/api/sales-summary, 부모가 넘겨줌) · 일별 매출달성(/api/sales-reports?type=daily) ·
// 오늘 실시간(/api/realtime) · 캘린더 일정(/api/schedule) · 업계(/api/industry-events).
// 전년 = 매출탭과 같은 실제 전년 동기간 매출(12/24 팀장님 보드와 매장별 숫자 일치 확인).
import { useEffect, useMemo, useState } from "react";

const C = {
  bg: "#FFF4F1", card: "#FFFFFF", line: "#F3E2DC", ink: "#1D1D1F", sub: "#6B6B70", mute: "#A1A1A6",
  orange: "#F26A21", orangeSoft: "#FDE4D6", mint: "#BFE6CF", green: "#1E7B55", teal: "#1F7A78",
  purple: "#7C4DDB", pink: "#D6336C", red: "#D92D50", lavender: "#EFEAFB", rose: "#FCE7EE",
};
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const dowOf = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();
const mil = (v: number | null | undefined, digits = 1) => (v == null || !Number.isFinite(v) ? "—" : (v / 1e6).toLocaleString("ko-KR", { minimumFractionDigits: digits, maximumFractionDigits: digits }));
const pct = (v: number | null | undefined, digits = 1, sign = false) => (v == null || !Number.isFinite(v) ? "—" : `${sign && v > 0 ? "+" : ""}${(v * 100).toFixed(digits)}%`);
const weekOfMonth = (d: string) => {
  // 그 주 목요일이 속한 달 기준 주차(회의 탭과 같은 규칙)
  const w = dowOf(d), thu = addDays(d, 4 - (w === 0 ? 7 : w));
  const m = +thu.slice(5, 7), first = `${thu.slice(0, 8)}01`, fw = dowOf(first);
  const firstThu = addDays(first, (4 - fw + 7) % 7);
  return { m, n: Math.floor((+thu.slice(8, 10) - +firstThu.slice(8, 10)) / 7) + 1 };
};

type Store = any;
type Day = { date: string; dow: string; holiday: boolean; target: number; actual: number | null; maxTemp: number | null; minTemp: number | null; specialOffers: any[]; prevYearSpecialOffers: any[]; prevYear: number };

function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
  return <div className={`rounded-[18px] border p-4 ${className}`} style={{ background: C.card, borderColor: C.line }}>{children}</div>;
}
function Icon({ ch }: { ch: string }) {
  return <span className="inline-flex h-7 w-7 items-center justify-center rounded-full text-sm" style={{ background: C.orangeSoft, color: C.orange }}>{ch}</span>;
}
function Pill({ children, tone = "orange" }: { children: React.ReactNode; tone?: "orange" | "green" }) {
  return <span className="rounded-full px-2 py-0.5 text-[11px] font-black" style={tone === "orange" ? { background: C.orangeSoft, color: C.orange } : { background: "#DDF1E6", color: C.green }}>{children}</span>;
}
function Bar({ v, color = C.orange }: { v: number; color?: string }) {
  return <div className="h-2 w-full overflow-hidden rounded-full" style={{ background: "#F6EAE5" }}><div className="h-full rounded-full" style={{ width: `${Math.max(0, Math.min(100, v * 100))}%`, background: color }} /></div>;
}

export default function SalesBoard({ stores, asOfDate }: { stores: Store[]; asOfDate: string }) {
  const today = kstToday();
  const asOf = asOfDate || addDays(today, -1);
  const month = today.slice(0, 7);
  const [days, setDays] = useState<Day[]>([]);
  const [rt, setRt] = useState<any>(null);
  const [events, setEvents] = useState<any[]>([]);
  const [industry, setIndustry] = useState<any[]>([]);
  const [hover, setHover] = useState<number | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    fetch(`/api/sales-reports?type=daily&month=${month}`, { cache: "no-store" }).then((r) => r.json()).then((j) => (j.ok ? setDays(j.days || []) : setErr(j.error || "일별 매출을 못 읽었어요"))).catch((e) => setErr(String(e)));
    fetch("/api/realtime", { cache: "no-store" }).then((r) => r.json()).then((j) => j.ok && setRt(j.data)).catch(() => null);
    fetch("/api/schedule", { cache: "no-store" }).then((r) => r.json()).then((j) => setEvents(j.events || [])).catch(() => null);
    fetch("/api/industry-events", { cache: "no-store" }).then((r) => r.json()).then((j) => setIndustry(j.events || [])).catch(() => null);
  }, [month]);

  // ── 이달 KPI (매출탭 점포별 합계와 같은 숫자)
  const k = useMemo(() => {
    const sum = (f: (s: Store) => number) => stores.reduce((a, s) => a + (Number(f(s)) || 0), 0);
    const actual = sum((s) => s.monthly?.actual);
    const ly = sum((s) => s.monthly?.prevYearAmount);
    const full = sum((s) => s.monthly?.fullMonthTarget) || days.reduce((a, d) => a + d.target, 0);
    const landing = sum((s) => s.monthly?.landingAmount ?? s.monthly?.actual);
    let lc = 0, lp = 0;
    for (const s of stores) { const a = Number(s.monthly?.actual) || 0, b = Number(s.monthly?.prevYearAmount) || 0; if (a > 0 && b > 0) { lc += a; lp += b; } }
    return { actual, ly, full, landing, yoy: ly ? actual / ly - 1 : null, like: lp ? lc / lp - 1 : null, rate: full ? actual / full : null };
  }, [stores, days]);

  // ── 남은 날(오늘 포함) 필요매출 = 잔여 × 그날 목표 비중
  const plan = useMemo(() => {
    const rest = days.filter((d) => d.date > asOf);
    const remain = Math.max(0, k.full - k.actual);
    const tsum = rest.reduce((a, d) => a + d.target, 0);
    const need = new Map<string, number>();
    for (const d of rest) need.set(d.date, tsum ? (remain * d.target) / tsum : remain / Math.max(1, rest.length));
    const isHol = (d: Day) => d.holiday || dowOf(d.date) === 0 || dowOf(d.date) === 6;
    const wk = rest.filter((d) => !isHol(d)), hd = rest.filter(isHol);
    const s = (xs: Day[]) => xs.reduce((a, d) => a + (need.get(d.date) || 0), 0);
    return { remain, need, days: rest.length, perDay: rest.length ? remain / rest.length : 0, wk: { sum: s(wk), n: wk.length }, hd: { sum: s(hd), n: hd.length }, isHol };
  }, [days, asOf, k]);

  const todayRow = days.find((d) => d.date === today);
  const todayActual = rt?.totalDailyAmount ?? null;
  const todayTemp = todayRow && todayRow.maxTemp != null && todayRow.minTemp != null ? (todayRow.maxTemp + todayRow.minTemp) / 2 : null;
  const wom = weekOfMonth(today);

  return (
    <div className="mt-4 rounded-[22px] p-4 md:p-5" style={{ background: C.bg, color: C.ink }}>
      {/* 머리 */}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
        <div>
          <div className="flex items-baseline gap-2">
            <h2 className="text-2xl font-black">{+today.slice(5, 7)}월 {+today.slice(8, 10)}일 ({DOW[dowOf(today)]})</h2>
            <span className="text-sm font-black" style={{ color: C.orange }}>{wom.m}월 {wom.n}주</span>
          </div>
          <p className="text-xs font-semibold" style={{ color: C.sub }}>{+month.slice(5)}월 전체판매상 · {+asOf.slice(5, 7)}/{+asOf.slice(8, 10)} 기준</p>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="rounded-full border px-3 py-1.5 text-xs font-bold" style={{ borderColor: C.line, background: "#fff" }}>{today}</span>
          <a href="/realtime" className="rounded-full border px-3 py-1.5 text-xs font-bold" style={{ borderColor: C.line, background: "#fff" }}>오늘 실시간</a>
          <a href={`/review?kind=daily&key=${asOf}`} className="rounded-full px-4 py-1.5 text-xs font-black text-white" style={{ background: C.orange }}>매출리뷰</a>
        </div>
      </div>
      {err && <p className="mb-2 text-xs font-bold" style={{ color: C.red }}>{err}</p>}

      {/* KPI 4장 */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
        <Card>
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2"><Icon ch="◎" /><b className="text-sm">{+month.slice(5)}월 달성률</b></div>
            <div className="flex h-7 items-end gap-[2px]">
              {days.filter((d) => d.actual != null).map((d) => { const mx = Math.max(1, ...days.map((x) => x.actual || 0)); return <i key={d.date} className="block w-[4px] rounded-sm" style={{ height: `${Math.max(2, ((d.actual || 0) / mx) * 26)}px`, background: "#F6B38F" }} />; })}
            </div>
          </div>
          <div className="mt-2 text-3xl font-black">{pct(k.rate)}</div>
          <div className="text-xs" style={{ color: C.sub }}>실적 {mil(k.actual)} / 목표 {mil(k.full)} 백만원</div>
          <div className="mt-2"><Bar v={k.rate || 0} /></div>
          <div className="mt-2 text-xs font-black">
            <span style={{ color: (k.yoy || 0) >= 0 ? C.green : C.red }}>전년 신장 {pct(k.yoy, 1, true)}</span>
            <span className="mx-1.5" style={{ color: C.mute }}>·</span>
            <span style={{ color: (k.like || 0) >= 0 ? C.green : C.red }}>동일매장 {pct(k.like, 1, true)}</span>
          </div>
        </Card>
        <Card>
          <div className="flex items-center justify-between"><div className="flex items-center gap-2"><Icon ch="⚑" /><b className="text-sm">잔여액</b></div><Pill>남은 {plan.days}일</Pill></div>
          <div className="mt-2 text-3xl font-black">{mil(plan.remain)} <span className="text-sm font-bold" style={{ color: C.sub }}>백만원</span></div>
          <div className="text-xs" style={{ color: C.sub }}>목표 {mil(k.full)} − 실적 {mil(k.actual)} 백만원</div>
          <div className="mt-3 text-sm font-black">하루 평균 {mil(plan.perDay)} 백만원 필요</div>
        </Card>
        <Card>
          <div className="flex items-center justify-between"><div className="flex items-center gap-2"><Icon ch="↗" /><b className="text-sm">착지예측</b></div><Pill>목표 대비 {pct(k.full ? k.landing / k.full : null)}</Pill></div>
          <div className="mt-2 text-3xl font-black">{mil(k.landing)} <span className="text-sm font-bold" style={{ color: C.sub }}>백만원</span></div>
          <div className="text-xs" style={{ color: C.sub }}>월 목표 {mil(k.full)} 백만원 · 매장별 최근 8주 같은 요일 평균</div>
          <div className="mt-2"><Bar v={k.full ? k.landing / k.full : 0} color={C.green} /></div>
          <div className="mt-2 text-xs font-black">{k.full && k.landing < k.full ? `목표까지 ${((1 - k.landing / k.full) * 100).toFixed(1)}%p 부족` : "목표 넘김 예상"}</div>
        </Card>
        <Card>
          <div className="flex items-center justify-between"><div className="flex items-center gap-2"><Icon ch="☼" /><b className="text-sm">오늘 달성률</b></div><Pill>{todayTemp != null ? `평균 ${todayTemp.toFixed(1)}°C · 예보` : "날씨 —"}</Pill></div>
          <div className="mt-2 text-3xl font-black">{todayRow?.target && todayActual != null ? pct(todayActual / todayRow.target) : "—"}</div>
          <div className="text-xs" style={{ color: C.sub }}>실시간 {mil(todayActual)} / 목표 {mil(todayRow?.target)} 백만원</div>
          <div className="mt-2"><Bar v={todayRow?.target && todayActual != null ? todayActual / todayRow.target : 0} /></div>
          <div className="mt-2 text-xs font-black" style={{ color: C.sub }}>{rt?.trend?.projectedTotalAmount ? `예상 마감 ${mil(rt.trend.projectedTotalAmount)} 백만원 (인샵 포함)` : "실시간 매장만 · 인샵은 내일 들어와요"}</div>
        </Card>
      </div>

      {/* 일별 그래프 + 오늘 진행 중 */}
      <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-[2fr_1fr]">
        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div><b className="text-sm">{+month.slice(5)}월 일별 매출</b> <span className="text-[11px]" style={{ color: C.sub }}>그래프에 커서를 대면 날짜별 수치가 보여요</span></div>
            <div className="flex flex-wrap gap-2.5 text-[11px] font-bold" style={{ color: C.sub }}>
              <span><i className="mr-1 inline-block h-2 w-2.5 rounded-sm" style={{ background: C.orange }} />실적</span>
              <span><i className="mr-1 inline-block h-2 w-2.5 rounded-sm" style={{ background: C.mint }} />목표</span>
              <span><i className="mr-1 inline-block h-0.5 w-3 align-middle" style={{ background: C.teal }} />평균기온 ℃</span>
              <span><i className="mr-1 inline-block h-0.5 w-3 align-middle" style={{ background: C.purple }} />잔여 필요·평일</span>
              <span><i className="mr-1 inline-block h-0.5 w-3 align-middle" style={{ background: C.pink }} />잔여 필요·휴일</span>
              <span>백만원</span>
            </div>
          </div>
          <p className="mt-1 text-[11px]" style={{ color: C.sub }}>잔여 필요매출은 월 목표까지 남은 <b style={{ color: C.ink }}>{mil(plan.remain)}백만원</b>을 남은 날의 일별 목표 비중에 맞춰 나눈 값이에요(목표 막대와 다른 개념).</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <div className="rounded-xl px-3 py-2" style={{ background: C.lavender }}><div className="text-xs font-black" style={{ color: C.purple }}>평일 잔여 필요매출</div><div className="text-lg font-black">합계 {mil(plan.wk.sum)} <span className="text-[11px] font-bold" style={{ color: C.sub }}>백만원</span></div><div className="text-[11px]" style={{ color: C.sub }}>남은 {plan.wk.n}일 · 하루 평균 {mil(plan.wk.n ? plan.wk.sum / plan.wk.n : 0)}백만원</div></div>
            <div className="rounded-xl px-3 py-2" style={{ background: C.rose }}><div className="text-xs font-black" style={{ color: C.pink }}>휴일 잔여 필요매출</div><div className="text-lg font-black">합계 {mil(plan.hd.sum)} <span className="text-[11px] font-bold" style={{ color: C.sub }}>백만원</span></div><div className="text-[11px]" style={{ color: C.sub }}>남은 {plan.hd.n}일 · 하루 평균 {mil(plan.hd.n ? plan.hd.sum / plan.hd.n : 0)}백만원</div></div>
          </div>
          <DailyChart days={days} today={today} need={plan.need} isHol={plan.isHol} hover={hover} setHover={setHover} />
          <div className="mt-2 grid grid-cols-2 gap-2 md:grid-cols-4">
            {([["오늘 목표", `${mil(todayRow?.target)}`, "백만원"], ["오늘 실적(실시간)", `${mil(todayActual)}`, "백만원"], ["오늘 달성", todayRow?.target && todayActual != null ? pct(todayActual / todayRow.target) : "—", ""], ["오늘 날씨", todayTemp != null ? `평균 ${todayTemp.toFixed(1)}℃` : "—", todayRow?.maxTemp != null ? `${todayRow.minTemp}~${todayRow.maxTemp}℃ 예보` : ""]] as const).map(([l, v, u]) => (
              <div key={l} className="rounded-xl px-3 py-2" style={{ background: "#FFF7F3" }}><div className="text-[11px] font-bold" style={{ color: C.sub }}>{l}</div><div className="text-base font-black">{v} <span className="text-[11px] font-bold" style={{ color: C.sub }}>{u}</span></div></div>
            ))}
          </div>
        </Card>
        <NowCard today={today} events={events} industry={industry} days={days} />
      </div>

      <StoreLists stores={stores} asOf={asOf} />
    </div>
  );
}

function DailyChart({ days, today, need, isHol, hover, setHover }: { days: Day[]; today: string; need: Map<string, number>; isHol: (d: Day) => boolean; hover: number | null; setHover: (i: number | null) => void }) {
  if (!days.length) return <div className="py-16 text-center text-xs" style={{ color: C.mute }}>일별 매출 불러오는 중…</div>;
  const W = 760, H = 230, L = 34, R = 40, T = 12, B = 22;
  const n = days.length, bw = (W - L - R) / n;
  const vals = days.flatMap((d) => [d.actual || 0, d.target, need.get(d.date) || 0]);
  const vmax = Math.max(1, ...vals) * 1.1;
  const temps = days.map((d) => (d.maxTemp != null && d.minTemp != null ? (d.maxTemp + d.minTemp) / 2 : null));
  const tv = temps.filter((x): x is number => x != null);
  const tmin = tv.length ? Math.min(...tv) - 2 : -10, tmax = tv.length ? Math.max(...tv) + 2 : 10;
  const y = (v: number) => T + (H - T - B) * (1 - v / vmax);
  const yt = (v: number) => T + (H - T - B) * (1 - (v - tmin) / (tmax - tmin || 1));
  const x = (i: number) => L + bw * i + bw / 2;
  const ti = days.findIndex((d) => d.date === today);
  const tempPath = temps.map((t, i) => (t == null ? null : `${x(i)},${yt(t)}`)).filter(Boolean).join(" ");
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => vmax * r);
  const hd = hover != null ? days[hover] : null;
  return (
    <div className="relative mt-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" onMouseLeave={() => setHover(null)}>
        {days.map((d, i) => (isHol(d) ? <rect key={`h${i}`} x={L + bw * i} y={T} width={bw} height={H - T - B} fill="#FFEDE4" opacity={0.6} /> : null))}
        {ticks.map((v, i) => <g key={i}><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke="#F1E4DF" /><text x={L - 4} y={y(v) + 3} fontSize="9" textAnchor="end" fill={C.mute}>{(v / 1e6).toFixed(1)}</text></g>)}
        <text x={W - R + 4} y={T + 6} fontSize="9" fill={C.teal}>{tmax.toFixed(1)}℃</text>
        <text x={W - R + 4} y={H - B} fontSize="9" fill={C.teal}>{tmin.toFixed(1)}℃</text>
        {days.map((d, i) => {
          const bwi = Math.max(3, bw * 0.38);
          const past = d.actual != null;
          return (
            <g key={d.date} onMouseEnter={() => setHover(i)}>
              <rect x={L + bw * i} y={T} width={bw} height={H - T - B} fill="transparent" />
              <rect x={x(i) - (past ? bwi : bwi / 2)} y={y(d.target)} width={bwi} height={H - B - y(d.target)} rx={2} fill={C.mint} />
              {past && <rect x={x(i)} y={y(d.actual || 0)} width={bwi} height={H - B - y(d.actual || 0)} rx={2} fill={C.orange} />}
              {(+d.date.slice(8) === 1 || +d.date.slice(8) % 5 === 0 || i === n - 1) && <text x={x(i)} y={H - 6} fontSize="9" textAnchor="middle" fill={C.mute}>{+d.date.slice(8)}일</text>}
            </g>
          );
        })}
        <polyline points={tempPath} fill="none" stroke={C.teal} strokeWidth={2} />
        {temps.map((t, i) => (t == null ? null : <circle key={`t${i}`} cx={x(i)} cy={yt(t)} r={2.2} fill={C.teal} />))}
        {days.map((d, i) => { const v = need.get(d.date); if (!v) return null; const c = isHol(d) ? C.pink : C.purple; return <g key={`n${i}`}><line x1={x(i) - bw * 0.42} x2={x(i) + bw * 0.42} y1={y(v)} y2={y(v)} stroke={c} strokeWidth={2} strokeDasharray="3 2" /><circle cx={x(i)} cy={y(v)} r={2.4} fill={c} /></g>; })}
        {ti >= 0 && <><line x1={x(ti)} x2={x(ti)} y1={T} y2={H - B} stroke={C.orange} strokeDasharray="3 3" /><text x={x(ti)} y={H - 6} fontSize="9" textAnchor="middle" fill={C.orange} fontWeight={700}>오늘</text></>}
        {hover != null && <rect x={L + bw * hover} y={T} width={bw} height={H - T - B} fill="#00000008" />}
      </svg>
      {hd && (
        <div className="pointer-events-none absolute top-2 rounded-xl border bg-white px-3 py-2 text-[11px] shadow-sm" style={{ borderColor: C.line, left: `${Math.min(70, ((hover! + 0.5) / n) * 100)}%` }}>
          <div className="font-black">{+hd.date.slice(5, 7)}/{+hd.date.slice(8)}({hd.dow}){hd.holiday ? " · 공휴일" : ""}</div>
          <div>목표 {mil(hd.target)}</div>
          {hd.actual != null ? <div style={{ color: C.orange }}>실적 {mil(hd.actual)} · 달성 {hd.target ? pct(hd.actual / hd.target, 0) : "—"}</div> : <div style={{ color: isHolStatic(hd) ? C.pink : C.purple }}>잔여 필요 {mil(need.get(hd.date))}</div>}
          <div style={{ color: C.sub }}>전년(같은 요일) {mil(hd.prevYear)}</div>
          {hd.maxTemp != null && <div style={{ color: C.teal }}>{hd.minTemp}~{hd.maxTemp}℃</div>}
        </div>
      )}
    </div>
  );
}
const isHolStatic = (d: Day) => d.holiday || dowOf(d.date) === 0 || dowOf(d.date) === 6;

// ── 오늘 진행 중: 금년(오늘) vs 전년 동요일(−364일)
function NowCard({ today, events, industry, days }: { today: string; events: any[]; industry: any[]; days: Day[] }) {
  const ly = addDays(today, -364);
  const span = (s: string, e: string, d: string) => { const tot = Math.round((Date.parse(e) - Date.parse(s)) / 864e5) + 1, cur = Math.round((Date.parse(d) - Date.parse(s)) / 864e5) + 1; return { tot, cur }; };
  const sokAmt = (store: string, s: string, e: string) => {
    // 이번 달 일별 데이터 안에서 그 점포 행사 기간 실적 합(어제까지)
    let a = 0; for (const d of days) if (d.date >= s && d.date <= e) for (const o of d.specialOffers || []) if (o.store === store || o.name === store) a += o.amount || 0;
    return a;
  };
  const cats: { key: string; label: string; pick: (e: any) => boolean }[] = [
    { key: "promo", label: "프로모션", pick: (e) => e.category === "promotion" && e.categoryLabel !== "이슈" },
    { key: "issue", label: "이슈", pick: (e) => (e.category === "general" || (e.category === "promotion" && e.categoryLabel === "이슈")) },
    { key: "sok", label: "스오크", pick: (e) => e.category === "special_offer_week" },
    { key: "vmd", label: "VMD", pick: (e) => e.category === "vmd" && e.categoryLabel === "VMD" },
  ];
  const on = (e: any, d: string) => e.startDate <= d && d <= e.endDate;
  const indOn = (d: string) => industry.filter((e) => e.status !== "숨김" && e.start <= d && d <= (e.end || e.start) && ["무신사", "29CM"].includes(e.target));
  const Ev = ({ e, d, past }: { e: any; d: string; past: boolean }) => {
    const s = e.startDate || e.start, en = e.endDate || e.end || s;
    const { tot, cur } = span(s, en, d);
    const sok = e.category === "special_offer_week";
    const act = sok && !past ? sokAmt(e.storeName, s, en) : null;
    const title = e.target ? `${e.target} · ${e.title}` : e.displayTitle || e.title;
    return (
      <div className="relative overflow-hidden rounded-lg border px-2 py-1.5" style={{ borderColor: past ? "#E5E5EA" : C.line, background: past ? "#F5F5F7" : "#FFF8F5" }}>
        <div className="absolute inset-y-0 left-0" style={{ width: `${(cur / tot) * 100}%`, background: past ? "#E9E9EE" : sok ? "#FCD9C5" : "#FBE3EA" }} />
        <div className="relative">
          <div className="truncate text-[11px] font-black">{title}{sok && e.targetAmount ? ` · 목표 ${mil(e.targetAmount)}백만${act ? ` · 실적 ${mil(act)} · ${pct(act / e.targetAmount, 1)}` : ""}` : ""}</div>
          <div className="text-[10px] font-bold" style={{ color: past ? C.sub : C.orange }}>{+s.slice(5, 7)}/{+s.slice(8)}~{+en.slice(5, 7)}/{+en.slice(8)} · {cur}/{tot}일</div>
        </div>
      </div>
    );
  };
  const rows = [...cats.map((c) => ({ label: c.label, now: events.filter((e) => c.pick(e) && on(e, today)), prev: events.filter((e) => c.pick(e) && on(e, ly)) })),
    { label: "업계", now: indOn(today), prev: indOn(ly) }].filter((r) => r.now.length || r.prev.length);
  return (
    <Card>
      <div className="flex items-center justify-between"><b className="text-sm">오늘 진행 중 <Pill>{rows.reduce((a, r) => a + r.now.length, 0)}건</Pill></b><a href="/schedule" className="text-[11px] font-black" style={{ color: C.green }}>전체 일정</a></div>
      <div className="mt-2 grid grid-cols-2 gap-2 text-[10px] font-black"><span className="rounded px-1.5 py-0.5 text-white" style={{ background: C.green, width: "fit-content" }}>금년</span><span className="rounded px-1.5 py-0.5 text-white" style={{ background: "#6B6B70", width: "fit-content" }}>전년 동요일 {+ly.slice(5, 7)}/{+ly.slice(8)}</span></div>
      <div className="mt-1 max-h-[520px] space-y-2 overflow-auto pr-1">
        {!rows.length && <p className="py-6 text-center text-xs" style={{ color: C.mute }}>오늘 진행 중인 일정이 없어요</p>}
        {rows.map((r) => (
          <div key={r.label}>
            <div className="mb-1 text-[11px] font-black" style={{ color: C.green }}>{r.label}</div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">{r.now.length ? r.now.map((e: any, i: number) => <Ev key={i} e={e} d={today} past={false} />) : <div className="rounded-lg border border-dashed px-2 py-1.5 text-[10px]" style={{ borderColor: C.line, color: C.mute }}>오늘 없음</div>}</div>
              <div className="space-y-1">{r.prev.length ? r.prev.map((e: any, i: number) => <Ev key={i} e={e} d={ly} past />) : <div className="rounded-lg border border-dashed px-2 py-1.5 text-[10px]" style={{ borderColor: "#E5E5EA", color: C.mute }}>—</div>}</div>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ── 매장별 월간 누계 · 전년 기준
function StoreLists({ stores, asOf }: { stores: Store[]; asOf: string }) {
  const isConsign = (s: Store) => String(s.channelGroup || "").includes("위탁") || String(s.storeName || "").startsWith("오프라인_");
  const rows = stores.map((s) => ({ name: String(s.storeName), group: String(s.channelGroup || ""), day: Number(s.daily?.actual) || 0, cum: Number(s.monthly?.actual) || 0, ly: Number(s.monthly?.prevYearAmount) || 0 }));
  const yoyList = rows.filter((r) => !isConsign(stores.find((s) => s.storeName === r.name)) && r.ly > 0).map((r) => ({ ...r, yoy: r.cum / r.ly - 1 })).sort((a, b) => b.yoy - a.yoy);
  const noLy = rows.filter((r) => !isConsign(stores.find((s) => s.storeName === r.name)) && r.ly <= 0 && r.cum > 0).sort((a, b) => b.cum - a.cum);
  const consign = rows.filter((r) => isConsign(stores.find((s) => s.storeName === r.name)) && (r.cum > 0 || r.ly > 0)).map((r) => ({ ...r, yoy: r.ly > 0 ? r.cum / r.ly - 1 : null as number | null })).sort((a, b) => (b.yoy ?? -9) - (a.yoy ?? -9));
  const mx = Math.max(1, ...rows.map((r) => Math.max(r.cum, r.ly)));
  const Row = ({ r }: { r: any }) => {
    const up = r.ly > 0 && r.cum >= r.ly;
    return (
      <div className="py-1">
        <div className="flex items-baseline gap-1.5 text-[11px]">
          <b className="min-w-0 max-w-[45%] truncate text-xs">{r.name.replace(/^오프라인_/, "")}</b>
          <span className="truncate" style={{ color: C.mute }}>{r.group}</span>
          <span className="ml-auto whitespace-nowrap" style={{ color: C.sub }}>전일 <b style={{ color: C.orange }}>{mil(r.day)}</b> 누계 {mil(r.cum)}{r.ly > 0 ? ` / 전년 ${mil(r.ly)}` : ""}</span>
          <b className="w-14 text-right" style={{ color: r.ly > 0 ? (up ? C.green : C.red) : C.mute }}>{r.ly > 0 ? pct(r.cum / r.ly - 1, 1, true) : "전년 없음"}</b>
        </div>
        <div className="relative mt-0.5 h-2 overflow-hidden rounded-full" style={{ background: "#FBEFEA" }}>
          {r.ly > 0 && <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(r.ly / mx) * 100}%`, background: "#F7DDD3" }} />}
          <div className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${(r.cum / mx) * 100}%`, background: r.ly > 0 ? (up ? C.green : C.orange) : "#6B6B70" }} />
        </div>
      </div>
    );
  };
  const Col = ({ title, sub, list }: { title: string; sub: string; list: any[] }) => (
    <div className="min-w-0 px-3 first:pl-0 last:pr-0 md:border-l md:first:border-l-0" style={{ borderColor: C.line }}>
      <div className="mb-1 text-xs font-black">{title} <span className="rounded-full px-1.5 text-[10px]" style={{ background: "#F2F2F5", color: C.sub }}>{list.length}개</span> <span className="text-[10px] font-bold" style={{ color: C.mute }}>{sub}</span></div>
      {list.map((r) => <Row key={r.name} r={r} />)}
    </div>
  );
  return (
    <Card className="mt-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-black">매장별 월간누계 · 전년 기준 <span className="text-[11px] font-bold" style={{ color: C.sub }}>{+asOf.slice(5, 7)}/{+asOf.slice(8)} 확정 · 백만원 · 왼쪽 전년대비 · 가운데 전년없음 · 오른쪽 위탁 · 신장 높은 순</span></div>
        <div className="flex items-center gap-3 text-[10px] font-bold" style={{ color: C.sub }}><span><i className="mr-1 inline-block h-2 w-4 rounded-full align-middle" style={{ background: `linear-gradient(90deg, ${C.green} 50%, ${C.orange} 50%)` }} />올해 누계(전년 이상 초록 · 미만 주황)</span><span><i className="mr-1 inline-block h-2 w-4 rounded-full align-middle" style={{ background: "#F7DDD3" }} />전년 동기간</span></div>
      </div>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3 md:gap-0">
        <Col title="전년 대비 매장" sub="신장 높은 순" list={yoyList} />
        <Col title="전년 없는 매장" sub="누계 큰 순" list={noLy} />
        <Col title="위탁 매장" sub="신장 높은 순" list={consign} />
      </div>
      <p className="mt-2 text-[10px]" style={{ color: C.mute }}>전일은 확정 일간 실적, 전년은 매출탭과 같은 실제 전년 동기간 매출이에요.</p>
    </Card>
  );
}
