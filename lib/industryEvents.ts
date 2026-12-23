// MARK 2026-12-23 소천님: 판매전체상 "업계" 줄 — 플랫폼 프로모션(무신사·29CM·지그재그·에이블리)과 비교 브랜드 오프라인 매장 오픈·팝업.
// 매일 아침 예약 작업(Claude, 웹 검색)이 기사·공지에서 기간을 뽑아 POST /api/industry-events 로 넣음. 소비자용 공개 페이지·뉴스만 봄(무신사 파트너 어드민 아님).
// 저장 = MARK_DB `업계동향`(A ID · B 구분(플랫폼/브랜드) · C 대상 · D 종류(프로모션/오픈/팝업/리뉴얼/기타) · E 제목 · F 시작 · G 종료 · H 장소 · I 출처URL · J 상태(확정/확인필요/숨김) · K 메모 · L 저장시각 · M 처음본날)
import { getDbSheetId, getSheetValuesById, ensureSheetExistsById, replaceSheetValuesById } from "@/lib/googleSheets";

export const INDUSTRY_TAB = "업계동향";
const HEADER = ["ID", "구분", "대상", "종류", "제목", "시작", "종료", "장소", "출처URL", "상태", "메모", "저장시각", "처음본날"];

export const INDUSTRY_PLATFORMS = ["무신사", "29CM", "지그재그", "에이블리"];
// 2026-12-23 소천님: 비교 브랜드(에스피오나지·디스이즈네버댓 빼고 마리떼·마뗑킴 넣음)
export const INDUSTRY_BRANDS = ["커버낫", "마르디메크르디", "시엔느", "앤더슨벨", "인사일런스", "드로우핏", "유라고", "쿠어", "마리떼 프랑소와 저버", "마뗑킴"];

export type IndustryEvent = {
  id: string;
  kind: "플랫폼" | "브랜드";
  target: string;
  type: string;
  title: string;
  start: string;
  end: string;
  place: string;
  url: string;
  status: string;
  memo: string;
  savedAt: string;
  firstSeen: string;
};

const t = (v: any) => String(v ?? "").trim();
const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);
const kstNow = () => new Date(Date.now() + 9 * 3600000).toISOString().replace("T", " ").slice(0, 16);
const norm = (s: string) => t(s).replace(/\s+/g, "").toLowerCase();

/** 같은 일인지 판단하는 키 — 대상·종류·시작일·제목(앞 12자) */
export function industryKey(e: Partial<IndustryEvent>) {
  return [norm(e.target || ""), norm(e.type || ""), t(e.start), norm(e.title || "").slice(0, 12)].join("|");
}

export async function readIndustryEvents(): Promise<IndustryEvent[]> {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, INDUSTRY_TAB, HEADER);
  let rows: any[][] = [];
  for (let i = 0; i < 3; i++) {
    try { rows = await getSheetValuesById(id, INDUSTRY_TAB, "A:M"); break; } catch (e) { if (i === 2) throw e; await new Promise((r) => setTimeout(r, 10000 * (i + 1))); }
  }
  return rows.slice(1).filter((r) => t(r[0])).map((r) => ({
    id: t(r[0]), kind: (t(r[1]) === "브랜드" ? "브랜드" : "플랫폼") as any, target: t(r[2]), type: t(r[3]), title: t(r[4]),
    start: t(r[5]), end: t(r[6]) || t(r[5]), place: t(r[7]), url: t(r[8]), status: t(r[9]) || "확인필요", memo: t(r[10]), savedAt: t(r[11]), firstSeen: t(r[12]),
  }));
}

// 시트가 날짜·수식으로 바꾸지 않게 글자로(앞에 ')
const txt = (v: string) => (/^[=+\-@]/.test(v) ? `'${v}` : v);

async function writeAll(list: IndustryEvent[]) {
  const id = getDbSheetId();
  const sorted = [...list].sort((a, b) => a.start.localeCompare(b.start) || a.target.localeCompare(b.target));
  await replaceSheetValuesById(id, INDUSTRY_TAB, [HEADER, ...sorted.map((e) => [e.id, e.kind, e.target, e.type, txt(e.title), `'${e.start}`, `'${e.end}`, txt(e.place), txt(e.url), e.status, txt(e.memo), `'${e.savedAt}`, `'${e.firstSeen}`])], "A:M");
}

/** 들어온 항목을 합침: 같은 키면 빈 칸만 채우고(소천님이 확정·숨김한 상태는 안 바꿈), 날짜가 바뀐 건 갱신. 새 항목은 추가. */
export async function upsertIndustryEvents(items: any[]) {
  const list = await readIndustryEvents();
  const byKey = new Map(list.map((e) => [industryKey(e), e]));
  const byId = new Map(list.map((e) => [e.id, e]));
  const now = kstNow();
  let added = 0, updated = 0, skipped = 0;
  const bad: string[] = [];
  for (const raw of items || []) {
    const e: IndustryEvent = {
      id: t(raw.id), kind: t(raw.kind) === "브랜드" ? "브랜드" : "플랫폼", target: t(raw.target), type: t(raw.type) || "프로모션", title: t(raw.title),
      start: t(raw.start), end: t(raw.end) || t(raw.start), place: t(raw.place), url: t(raw.url), status: t(raw.status) || "확인필요", memo: t(raw.memo), savedAt: now, firstSeen: now.slice(0, 10),
    };
    if (!e.target || !e.title || !isDate(e.start) || !isDate(e.end) || e.end < e.start) { bad.push(`${e.target}/${e.title}/${e.start}~${e.end}`); continue; }
    const prev = (e.id && byId.get(e.id)) || byKey.get(industryKey(e));
    if (prev) {
      const keepStatus = prev.status === "확정" || prev.status === "숨김" ? prev.status : e.status;
      const next = { ...prev, ...Object.fromEntries(Object.entries(e).filter(([k, v]) => v && !["id", "firstSeen", "status"].includes(k))), status: keepStatus, savedAt: now } as IndustryEvent;
      if (JSON.stringify({ ...next, savedAt: "" }) === JSON.stringify({ ...prev, savedAt: "" })) { skipped++; continue; }
      Object.assign(prev, next);
      updated++;
    } else {
      e.id = e.id || `IN${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
      list.push(e);
      byKey.set(industryKey(e), e);
      byId.set(e.id, e);
      added++;
    }
  }
  if (added || updated) await writeAll(list);
  return { added, updated, skipped, bad, total: list.length };
}

/** 화면에서 상태 바꾸기(확정/확인필요/숨김)·메모·삭제 */
export async function editIndustryEvent(id: string, patch: { status?: string; memo?: string; remove?: boolean; start?: string; end?: string }) {
  const list = await readIndustryEvents();
  const i = list.findIndex((e) => e.id === id);
  if (i < 0) throw new Error("없는 항목");
  if (patch.remove) list.splice(i, 1);
  else {
    const e = list[i];
    if (patch.status) e.status = patch.status;
    if (patch.memo !== undefined) e.memo = patch.memo;
    if (patch.start && isDate(patch.start)) e.start = patch.start;
    if (patch.end && isDate(patch.end)) e.end = patch.end;
    e.savedAt = kstNow();
  }
  await writeAll(list);
  return { ok: true };
}
