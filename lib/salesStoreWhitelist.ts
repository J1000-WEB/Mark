// 매출탭(점포별)에 표시할 점포 목록 — 매칭은 이름 정규화(오프라인_ 접두어·공백·괄호·끝의 '점' 무시)로 함.
// 매출탭(lib/dataBuilder.ts)과 실시간 탭 "매출 미발생 매장"(lib/dailySales.ts)이 같이 씀. 점포가 늘면 여기에 추가.
export const SALES_SUMMARY_STORE_WHITELIST = [
  "성수 플래그십",
  "신사 플래그십",
  "한남 플래그십",
  "서울숲 플래그십",
  "포시즌 아울렛 신사점",
  "신세계 센텀시티점",
  "신세계 광주점",
  "롯데백화점 평촌점",
  "롯데백화점 광복점",
  "신세계 의정부점",
  "신세계 대전점",
  "현대백화점 신촌점",
  "LF스퀘어 광양점",
  "아이파크몰 용산점",
  "스타필드 고양점",
  "현대커넥트 청주점",
  "스타필드 빌리지 운정점",
  "타임스퀘어 영등포점",
  "롯데아울렛 서울역점",
  "현대아울렛 송도점",
  "롯데아울렛 김해점",
  "롯데아울렛 동부산",
  "현대아울렛 남양주점",
  "팩토리아울렛 용인점",
  "오프라인_롯데면세점",
  "오프라인_신라면세점", // 2026-11-20 신규(위탁)
  "오프라인_무신사(강남)",
  "오프라인_무신사(대구)",
  "오프라인_무신사(백&캡클럽 서울숲)",
  "오프라인_무신사(성수)",
  "오프라인_무신사(수원)",
  "오프라인_무신사(은평)",
  "오프라인_무신사(홍대)",
  "오프라인_무신사(송도)",
  "오프라인_무신사(성수메가스토어)", // 2026-11-10 신규(위탁)
  "오프라인_한컬렉션",
];

// MARK 2026-12-22 소천님: 배달의민족 매장(ERP 채널명 "신사 플래그십_배달의민족" 등)은 원래 매장에 합쳐 봄 —
// 매칭 키에서 "_배달의민족"을 떼서 원래 매장과 같은 키가 되게 함(매출탭·실시간·15시 리뷰 공통).
export const BAEMIN_SUFFIX_RE = /[\s_\-]*(배달의\s*민족|배민)\s*$/;
export function isBaeminStoreName(storeName: string) {
  return BAEMIN_SUFFIX_RE.test(String(storeName || "").trim());
}
export function baeminParentStoreName(storeName: string) {
  return String(storeName || "").trim().replace(BAEMIN_SUFFIX_RE, "").trim();
}

export function normalizeWhitelistStoreKey(storeName: string) {
  return String(storeName || "")
    .trim()
    .replace(BAEMIN_SUFFIX_RE, "")
    .replace(/^오프라인[_\s-]*/i, "")
    .replace(/점$/g, "")
    .replace(/[\s_\-·.()]/g, "")
    .toLowerCase();
}

// 폐점 매장 — 매출탭엔 지난 실적(전년比 등) 때문에 남겨두고, 실시간 "매출 미발생 매장"에서만 뺌
const REALTIME_CLOSED_STORES = new Set(["포시즌 아울렛 신사점"]); // 2026-11 폐점

// 실시간(당일 매출) 기준 직영·백화점·아울렛 매장 — 위탁(오프라인_…)과 다음날 매출이 들어오는 인샵(용인)은 제외
export const REALTIME_STORE_KEYS = new Set(
  SALES_SUMMARY_STORE_WHITELIST.filter((n) => !/^오프라인_/.test(n) && !/팩토리아울렛 용인/.test(n) && !REALTIME_CLOSED_STORES.has(n)).map(
    normalizeWhitelistStoreKey
  )
);
