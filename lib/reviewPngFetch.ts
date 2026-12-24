// 크롬이 리뷰·알림 함수에 같이 묶이지 않게 HTTP로 /api/review/png를 부름
const SITE = (process.env.NEXT_PUBLIC_SITE_URL || process.env.MARK_BASE_URL || "https://mark-khaki.vercel.app").replace(/\/$/, "");

/** 다른 함수(리뷰 크론)에서 부를 때 — 크롬이 리뷰 함수에 같이 묶이지 않게 HTTP로 png 함수를 부름 */
export async function fetchReviewPng(kind: string, key: string, baemin = false): Promise<Buffer | null> {
  try {
    const r = await fetch(`${SITE}/api/review/png?kind=${encodeURIComponent(kind)}&key=${encodeURIComponent(key)}${baemin ? "&baemin=1" : ""}`, { cache: "no-store" });
    if (!r.ok || !String(r.headers.get("content-type") || "").includes("image/png")) return null;
    return Buffer.from(await r.arrayBuffer());
  } catch { return null; }
}
