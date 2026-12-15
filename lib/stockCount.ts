// 2026-12-15 소천님: 재고CTRL "재고조사(임시)" — 매장 재고실사 취합결과(바코드·수량) → ERP 재고실사 업로드 양식(스타일·칼라·사이즈·수량·비고)
// 바코드를 스타일·칼라·사이즈로 나눌 때 보관 시트 "상품정보"(스타일·칼라·사이즈 SKU 목록)로 맞춤 —
// 신품번(G…)은 [스타일][칼라][사이즈], 구품번(S/W…)은 [스타일][사이즈][칼라] 순서가 섞여 있어서 글자 위치로 자르면 틀림.
import { getSheetValuesById } from "@/lib/googleSheets";
import { PIP_ARCHIVE_SHEET_ID } from "@/lib/pipArchive";

type Sku = { style: string; color: string; size: string; name: string; colorName: string };
let catCache: { at: number; byStyle: Map<string, Sku[]> } | null = null;

export async function readSkuCatalog(): Promise<Map<string, Sku[]>> {
  if (catCache && Date.now() - catCache.at < 30 * 60 * 1000) return catCache.byStyle;
  // 상품정보 A:F = 키·스타일·스타일명·칼라·칼라명·사이즈
  const vals = await getSheetValuesById(PIP_ARCHIVE_SHEET_ID, "상품정보", "A:F");
  const byStyle = new Map<string, Sku[]>();
  const seen = new Set<string>();
  const t = (v: any) => String(v ?? "").trim();
  for (let i = 1; i < vals.length; i++) {
    const r = vals[i] || [];
    const style = t(r[1]).toUpperCase(), color = t(r[3]).toUpperCase(), size = t(r[5]).toUpperCase();
    if (!style || !color || !size) continue;
    const k = `${style}|${color}|${size}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (!byStyle.has(style)) byStyle.set(style, []);
    byStyle.get(style)!.push({ style, color, size, name: t(r[2]), colorName: t(r[4]) });
  }
  catCache = { at: Date.now(), byStyle };
  return byStyle;
}

export type CountLine = {
  barcode: string; qty: number;
  style: string; color: string; size: string; name: string; colorName: string;
  order: "칼라+사이즈" | "사이즈+칼라" | "";
  status: "ok" | "guess" | "unknown";
  note: string;
};

const SIZE_RE = /^(XXS|XS|S|M|L|XL|XXL|2XL|3XL|F|FR|FREE|\d{2,3})$/;

export function resolveBarcode(bc: string, byStyle: Map<string, Sku[]>): Omit<CountLine, "qty"> {
  const barcode = String(bc || "").trim().toUpperCase().replace(/^\*/, "");
  const base = { barcode, style: "", color: "", size: "", name: "", colorName: "", order: "" as const };
  // 스타일 앞부분이 맞는 것부터(긴 것 먼저)
  for (let len = Math.min(12, barcode.length - 2); len >= 7; len--) {
    const style = barcode.slice(0, len);
    const skus = byStyle.get(style);
    if (!skus) continue;
    const rest = barcode.slice(len);
    const hit = skus.filter((s) => s.color + s.size === rest);
    const hit2 = skus.filter((s) => s.size + s.color === rest);
    if (hit.length === 1 && !hit2.length) return { ...base, ...pick(hit[0]), order: "칼라+사이즈", status: "ok", note: "" };
    if (hit2.length === 1 && !hit.length) return { ...base, ...pick(hit2[0]), order: "사이즈+칼라", status: "ok", note: "" };
    if (hit.length && hit2.length) return { ...base, ...pick(hit[0]), order: "칼라+사이즈", status: "guess", note: "칼라·사이즈 순서가 둘 다 맞음 — 확인" };
    // 그 스타일은 있는데 그 칼라·사이즈 조합이 목록에 없음 → 규칙으로 나눔(신품번 칼라+사이즈, 구품번 사이즈+칼라)
    const colors = new Set(skus.map((s) => s.color));
    const sizes = new Set(skus.map((s) => s.size));
    for (let cl = 1; cl <= rest.length - 1; cl++) {
      const a = rest.slice(0, cl), b = rest.slice(cl);
      if (colors.has(a) && (sizes.has(b) || SIZE_RE.test(b))) return { ...base, style, color: a, size: b, name: skus[0].name, colorName: skus.find((s) => s.color === a)?.colorName || "", order: "칼라+사이즈", status: "guess", note: "상품정보에 없는 칼라·사이즈 조합 — 확인" };
      if (colors.has(b) && (sizes.has(a) || SIZE_RE.test(a))) return { ...base, style, color: b, size: a, name: skus[0].name, colorName: skus.find((s) => s.color === b)?.colorName || "", order: "사이즈+칼라", status: "guess", note: "상품정보에 없는 칼라·사이즈 조합 — 확인" };
    }
  }
  // 상품정보에 스타일이 없음 → 품번 체계로 추정
  const g = guessByPattern(barcode);
  return { ...base, ...g, status: "unknown", note: "상품정보에 없는 스타일 — 품번 체계로 나눔, 꼭 확인" };
}

function pick(s: Sku) {
  return { style: s.style, color: s.color, size: s.size, name: s.name, colorName: s.colorName };
}

function guessByPattern(bc: string) {
  if (/^G/.test(bc) && bc.length >= 12) return { style: bc.slice(0, 9), color: bc.slice(9, 11), size: bc.slice(11), order: "칼라+사이즈" as const };
  if (/^[SW]/.test(bc) && bc.length >= 13) return { style: bc.slice(0, 10), size: bc.slice(10, bc.length - 2), color: bc.slice(-2), order: "사이즈+칼라" as const };
  return { style: bc, color: "", size: "", order: "" as const };
}

export async function convertCount(input: [string, number][]) {
  const byStyle = await readSkuCatalog();
  const agg = new Map<string, number>();
  for (const [bc, q] of input) {
    const k = String(bc || "").trim().toUpperCase();
    if (!k) continue;
    agg.set(k, (agg.get(k) || 0) + (Number(q) || 0));
  }
  const lines: CountLine[] = [];
  for (const [bc, qty] of agg) lines.push({ ...resolveBarcode(bc, byStyle), qty } as CountLine);
  const rank = { unknown: 0, guess: 1, ok: 2 } as const;
  lines.sort((a, b) => rank[a.status] - rank[b.status] || a.style.localeCompare(b.style) || a.color.localeCompare(b.color) || a.size.localeCompare(b.size));
  const sum = (f: (l: CountLine) => boolean) => lines.filter(f).reduce((s, l) => s + l.qty, 0);
  return {
    lines,
    summary: {
      barcodes: lines.length, qty: sum(() => true),
      ok: lines.filter((l) => l.status === "ok").length,
      guess: lines.filter((l) => l.status === "guess").length,
      unknown: lines.filter((l) => l.status === "unknown").length,
      swapped: lines.filter((l) => l.order === "사이즈+칼라").length,
      catalogStyles: byStyle.size,
    },
  };
}
