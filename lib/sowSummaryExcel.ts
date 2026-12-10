// 2026-12-10 소천님: SOW 물량 요약 엑셀 = 팀 양식(김해 "요약_물량" + "김해(값)" 행사리스트) 파일을 그대로 틀로 써서 값만 채움.
// 틀: public/templates/sow-summary-template.xlsx (원본에서 값·수식만 비우고 서식·테두리·병합·틀고정은 그대로, 행사리스트는 8행 한 줄만 남김)
// 브라우저(exceljs)에서 실행. 요약 시트는 수식 대신 값, 행사리스트는 투입수량>0 바코드만.

const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "F", "FR", "FREE", "OS"];
const sizeIdx = (s: string) => { const i = SIZE_ORDER.indexOf(String(s || "").toUpperCase()); return i < 0 ? 99 : i; };
const CAT_ORDER = ["OUTER", "KNIT", "INNER (W/O KNIT)", "BOTTOM", "ACC", "SHOES", "SWIM", "기타"];
const catIdx = (c: string) => { const i = CAT_ORDER.indexOf(c); return i < 0 ? 99 : i; };
const SEASON_SORT: Record<string, number> = { 봄: 1, 여름: 2, 가을: 3, 겨울: 4 };

export async function downloadSowSummaryExcel(data: any) {
  const sm = data?.summary;
  if (!sm) return;
  const ExcelJS = (await import("exceljs")).default;
  const buf = await fetch("/templates/sow-summary-template.xlsx").then((r) => {
    if (!r.ok) throw new Error("양식 파일을 못 불러왔어요");
    return r.arrayBuffer();
  });
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const H = sm.header;
  const short = String(H.store || "").trim().split(/\s+/).pop() || "매장";
  const s1 = wb.getWorksheet("요약_물량")!;
  const s2 = wb.getWorksheet("행사리스트")!;
  s1.name = `요약_물량(${short})`.slice(0, 31);
  s2.name = `${short}(값)`.slice(0, 31);

  // ── 요약 시트: 머리말 + C열 이름으로 줄 찾아 값 쓰기(양식 줄 위치 그대로)
  s1.getCell("B2").value = `■ ${H.store} 스페셜오퍼위크 행사 수량`;
  s1.getCell("B3").value = `일정 :  ${H.schedule}`;
  s1.getCell("B4").value = `장소 : ${H.place}`;
  s1.getCell("B5").value = `규모 : ${H.scale}`;
  s1.getCell("B6").value = `매출 목표 : ${H.target}`;
  const put = (r: number, x: any) => {
    [x.sty, x.col, x.sku, x.qty, x.amt, x.share].forEach((v, j) => (s1.getCell(r, 4 + j).value = v || 0));
  };
  const rowOf = new Map<string, number>(); // "구분|이름" → 줄
  let sec = "";
  let totalRow = 0;
  for (let r = 10; r <= s1.rowCount; r++) {
    const b = s1.getCell(r, 2).value, c = s1.getCell(r, 3).value;
    if (b && String(b).trim() === "합계") { totalRow = r; break; }
    if (b && !s1.getCell(r, 2).isMerged) sec = String(b).trim();
    else if (b) sec = String(b).trim();
    if (c != null) rowOf.set(`${sec}|${String(c).trim()}`, r);
  }
  const missing: string[] = [];
  const fill = (secName: string, rows: any[]) => {
    for (const x of rows) {
      const r = rowOf.get(`${secName}|${x.label}`);
      if (r) put(r, x);
      else if (x.qty) missing.push(`${secName} ${x.label}`);
    }
  };
  fill("시즌", sm.seasons);
  fill("성별", sm.genders);
  fill("카테고리", sm.cats);
  for (const d of sm.detail) fill(d.cat, d.rows);
  if (totalRow) put(totalRow, sm.total);
  // 양식 줄에 없는 시즌·아이템(있으면)은 표 아래에 따로 적음 — 합계는 그대로 맞음
  if (missing.length && totalRow) s1.getCell(totalRow + 2, 2).value = `※ 양식 줄에 없는 항목(합계에는 포함): ${missing.join(", ")}`;

  // ── 행사리스트 시트: 8행 서식을 본떠 투입 바코드를 한 줄씩
  const proto = s2.getRow(8);
  const styles: any[] = [];
  for (let c = 1; c <= 40; c++) styles[c] = JSON.parse(JSON.stringify(proto.getCell(c).style || {}));
  const protoHeight = proto.height;
  type L = { p: any; k: any; yr: string; ss: string };
  const lines: L[] = [];
  for (const p of data.picked || []) {
    const [yy, ss] = String(p.season || "").split(/\s+/);
    for (const k of p.skus || []) if (k.qty > 0) lines.push({ p, k, yr: yy ? `20${yy}` : "", ss: ss || "" });
  }
  lines.sort((a, b) =>
    b.yr.localeCompare(a.yr) || (SEASON_SORT[b.ss] || 0) - (SEASON_SORT[a.ss] || 0) || catIdx(a.p.cat) - catIdx(b.p.cat) ||
    a.p.style.localeCompare(b.p.style) || a.p.color.localeCompare(b.p.color) || sizeIdx(a.k.size) - sizeIdx(b.k.size));
  const seenSty = new Set<string>(), seenCol = new Set<string>();
  let r = 8;
  const tot = { sty: 0, col: 0, sku: 0, avail: 0, qty: 0, base: 0, add: 0, store: 0, amt: 0, tag: 0 };
  lines.forEach((x, i) => {
    const { p, k } = x;
    const S = k.consumer || p.consumer || 0, T = k.price || p.current || 0, U = p.sowPrice || 0;
    const styNew = !seenSty.has(p.style) ? 1 : 0; seenSty.add(p.style);
    const ck = `${p.style}|${p.color}`; const colNew = !seenCol.has(ck) ? 1 : 0; seenCol.add(ck);
    const add = Math.max(0, k.qty - (k.baseQty || 0));
    const vals: Record<number, any> = {
      1: p.style, 2: i + 1, 3: `${x.yr}${x.ss}`, 4: k.barcode || `${p.style}${k.size}${p.color}`, 5: x.yr, 6: x.ss, 7: p.sex || "", 8: p.cat, 9: p.item || p.bok || "",
      11: p.style, 12: p.name, 13: p.color, 14: k.size,
      19: S || null, 20: T || null, 21: U || null, 22: p.slot === "hanger" ? "행거" : "매대",
      23: S ? 1 - U / S : null, 24: S ? U - S : null,
      26: k.avail || 0, 28: k.qty, 29: Math.min(k.qty, k.baseQty || 0), 30: add, 31: k.storeStock || 0,
      33: U * k.qty, 37: p.name, 39: styNew, 40: colNew,
    };
    const row = s2.getRow(r);
    if (protoHeight) row.height = protoHeight;
    for (let c = 1; c <= 40; c++) {
      const cell = row.getCell(c);
      cell.style = JSON.parse(JSON.stringify(styles[c]));
      cell.value = vals[c] ?? null;
    }
    tot.sty += styNew; tot.col += colNew; tot.sku += 1; tot.avail += k.avail || 0; tot.qty += k.qty; tot.base += Math.min(k.qty, k.baseQty || 0);
    tot.add += add; tot.store += k.storeStock || 0; tot.amt += U * k.qty; tot.tag += S * k.qty;
    r++;
  });
  // 6행 합계(양식과 같은 칸)
  const t6: Record<number, any> = { 15: tot.sty, 16: tot.col, 17: tot.sku, 23: tot.tag ? 1 - tot.amt / tot.tag : 0, 26: tot.avail, 28: tot.qty, 29: tot.base, 30: tot.add, 31: tot.store, 33: tot.amt, 39: tot.sty, 40: tot.col };
  for (const [c, v] of Object.entries(t6)) s2.getCell(6, Number(c)).value = v;

  s2.views = [{ state: "frozen", xSplit: 4, ySplit: 7, topLeftCell: "E8", activeCell: "E8" } as any]; // 원본은 R1495에 걸려 있던 틀고정 → 머리글·품번까지 고정
  const out = await wb.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([out], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url; a.download = `요약_물량(${short})_${data.event.start}.xlsx`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
