// MARK 2026-12-02 소천님: VMD 착장 지시 → 팀 "VM 가이드" PPT 자동 작성(양식 = 11월 4주차 VM 가이드)
//  1장 HG DISPLAY GUIDE(매장 도면 + M·S 칸별 행거 전개 아이템 + 운영 가이드)
//  2장 HG DISPLAY RULE(상시 적용 — 원본 슬라이드 그림 그대로)
//  3·4장 MNQ GUIDE WOMAN / MAN(여MQ·남MQ 칸이 있을 때만)
//  상품 사진 = 제품컷 첫 장(gi-board productCuts cut_0, 컬러 구분 없음) → 없으면 그 컬러 모델컷
import fs from "node:fs";
import path from "node:path";
import PptxGenJS from "pptxgenjs";
import type { OutfitDoc, OutfitItem, SlotInfo } from "@/lib/vmdOutfit";

const FONT = "Pretendard";
const DARK = "595959";
const LINE = "D9D9D9";
const KIND_COLOR: Record<string, string> = { M1: "70AD47", M2: "ED7D31", S1: "5B9BD5" };
const ROLE: Record<string, string> = { M1: "HERO", M2: "FOCUS", S1: "STYLING" };
const EXTRA_COLORS = ["8E7CC3", "C27BA0", "45818E", "BF9000"];
const TAG_STYLE: Record<string, { fill: string; color: string; line?: string }> = {
  필수: { fill: "70AD47", color: "FFFFFF" },
  코디: { fill: "FFFFFF", color: "404040", line: "7F7F7F" },
  예시: { fill: "FFFFFF", color: "404040", line: "7F7F7F" },
  TOP: { fill: "000000", color: "FFFFFF" },
  IN: { fill: "000000", color: "FFFFFF" },
};

const pub = (f: string) => path.join(process.cwd(), "public", "vmd", f);
const fileData = (f: string) => {
  try {
    const b = fs.readFileSync(pub(f));
    return `data:image/${f.endsWith(".png") ? "png" : "jpeg"};base64,${b.toString("base64")}`;
  } catch {
    return "";
  }
};

