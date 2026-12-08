// MARK 2026-12-08 소천님: 실시간 탭·15시 리뷰 예상 마감에 인샵(위탁·용인)도 넣고, 쌓인 기록으로 예측 방식 다시 점검.
// 검증(2026-09-10~12-07 정시 기록 197~272건, 매출탭 일별):
//  · 실시간 매장 예측 = 지금까지 + (아직 안 나온 비율) × 같은 요일 8주 평균 × "최근 7일 흐름"
//    흐름 = 최근 7일 실적 ÷ 그 7일 각각의 같은 요일 8주 평균(0.7~1.4로 자름). 시즌에 매출이 오르는 중이라 8주 평균이 늘 낮게 잡혀
//    예측이 평균 −3% 낮았음 → 흐름을 곱하니 치우침 0%대, 평균 오차 7.4%→6.6%, 15시 9.2%→7.4%.
//    (그날 지금까지 속도를 더 믿는 방식·4주 평균·중앙값은 오히려 나빠지거나 차이 없음)
//  · 인샵(위탁·용인) = 그날 실시간 매출이 없어(다음 날 올라옴) 같은 요일 최근 8주 "중앙값" × 최근 14일 흐름. 하루 편차가 커서 오차 약 28%(금액 가중)지만
//    전체의 8% 정도라 합계 오차는 7.1%(15시 7.0%). 평균보다 중앙값이 튀는 날(행사 등)에 덜 흔들림.
import { isKoreanHoliday } from "@/lib/koreanHolidays";

const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const dowOf = (d: string) => new Date(`${d}T00:00:00Z`).getUTCDay();

/** 같은 요일 최근 n주(공휴일 제외). 그날이 공휴일이면 최근 일요일들 */
export function sameWeekdayRefDays(d: string, n = 8): string[] {
  const out: string[] = [];
  if (!isKoreanHoliday(d)) for (let k = 1; k <= n; k++) out.push(addDays(d, -7 * k));
  else for (let k = 1; k <= n * 7; k++) { const x = addDays(d, -k); if (dowOf(x) === 0) out.push(x); }
  return out.filter((x) => !isKoreanHoliday(x));
}

export function sameWeekdayStat(totals: Map<string, number>, d: string, opts: { n?: number; median?: boolean } = {}): number | null {
  const xs = sameWeekdayRefDays(d, opts.n ?? 8).map((x) => totals.get(x) || 0).filter((v) => v > 0);
  if (!xs.length) return null;
  if (opts.median) { xs.sort((a, b) => a - b); return xs[Math.floor(xs.length / 2)]; }
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}

/** 최근 7일 흐름 = Σ최근 7일 실적 ÷ Σ그 날들의 같은 요일 8주 평균, 0.7~1.4 */
export function recentMomentum(totals: Map<string, number>, d: string, days = 7, median = false): number {
  let a = 0, b = 0;
  for (let k = 1; k <= days; k++) {
    const x = addDays(d, -k);
    const v = totals.get(x) || 0;
    const base = sameWeekdayStat(totals, x, { median });
    if (v > 0 && base) { a += v; b += base; }
  }
  if (!b) return 1;
  return Math.min(1.4, Math.max(0.7, a / b));
}

/** 실시간 매장 기대 하루 매출(같은 요일 8주 평균 × 흐름) */
export function expectedRealtimeDay(totals: Map<string, number>, d: string): { avg: number; momentum: number; expected: number } | null {
  const avg = sameWeekdayStat(totals, d);
  if (!avg) return null;
  const momentum = recentMomentum(totals, d);
  return { avg, momentum, expected: avg * momentum };
}

/** 인샵(위탁·용인) 기대 하루 매출 = 같은 요일 8주 중앙값 */
//   × 최근 14일 흐름(중앙값 기준) — 11월부터 신라면세 입점 등으로 인샵이 늘어 중앙값만 쓰면 11월 이후 −17% 낮게 잡혔음 → 흐름을 곱하니 −2%, 오차 22→19%
export function expectedInshopDay(totals: Map<string, number>, d: string): number | null {
  const v = sameWeekdayStat(totals, d, { median: true });
  return v ? Math.round(v * recentMomentum(totals, d, 14, true)) : null;
}
