"use client";

import { useEffect, useRef, useState } from "react";
import NavTabs from "@/components/NavTabs";
import RealtimeBaeminCard from "@/components/RealtimeBaeminCard";
import { Card, Empty, Kpi } from "@/components/Shared";
import { fmtNum, won } from "@/lib/mark";

// MARK: "재고컨트롤 실시간 재고조회랑 매출조회도 ERP에이전트에서 하고있잖아 그걸기반으로
// 실시간 탭을 하나 만들고싶거든?" 요청으로 만든 탭입니다.
// - 매출: run-loop.js(scrape.js+parse-and-upload.js)가 10분마다 Daily_Sales_History의
//   "오늘" 행을 갱신하므로, 그걸 그대로 읽어서 보여줍니다.
// - 재고: daily-snapshot.js가 새벽에 1회(보통 "어제" 날짜로) 실재고를 씁니다. 낮 동안은
//   재고 조회 자체가 갱신되지 않으므로, "새벽 재고 - 오늘 누적판매"로 추정치를 계산해서
//   보여줍니다(정확한 실시간 재고가 아니라 추정치임을 화면에 명시합니다).

const AUTO_REFRESH_MS = 3 * 60 * 1000; // 3분마다 자동 새로고침

function fmtTime(d: Date | null) {
  if (!d) return "";
  return d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

// MARK: "맨상단에 전주 시간대별 매출추이 그래프를 만들어서 보이게하자" + "매출예측도 계산할수
// 있는 것도 미리 한번 준비해놓자" 요청. Realtime_Hourly_Snapshot에 정시마다 쌓이는 기록을
// 오늘/지난주 같은 요일로 나란히 그립니다. 두 선을 같은 금액 스케일로 그려서 페이스를 바로
// 비교할 수 있게 했고(StoreDashboard.tsx의 인라인 SVG 라인차트 패턴을 그대로 따름), 예상
// 마감 매출(run-rate 추정치)은 카드 우측에 뱃지로 보여줍니다.
function HourlyTrendChart({ trend }: { trend: any }) {
  const hours: { hour: string; todayAmount: number | null; lastWeekAmount: number | null }[] = trend?.hours || [];
  const w = 760;
  const h = 220;
  const padL = 12;
  const padR = 12;
  const padT = 16;
  const padB = 28;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;
  const step = innerW / Math.max(1, hours.length - 1);

  const allValues = hours
    .flatMap((pt) => [pt.todayAmount, pt.lastWeekAmount])
    .filter((v): v is number => v !== null && v !== undefined);
  const maxVal = Math.max(...allValues, 1);

  function buildPoints(key: "todayAmount" | "lastWeekAmount") {
    return hours
      .map((pt, i) => ({ x: padL + i * step, y: padT + innerH - ((pt[key] || 0) / maxVal) * innerH, v: pt[key], i }))
      .filter((p) => p.v !== null && p.v !== undefined);
  }
  const todayPoints = buildPoints("todayAmount");
  const lastWeekPoints = buildPoints("lastWeekAmount");
  const todayLine = todayPoints.map((p) => `${p.x},${p.y}`).join(" ");
  const lastWeekLine = lastWeekPoints.map((p) => `${p.x},${p.y}`).join(" ");
  const labelIdx = [0, Math.floor((hours.length - 1) / 2), hours.length - 1];

  // 2026-12-08: 예상 마감은 인샵(위탁·용인) 기대치까지 더한 합계
  const projected = trend?.projectedTotalAmount ?? trend?.projectedEndOfDayAmount;

  return (
    <Card
      title="시간대별 매출추이 (오늘 vs 지난주)"
      right={
        projected ? (
          <span className="rounded-full bg-emerald-100 px-3 py-1 text-xs font-black text-emerald-700">
            오늘 예상 마감 매출 {won(projected)}{trend?.inshopExpected ? " (인샵 포함)" : ""}
          </span>
        ) : (
          // MARK 2026-09-14: 예상 마감 매출이 이제 과거 6주 평일/주말 실측 배율(hourlyPaceProfile.ts)로
          // 계산돼서 "지난주 데이터가 쌓이면" 문구가 더 이상 정확하지 않습니다 — 지금 못 뜨는 이유는
          // 대부분 "아직 이른 시간대라 배율이 불안정해서"라, 정확히 몇 시부터 뜨는지 알려줍니다.
          <span className="text-xs font-semibold text-slate-400">
            {trend?.projectionAvailableFromHour
              ? `${trend.projectionAvailableFromHour}부터 예상 마감 매출이 표시돼요`
              : "이른 시간대라 아직 예측이 안정적이지 않아요"}
          </span>
        )
      }
    >
      <div className="mb-2 flex items-center gap-4 text-xs font-bold text-slate-500">
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-4 rounded bg-blue-600" /> 오늘
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block h-2 w-4 rounded bg-slate-300" /> 지난주{trend?.lastWeekDate ? ` (${trend.lastWeekDate})` : ""}
        </span>
      </div>
      {!todayPoints.length && !lastWeekPoints.length ? (
        <Empty />
      ) : (
        <svg viewBox={`0 0 ${w} ${h}`} className="w-full" style={{ height: 220 }}>
          {lastWeekLine && <polyline points={lastWeekLine} fill="none" stroke="#cbd5e1" strokeWidth="2.5" />}
          {todayLine && <polyline points={todayLine} fill="none" stroke="#4a6ebc" strokeWidth="3" />}
          {todayPoints.map((p) => (
            <g key={`today-${p.i}`}>
              <circle cx={p.x} cy={p.y} r="3.5" fill="#4a6ebc" />
              <title>{`${hours[p.i].hour} 오늘 누적: ${won(p.v || 0)}`}</title>
            </g>
          ))}
          {lastWeekPoints.map((p) => (
            <g key={`lastweek-${p.i}`}>
              <circle cx={p.x} cy={p.y} r="3" fill="#94a3b8" />
              <title>{`${hours[p.i].hour} 지난주 누적: ${won(p.v || 0)}`}</title>
            </g>
          ))}
          {hours.map(
            (pt, i) =>
              labelIdx.includes(i) && (
                <text
                  key={pt.hour}
                  x={padL + i * step}
                  y={h - 6}
                  fontSize="11"
                  fill="#64748b"
                  textAnchor={i === 0 ? "start" : i === hours.length - 1 ? "end" : "middle"}
                >
                  {pt.hour}
                </text>
              )
          )}
        </svg>
      )}
    </Card>
  );
}

function ChannelRankList({ rows }: { rows: any[] }) {
  if (!rows?.length) return <Empty />;
  return (
    <div className="max-h-[440px] space-y-2 overflow-y-auto pr-2">
      {rows.slice(0, 20).map((row, idx) => (
        <div key={`${row.channelName}-${idx}`} className="rounded-2xl border border-slate-100 bg-white p-3">
          <div className="flex items-start justify-between gap-3">
            <p className="truncate text-sm font-black text-slate-900">{row.channelName}</p>
            <span className="rounded-full bg-slate-900 px-2.5 py-1 text-xs font-black text-white">#{idx + 1}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs font-bold text-slate-500">
            <div className="rounded-xl bg-slate-50 p-2">
              <p>판매수량</p>
              <p className="mt-1 text-sm font-black text-slate-900">{fmtNum(row.dailySales || 0)}개</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-2">
              <p>매출금액</p>
              <p className="mt-1 text-sm font-black text-slate-900">{won(row.dailyAmount || 0)}</p>
            </div>
          </div>
          {row.receipts ? (
            <p className="mt-2 text-[11px] font-bold text-slate-500">
              영수 {fmtNum(row.receipts)}건 · 객단가 {won(Math.round((row.dailyAmount || 0) / row.receipts))}
            </p>
          ) : null}
          {row.baeminAmount || row.baeminSales ? (
            <p className="mt-1 text-[11px] font-bold text-teal-700">
              🛵 배민 포함 {won(row.baeminAmount || 0)}{row.baeminReceipts ? ` · ${fmtNum(row.baeminReceipts)}건` : ""} · {fmtNum(row.baeminSales || 0)}개
            </p>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function ProductRankList({ rows }: { rows: any[] }) {
  if (!rows?.length) return <Empty />;
  return (
    <div className="max-h-[440px] space-y-2 overflow-y-auto pr-2">
      {rows.map((row, idx) => (
        <div key={`${row.styleCode}-${idx}`} className="rounded-2xl border border-slate-100 bg-white p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-black text-slate-900">{row.productName}</p>
              <p className="mt-0.5 text-xs font-bold text-slate-400">{row.styleCode}</p>
            </div>
            <span className="shrink-0 rounded-full bg-slate-900 px-2.5 py-1 text-xs font-black text-white">#{idx + 1}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs font-bold text-slate-500">
            <div className="rounded-xl bg-slate-50 p-2">
              <p>판매수량</p>
              <p className="mt-1 text-sm font-black text-slate-900">{fmtNum(row.dailySales || 0)}개</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-2">
              <p>매출금액</p>
              <p className="mt-1 text-sm font-black text-slate-900">{won(row.dailyAmount || 0)}</p>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function StockIssueList({ rows }: { rows: any[] }) {
  if (!rows?.length) return <Empty />;
  return (
    <div className="max-h-[440px] space-y-2 overflow-y-auto pr-2">
      {rows.map((row, idx) => (
        <div key={`${row.storeName}-${row.styleCode}-${row.colorCode}-${idx}`} className="rounded-2xl border border-slate-100 bg-white p-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="truncate text-sm font-black text-slate-900">
                {row.styleCode} <span className="text-slate-400 font-semibold">{row.colorName || row.colorCode}</span>
              </p>
              <p className="mt-0.5 truncate text-xs font-bold text-slate-500">{row.productName}</p>
              <p className="mt-1 text-xs font-semibold text-slate-400">{row.storeName}</p>
            </div>
            <span
              className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-black ${
                row.estimatedStock <= 0 ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-700"
              }`}
            >
              추정 {fmtNum(row.estimatedStock)}개
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 text-xs font-bold text-slate-500">
            <div className="rounded-xl bg-slate-50 p-2">
              <p>오늘 판매</p>
              <p className="mt-1 text-sm font-black text-slate-900">{fmtNum(row.todaySold)}개</p>
            </div>
            <div className="rounded-xl bg-slate-50 p-2">
              <p>새벽 재고</p>
              <p className="mt-1 text-sm font-black text-slate-900">{fmtNum(row.baselineStock)}개</p>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

function NoSalesStoresCard({ data }: { data: any }) {
  const active = !!data.noSalesCheckActive;
  const stores: string[] = data.noSalesStores || [];
  const total: number = data.totalStoreCount || 0;
  return (
    <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-black text-slate-500">매출 미발생 매장</p>
        <p className="text-xs font-semibold text-slate-400">
          {active ? `${data.noSalesCheckFrom || "11:30"}부터 집계 · 매출이 생기면 목록에서 빠져요` : `${data.noSalesCheckFrom || "11:30"}부터 집계해요(매장 오픈 10:30)`}
        </p>
      </div>
      {!active ? (
        <p className="mt-2 text-2xl font-black text-slate-300">집계 전</p>
      ) : (
        <>
          <p className={`mt-2 text-3xl font-black ${stores.length ? "text-red-600" : "text-emerald-600"}`}>
            {fmtNum(stores.length)}개
            {total > 0 && <span className="ml-2 text-sm font-bold text-slate-400">/ 전체 {fmtNum(total)}개 매장</span>}
          </p>
          {stores.length ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {stores.map((n) => (
                <span key={n} className="rounded-xl bg-red-50 px-3 py-1.5 text-xs font-black text-red-700 ring-1 ring-inset ring-red-200">
                  {n}
                </span>
              ))}
            </div>
          ) : (
            <p className="mt-2 text-sm font-bold text-emerald-600">모든 매장에서 매출이 발생했어요 👍</p>
          )}
        </>
      )}
    </section>
  );
}

export default function RealtimeDashboard() {
  const [data, setData] = useState<any>(null);
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [lastFetchedAt, setLastFetchedAt] = useState<Date | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/realtime", { cache: "no-store" });
      const json = await res.json();
      if (json.ok) {
        setData(json.data);
        setStatus("");
        setLastFetchedAt(new Date());
      } else {
        setStatus(json.error || "실시간 데이터를 불러오지 못했습니다.");
      }
    } catch {
      setStatus("실시간 데이터를 불러오지 못했습니다.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    intervalRef.current = setInterval(load, AUTO_REFRESH_MS);
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="min-h-screen p-6">
      <div className="mx-auto max-w-7xl space-y-6">
        <header className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-3xl font-bold tracking-tight">실시간</h1>
            <p className="mt-1 text-sm text-slate-500">ERP 에이전트가 올리는 오늘 매출 + 추정 재고를 보여줍니다</p>
          </div>
          <NavTabs active="realtime" />
        </header>

        {data && <HourlyTrendChart trend={data.trend} />}

        <section className="flex flex-col gap-3 rounded-3xl bg-slate-950 p-5 text-white shadow-sm sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-xs font-black text-slate-400">REALTIME</p>
            <p className="mt-1 text-sm font-semibold text-slate-300">
              {lastFetchedAt ? `마지막 갱신 ${fmtTime(lastFetchedAt)}` : "불러오는 중..."} · 3분마다 자동 갱신
            </p>
            {status && <p className="mt-1 text-sm font-bold text-amber-300">{status}</p>}
          </div>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="rounded-2xl bg-white/10 px-4 py-3 text-sm font-black text-white hover:bg-white/20 disabled:opacity-50"
          >
            {loading ? "갱신 중..." : "지금 새로고침"}
          </button>
        </section>

        {!data ? (
          <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm">
            <p className="text-sm font-black text-slate-500">{status || "불러오는 중..."}</p>
          </section>
        ) : (
          <>
            <section className="grid gap-4 md:grid-cols-5">
              <Kpi title="오늘 진행중 매출" value={won(data.totalDailyAmount || 0)} tone="blue" />
              <Kpi title="오늘 판매수량" value={`${fmtNum(data.totalDailySales || 0)}개`} tone="green" />
              <Kpi title="매출 발생 매장" value={`${fmtNum(data.activeChannels || 0)}개`} tone="purple" />
              <Kpi title="판매 상품" value={`${fmtNum(data.activeProducts || 0)}개`} tone="orange" />
              {/* MARK 2026-09-14: "예상 마감 매출은 어디 나오는지 모르겠다" — 차트 카드 구석의 작은
                  뱃지 하나뿐이라 눈에 잘 안 띄었습니다. 다른 KPI들과 나란히 카드로 하나 더 둡니다. */}
              <Kpi
                title="오늘 예상 마감 매출"
                value={data.trend?.projectedEndOfDayAmount ? won(data.trend.projectedTotalAmount ?? data.trend.projectedEndOfDayAmount) : "—"}
                sub={
                  data.trend?.projectedEndOfDayAmount
                    ? data.trend?.inshopExpected
                      ? `실시간 매장 ${won(data.trend.projectedEndOfDayAmount)} + 인샵(위탁·용인) ${won(data.trend.inshopExpected)}`
                      : data.trend?.sameWeekdayAvg
                      ? `같은 요일 평균 ${won(data.trend.sameWeekdayAvg)} 반영`
                      : undefined
                    : data.trend?.projectionAvailableFromHour
                    ? `${data.trend.projectionAvailableFromHour}부터 표시`
                    : "이른 시간대"
                }
                tone="plain"
              />
            </section>

            {/* MARK 2026-11-11: "매출 미발생 매장" — 11:30부터 집계(매장 오픈 10:30 + 1시간), 매출이 생기면 목록에서 빠짐 */}
            <NoSalesStoresCard data={data} />

            <section className="grid gap-6 lg:grid-cols-2">
              <Card title="매장별 오늘 매출 순위">
                <ChannelRankList rows={data.topChannels || []} />
              </Card>
              <Card title="오늘 잘 팔리는 상품 TOP10">
                <ProductRankList rows={data.topProducts || []} />
              </Card>
            </section>

            {/* 2026-11-27 소천님: "재고 이슈" 카드는 지금은 쓰기 어려워 뺌(StockIssueList 코드는 남김) */}

            {/* 2026-12-22 소천님: 배민 실시간 상세 */}
            <RealtimeBaeminCard data={data.baemin} />
          </>
        )}
      </div>
    </main>
  );
}