const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const mdDow = (d: string) => `${+d.slice(5, 7)}.${+d.slice(8, 10)}(${DOW[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;
export const defaultPeriod = (monday: string) => `${mdDow(monday)} – ${mdDow(addDays(monday, 13))}`;
export function weekName(monday: string) {
  const thu = addDays(monday, 3);
  return `${+thu.slice(5, 7)}월 ${Math.ceil(+thu.slice(8, 10) / 7)}주차`;
}
const slotKind = (k: string) => k.replace(/\d+$/, "");
const isMq = (k: string) => slotKind(k).endsWith("MQ");

// ── 이미지 ──
function imgSize(buf: Buffer): { w: number; h: number } | null {
  if (buf[0] === 0x89 && buf[1] === 0x50) return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) };
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i < buf.length) {
      if (buf[i] !== 0xff) return null;
      const m = buf[i + 1];
      const len = buf.readUInt16BE(i + 2);
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return null;
}
type Pic = { data: string; w: number; h: number; kind: "제품컷" | "모델컷" };

async function fetchProduct(code: string) {
  const token = process.env.GALLERY_TOKEN_OBT;
  if (!token) return null;
  const u = new URL("https://gi-board.vercel.app/api/archive/images");
  u.searchParams.set("code", code);
  u.searchParams.set("shot", "cut");
  const r = await fetch(u.toString(), { headers: { "x-archive-token": token }, cache: "no-store" }).catch(() => null);
  if (!r || !r.ok) return null;
  return (await r.json().catch(() => null))?.product || null;
}
async function fetchPic(url: string, kind: Pic["kind"]): Promise<Pic | null> {
  const r = await fetch(url).catch(() => null);
  if (!r || !r.ok) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  const sz = imgSize(buf);
  if (!sz) return null;
  const mime = buf[0] === 0x89 ? "png" : "jpeg";
  return { data: `data:image/${mime};base64,${buf.toString("base64")}`, w: sz.w, h: sz.h, kind };
}
export const picKey = (it: OutfitItem) => `${it.style}|${it.color}|${it.pic || ""}`;
async function pictureFor(it: OutfitItem, cache: Map<string, any>): Promise<Pic | null> {
  if (!cache.has(it.style)) cache.set(it.style, await fetchProduct(it.style));
  const p = cache.get(it.style);
  if (!p) return null;
  const colors: any[] = p.colors || [];
  const cuts: string[] = (p.productCuts || []).map((x: any) => (typeof x === "string" ? x : x?.url)).filter(Boolean);
  // 화면에서 직접 고른 사진(그 품번의 제품컷·모델컷 목록에 있는 주소만 — 아무 주소나 받지 않음)
  if (it.pic) {
    const known = new Set<string>([...cuts, ...colors.flatMap((c) => [c.hero, ...(c.shots || []), ...(c.productCuts || [])]), p.hero].filter(Boolean));
    if (known.has(it.pic)) {
      const pic = await fetchPic(it.pic, cuts.includes(it.pic) ? "제품컷" : "모델컷");
      if (pic) return pic;
    }
  }
  // 2026-12-02 소천님: 기본 = 제품컷 1번 — 이사님 갤러리가 제품컷에 컬러를 붙임(colors[].productCuts)
  //  → 그 컬러 제품컷 첫 장 → 컬러 없는 공통 제품컷 → 그 컬러 착장컷
  const cutColors: (string | null)[] = p.productCutColors || [];
  const mine = colors.find((x) => String(x.colorCode).toUpperCase() === it.color.toUpperCase());
  const cut = mine?.productCuts?.[0] || cuts.find((_, i) => !cutColors[i]);
  if (cut) {
    const pic = await fetchPic(cut, "제품컷");
    if (pic) return pic;
  }
  const c = colors.find((x) => String(x.colorCode).toUpperCase() === it.color.toUpperCase());
  const url = c?.hero || p.hero;
  return url ? fetchPic(url, "모델컷") : null;
}
function addPic(slide: PptxGenJS.Slide, pic: Pic | null, x: number, y: number, w: number, h: number) {
  if (!pic) {
    slide.addText("No Img", { x, y, w, h, fontFace: FONT, fontSize: 7, color: "BFBFBF", align: "center", valign: "middle", fill: { color: "F2F2F2" } });
    return;
  }
  const r = Math.min(w / pic.w, h / pic.h);
  const pw = pic.w * r;
  const ph = pic.h * r;
  slide.addImage({ data: pic.data, x: x + (w - pw) / 2, y: y + (h - ph), w: pw, h: ph });
}
function addTag(slide: PptxGenJS.Slide, tag: string | undefined, x: number, y: number) {
  const st = tag ? TAG_STYLE[tag] : null;
  if (!st || !tag) return;
  slide.addText(tag, {
    x, y, w: 0.36, h: 0.15, fontFace: FONT, fontSize: 6, bold: true, color: st.color, align: "center", valign: "middle", margin: 0,
    fill: { color: st.fill }, line: st.line ? { color: st.line, width: 0.5 } : undefined, rectRadius: st.fill === "000000" ? 0 : 0.03,
    shape: st.fill === "000000" ? "rect" : "roundRect",
  } as any);
}

// ── 공통 머리·틀 ──
function header(slide: PptxGenJS.Slide, badge: string, title: string, right?: string) {
  slide.addText(badge, { x: 0.33, y: 0.28, w: 1.31, h: 0.48, fill: { color: DARK }, color: "FFFFFF", fontFace: FONT, fontSize: 13, align: "center", valign: "middle", margin: 0 });
  slide.addText(title, { x: 1.71, y: 0.3, w: 4.5, h: 0.44, fontFace: FONT, fontSize: 20, color: "000000", valign: "middle", margin: 0 });
  if (right) slide.addText(right, { x: 7.6, y: 0.36, w: 3.7, h: 0.3, fontFace: FONT, fontSize: 10, color: "000000", align: "right", valign: "middle", margin: 0 });
  const logo = fileData("logo-black.png");
  if (logo) slide.addImage({ data: logo, x: 11.44, y: 0.4, w: 1.63, h: 0.24 });
  slide.addShape("rect", { x: 0.33, y: 0.99, w: 12.74, h: 6.23, fill: { color: "FFFFFF" }, line: { color: LINE, width: 0.75 } });
}
const label = (slide: PptxGenJS.Slide, text: string, x: number, y: number, w = 1.18) =>
  slide.addText(text, { x, y, w, h: 0.34, fill: { color: DARK }, color: "FFFFFF", fontFace: FONT, fontSize: 9, align: "center", valign: "middle", margin: 0 });

function guideRow(slide: PptxGenJS.Slide, items: { icon: string; text: string }[], notes: string) {
  label(slide, "운영 가이드", 0.46, 6.03);
  let x = 0.6;
  for (const it of items) {
    const ic = fileData(it.icon);
    if (ic) slide.addImage({ data: ic, x, y: 6.55, w: 0.38, h: 0.38 });
    slide.addText(it.text, { x: x + 0.45, y: 6.47, w: 1.4, h: 0.6, fontFace: FONT, fontSize: 7, color: "404040", valign: "middle", margin: 0 });
    slide.addShape("line", { x: x + 1.9, y: 6.5, w: 0, h: 0.5, line: { color: LINE, width: 0.75 } });
    x += 2.0;
  }
  const warn = fileData("icon-warn.png");
  if (warn) slide.addImage({ data: warn, x: 9.23, y: 6.56, w: 0.18, h: 0.18 });
  slide.addText("유의사항", { x: 9.42, y: 6.51, w: 0.7, h: 0.26, fontFace: FONT, fontSize: 8, color: "404040", margin: 0 });
  slide.addShape("line", { x: 10.09, y: 6.5, w: 0, h: 0.5, line: { color: LINE, width: 0.75 } });
  slide.addText(notes, { x: 10.16, y: 6.43, w: 2.85, h: 0.66, fontFace: FONT, fontSize: 6.5, color: "404040", valign: "middle", margin: 0 });
}

// ── 1장: HG DISPLAY GUIDE ──
async function guideSlide(pptx: PptxGenJS, doc: OutfitDoc, slots: string[], pics: Map<string, Pic | null>) {
  const s = pptx.addSlide();
  header(s, weekName(doc.week), "HG DISPLAY GUIDE", `적용기간 ${doc.meta?.period || defaultPeriod(doc.week)}`);

  // 매장 도면(원본 그림 + M1·M2·S1 위치 표시)
  label(s, "매장 도면 예시", 0.46, 1.1);
  s.addText(`< ${doc.meta?.store || "LF 광양점"} >`, { x: 1.7, y: 1.11, w: 3, h: 0.3, fontFace: FONT, fontSize: 9, margin: 0 });
  s.addShape("rect", { x: 0.46, y: 1.56, w: 4.25, h: 3.03, fill: { color: "FFFFFF" }, line: { color: LINE, width: 0.75 } });
  const plan = fileData("floorplan-default.png");
  if (plan) s.addImage({ data: plan, x: 0.69, y: 1.66, w: 3.8, h: 2.92 });
  const marks: [string, number, number][] = [["M1", 1.99, 4.06], ["M2", 2.53, 3.69], ["S1", 2.88, 3.34]];
  for (const [k, x, y] of marks) {
    s.addShape("ellipse", { x, y: y + 0.03, w: 0.18, h: 0.18, fill: { color: KIND_COLOR[k] }, line: { color: "FFFFFF", width: 0.5 } });
    s.addText(k, { x: x + 0.19, y, w: 0.35, h: 0.25, fontFace: FONT, fontSize: 8, bold: true, color: "000000", margin: 0, valign: "middle" });
  }
  s.addShape("rect", { x: 0.46, y: 4.75, w: 5.4, h: 1.01, fill: { color: "FFFFFF" }, line: { color: LINE, width: 0.75 } });
  const legend: [string, string, string][] = [
    ["M1", "MAIN 1", "HERO · COLOR STORY\n주력 상품 중심 컬러 스토리 코디"],
    ["M2", "MAIN 2", "FOCUS · ITEM + COORDI\n앞 풀코디 + 뒤 품목 진열"],
    ["S1", "SUB 1", "STYLING · FREE COORDI\n매장 보유 상품 자율 코디"],
  ];
  legend.forEach(([k, name, desc], i) => {
    const x = 0.6 + i * 1.78;
    s.addShape("ellipse", { x, y: 4.95, w: 0.13, h: 0.13, fill: { color: KIND_COLOR[k] }, line: { color: KIND_COLOR[k] } });
    s.addText(name, { x: x + 0.18, y: 4.9, w: 1.4, h: 0.22, fontFace: FONT, fontSize: 8, margin: 0 });
    s.addText(desc, { x, y: 5.22, w: 1.7, h: 0.42, fontFace: FONT, fontSize: 6.5, color: "404040", margin: 0, valign: "top" });
  });

  // 행거별 전개 아이템
  label(s, "행거별 전개 아이템", 5.99, 1.1, 1.51);
  addTag(s, "필수", 9.25, 1.16);
  s.addText("품번 고정", { x: 9.65, y: 1.16, w: 0.7, h: 0.16, fontFace: FONT, fontSize: 6.5, margin: 0, valign: "middle" });
  addTag(s, "코디", 10.3, 1.16);
  s.addText("톤 내 보유 대체", { x: 10.7, y: 1.16, w: 0.9, h: 0.16, fontFace: FONT, fontSize: 6.5, margin: 0, valign: "middle" });
  addTag(s, "예시", 11.55, 1.16);
  s.addText("자율 코디 참고용", { x: 11.95, y: 1.16, w: 1.05, h: 0.16, fontFace: FONT, fontSize: 6.5, margin: 0, valign: "middle" });

  const n = Math.max(slots.length, 1);
  const x0 = 5.99, x1 = 12.93, gap = 0.14;
  const colW = (x1 - x0 - gap * (n - 1)) / n;
  slots.forEach((slot, ci) => {
    const x = x0 + ci * (colW + gap);
    const info: SlotInfo = doc.slotInfo?.[slot] || {};
    const color = KIND_COLOR[slot] || EXTRA_COLORS[ci % EXTRA_COLORS.length];
    s.addShape("rect", { x, y: 1.59, w: colW, h: 4.16, fill: { color: "FFFFFF" }, line: { color: LINE, width: 0.75 } });
    s.addText(ROLE[slot] ? `${slot}  |  ${ROLE[slot]}` : slot, { x, y: 1.59, w: colW, h: 0.28, fill: { color }, color: "FFFFFF", fontFace: FONT, fontSize: 9, align: "center", valign: "middle", margin: 0 });
    s.addText(info.title || "", { x, y: 1.87, w: colW, h: 0.27, fontFace: FONT, fontSize: 8, align: "center", valign: "middle", margin: 0, line: { color: LINE, width: 0.5 } });
    // 컬러칩
    const chips = info.chips || [];
    if (chips.length) {
      const cw = 0.4 + chips.length * 0.27;
      let cx = x + (colW - cw) / 2;
      s.addText(slot === "S1" ? "추천 톤" : "COLOR", { x: cx, y: 2.19, w: 0.4, h: 0.16, fontFace: FONT, fontSize: 6, color: "404040", margin: 0, valign: "middle" });
      cx += 0.42;
      for (const c of chips) {
        s.addShape("rect", { x: cx, y: 2.2, w: 0.2, h: 0.15, fill: { color: c }, line: { color: "BFBFBF", width: 0.25 } });
        cx += 0.27;
      }
    }
    // 상품: 2열(5개 이상이면 3열) 격자
    const items = doc.slots[slot] || [];
    const cols = items.length > 4 ? 3 : 2;
    const rows = Math.max(1, Math.ceil(items.length / cols));
    const top = 2.42, bottom = info.note ? 5.3 : 5.68;
    const cellW = colW / cols;
    const cellH = Math.min(1.45, (bottom - top) / rows);
    items.forEach((it, k) => {
      const cx = x + (k % cols) * cellW;
      const cy = top + Math.floor(k / cols) * cellH;
      const imgH = cellH - 0.3;
      addPic(s, pics.get(picKey(it)) || null, cx + 0.08, cy + 0.08, cellW - 0.16, imgH - 0.08);
      addTag(s, it.tag, cx + 0.08, cy + 0.03);
      s.addText(`${it.style}${it.color}`, { x: cx, y: cy + imgH, w: cellW, h: 0.22, fontFace: FONT, fontSize: 7, align: "center", valign: "middle", margin: 0 });
    });
    if (info.note) s.addText(info.note, { x, y: 5.33, w: colW, h: 0.4, fontFace: FONT, fontSize: 6.5, color: "404040", align: "center", valign: "middle", margin: 0 });
  });

  guideRow(
    s,
    [
      { icon: "icon-pin.png", text: "지정 위치 적용\nM1 / M2 / S1 위치\n변경 금지" },
      { icon: "icon-hanger.png", text: "필수 품번 + 코디\n코디는 컬러칩 톤 내\n보유상품 대체 가능" },
      { icon: "icon-pop.png", text: "POP 노출\n프로모션 POP\n전면 노출 필수" },
      { icon: "icon-camera.png", text: "연출 사진 공유\n행거 · 대표 룩\n각 1컷 업로드" },
    ],
    `재고 이슈 발생시 즉시 공유 ( 영업담당자 / VM파트 )\n필수 품번 · 지정 위치 임의 변경 불가\n대표 룩 · 진열 순서는 2p DISPLAY RULE 참고${doc.memo ? `\n${doc.memo}` : ""}`,
  );
}

// ── MNQ GUIDE ──
function mnqSlide(pptx: PptxGenJS, doc: OutfitDoc, kind: "여MQ" | "남MQ", slots: string[], pics: Map<string, Pic | null>) {
  const s = pptx.addSlide();
  header(s, weekName(doc.week), "MNQ GUIDE", `적용기간 ${doc.meta?.period || defaultPeriod(doc.week)}`);
  label(s, kind === "여MQ" ? "WOMAN" : "MAN", 0.46, 1.1);
  const n = Math.max(slots.length, 1);
  const x0 = 0.46, x1 = 12.94, gap = 0.12;
  const colW = (x1 - x0 - gap * (n - 1)) / n;
  slots.forEach((slot, ci) => {
    const x = x0 + ci * (colW + gap);
    const info: SlotInfo = doc.slotInfo?.[slot] || {};
    s.addShape("rect", { x, y: 1.59, w: colW, h: 4.3, fill: { color: "FFFFFF" }, line: { color: LINE, width: 0.75 } });
    s.addText(`MNQ ${slot.replace(/\D/g, "")}`, { x, y: 1.59, w: colW, h: 0.27, fill: { color: "BFBFBF" }, color: "FFFFFF", fontFace: FONT, fontSize: 9, align: "center", valign: "middle", margin: 0 });
    const items = doc.slots[slot] || [];
    const cols = 3;
    const cellW = (colW - 0.1) / cols;
    const cellH = 1.55;
    items.slice(0, 9).forEach((it, k) => {
      const cx = x + 0.05 + (k % cols) * cellW;
      const cy = 1.95 + Math.floor(k / cols) * cellH;
      addPic(s, pics.get(picKey(it)) || null, cx + 0.1, cy + 0.1, cellW - 0.2, cellH - 0.45);
      addTag(s, it.tag, cx + 0.12, cy + 0.02);
      s.addText(`${it.style}${it.color}`, { x: cx, y: cy + cellH - 0.33, w: cellW, h: 0.22, fontFace: FONT, fontSize: 7, align: "center", valign: "middle", margin: 0 });
    });
    s.addShape("line", { x, y: 5.38, w: colW, h: 0, line: { color: LINE, width: 0.75 } });
    s.addText(info.note || "FW 신상 및 시즌 상품연출", { x, y: 5.42, w: colW, h: 0.42, fontFace: FONT, fontSize: 7, color: "404040", align: "center", valign: "middle", margin: 0 });
  });
  guideRow(
    s,
    [
      { icon: "icon-pin.png", text: "지정 착장 선택 적용\n매장별 주 고객층 및 상권 특성에 맞춰\n지정안 중 택하여 연출" },
      { icon: "icon-hanger.png", text: "대체 상품 연출\n지정 상품 연출 불가시,\n대체 상품 연출 및 VM 파트 공유" },
    ],
    "재고 이슈 발생시 즉시 공유 ( 영업담당자 / VM파트 )\n임의 변경 불가\n문의사항은 VM 파트로 연락 바랍니다 .",
  );
}

export async function buildVmdGuidePpt(doc: OutfitDoc) {
  const keys = Object.keys(doc.slots || {});
  const order = (k: string) => ({ M: 0, 메인: 0, S: 100, 서브: 100, 여MQ: 200, 남MQ: 300 } as Record<string, number>)[slotKind(k)] ?? 999;
  const sorted = keys.sort((a, b) => order(a) + (parseInt(a.replace(/\D/g, ""), 10) || 0) - (order(b) + (parseInt(b.replace(/\D/g, ""), 10) || 0)));
  const hangers = sorted.filter((k) => !isMq(k) && (doc.slots[k] || []).length);
  const wmq = sorted.filter((k) => slotKind(k) === "여MQ");
  const mmq = sorted.filter((k) => slotKind(k) === "남MQ");
  const hasW = wmq.some((k) => doc.slots[k]?.length);
  const hasM = mmq.some((k) => doc.slots[k]?.length);

  // 사진 한 번에 받기(품번 정보는 품번당 한 번)
  const cache = new Map<string, any>();
  const pics = new Map<string, Pic | null>();
  const all = sorted.flatMap((k) => doc.slots[k] || []);
  const uniq = [...new Map(all.map((it) => [picKey(it), it])).values()];
  for (let i = 0; i < uniq.length; i += 6) {
    await Promise.all(uniq.slice(i, i + 6).map(async (it) => pics.set(picKey(it), await pictureFor(it, cache).catch(() => null))));
  }

  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE"; // 13.33 x 7.5in (원본과 같음)
  pptx.title = `VM 가이드 ${weekName(doc.week)}`;
  if (hangers.length) await guideSlide(pptx, doc, hangers.slice(0, 5), pics);
  const rule = fileData("display-rule.jpg");
  if (rule) pptx.addSlide().addImage({ data: rule, x: 0, y: 0, w: 13.333, h: 7.5 });
  // 마네킹 칸은 비어 있어도 MNQ 1~3 자리는 그대로(원본 양식)
  if (hasW) mnqSlide(pptx, doc, "여MQ", wmq, pics);
  if (hasM) mnqSlide(pptx, doc, "남MQ", mmq, pics);
  const buf = (await pptx.write({ outputType: "nodebuffer" })) as Buffer;
  const kinds = [...pics.values()].reduce((a, p) => ((a[p?.kind || "없음"] = (a[p?.kind || "없음"] || 0) + 1), a), {} as Record<string, number>);
  return { buf, kinds };
}
