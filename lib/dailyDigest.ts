// MARK 2026-11-27 소천님: 알림은 메일 대신 카카오톡으로, 그때그때가 아니라 매일 아침 한 번에(처음 9:20 → 같은 날 7:50으로 옮김, /api/kakao/digest 크론).
// - 낮·밤에 생긴 알림(sendEmailAlert)은 MARK_DB "알림_대기"에 쌓아 두기만 함
// - 9:20 크론(sales-summary-drive-import slot 0920) 끝에 sendDailyDigest(): 어제 매출 · 인샵 업로드 검증 · 용인/무신사 반영 · 쌓인 알림을
//   카톡 "나와의 채팅"으로(카톡 텍스트 한 통 200자 → 줄 단위로 나눠 여러 통). 보낸 알림은 D열에 보낸 시각 기록.
import { getDbSheetId, ensureSheetExistsById, getSheetValuesById, appendValuesById, getSheetsClient } from "@/lib/googleSheets";

const TAB = "알림_대기";
const HEADER = ["생긴시각", "제목", "내용", "보낸시각"];
const kstStamp = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().replace("T", " ").slice(0, 19);
const kstDay = (offset = 0) => new Date(Date.now() + 9 * 3600 * 1000 + offset * 86400000).toISOString().slice(0, 10);
const plain = (html: string) =>
  html.replace(/<(br|\/p|\/tr|\/li)[^>]*>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*/g, "\n").trim();
const man = (n: number) => `${Math.round(n / 10000).toLocaleString("ko-KR")}만`;
const DOW = ["일", "월", "화", "수", "목", "금", "토"];

export async function queueAlert(subject: string, html: string) {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, TAB, HEADER);
  await appendValuesById(id, `'${TAB}'!A:D`, [[kstStamp(), subject, plain(html).slice(0, 2000), ""]]);
  return { ok: true, queued: true };
}

/** 줄들을 200자 안쪽 메시지 여러 개로 */
export function chunk(lines: string[], max = 195) {
  const out: string[] = [];
  let cur = "";
  for (const l of lines) {
    const line = l.length > max ? l.slice(0, max - 1) + "…" : l;
    if (cur && cur.length + 1 + line.length > max) {
      out.push(cur);
      cur = line;
    } else cur = cur ? `${cur}\n${line}` : line;
  }
  if (cur) out.push(cur);
  return out;
}

export async function sendDailyDigest(check?: any, opts: { dryRun?: boolean } = {}) {
  const { sendKakaoMemo } = await import("@/lib/kakao");
  const lines: string[] = [];
  const today = kstDay(0);
  const y = kstDay(-1);
  const dw = (d: string) => DOW[new Date(`${d}T00:00:00Z`).getUTCDay()];
  lines.push(`[MARK] ${Number(today.slice(5, 7))}/${Number(today.slice(8))}(${dw(today)}) 아침 알림`);

  // ① 어제 오프라인 매출(매출탭 화이트리스트) vs 전주 같은 요일
  try {
    const { readSalesSummaryRowsForReports } = await import("@/lib/dataBuilder");
    const rows = await readSalesSummaryRowsForReports();
    const norm = (d: string) => String(d || "").replace(/\D/g, "").slice(0, 8);
    const ys = norm(y), ps = norm(kstDay(-8));
    let a = 0, p = 0;
    for (const r of rows as any[]) {
      const d = norm(r.date);
      if (d === ys) a += Number(r.amount || 0);
      else if (d === ps) p += Number(r.amount || 0);
    }
    lines.push(`① 어제(${Number(y.slice(5, 7))}/${Number(y.slice(8))} ${dw(y)}) 매출 ${man(a)}${p ? ` · 전주 동요일 ${a >= p ? "+" : ""}${Math.round((a / p - 1) * 100)}%` : ""}`);
  } catch {
    lines.push("① 어제 매출: 못 읽음");
  }

  // ② 인샵 업로드 검증(가장 최근 매출일)
  try {
    const { readLatestVerify } = await import("@/lib/inshopVerify");
    const items = await readLatestVerify(1);
    if (!items.length) lines.push("② 인샵 업로드: 검증 기록 없음");
    else {
      const bad = items.filter((x: any) => x.status !== "일치");
      const d = String(items[0].date).replace(/\D/g, "");
      const md = `${Number(d.slice(4, 6))}/${Number(d.slice(6, 8))}`;
      // 2026-12-16: 새벽 조회가 아예 실패하면 그 채널은 검증 목록에서 빠져 "모두 일치"로 보였음(12/15 롯데면세) → 매일 있어야 할 채널이 없으면 문제로
      const EXPECTED: [string, string][] = [["42005", "용인"], ["81026", "한컬렉션"], ["81028", "롯데면세"], ["91003", "신라면세"]];
      const absent = EXPECTED.filter(([code]) => !items.some((x: any) => String(x.channel) === code)).map(([, nm]) => nm);
      if (!bad.length && !absent.length) lines.push(`② 인샵 업로드(${md}) ✅ ${items.length}건 모두 일치`);
      else {
        lines.push(`② 인샵 업로드(${md}) ⚠ 확인필요 ${bad.length + absent.length}건${absent.length ? ` — ${absent.join("·")} 검증 기록 없음(새벽 조회 실패?)` : ""}`);
        for (const b of bad.slice(0, 6)) lines.push(`· ${b.name}(${b.channel}) ${b.status}`);
      }
    }
  } catch {
    lines.push("② 인샵 업로드: 못 읽음");
  }

  // ③ 용인·무신사 매출 반영(새벽 4:00 매출탭 갱신 결과 — 무신사는 전날 밤에 올림)
  if (check) {
    // 2026-12-16 소천님: 롯데면세·신라면세도 같이 확인
    const c: any = check;
    const miss = [!check.yonginOk ? "용인" : "", !check.musinsaOk && !check.musinsaSkipped ? "무신사" : "", c.lotteOk === false ? "롯데면세" : "", c.shillaOk === false ? "신라면세" : ""].filter(Boolean);
    lines.push(miss.length ? `③ 매출탭 ⚠ ${miss.join("·")} ${check.checkDate || ""} 매출 없음 — ERP 확인` : "③ 매출탭 ✅ 용인·무신사·롯데면세·신라면세 반영됨");
  }

  // ④ PIP(스타일별 채널별) 새벽 업로드 — 시트 기준일자·줄 수 + 보관 시트에 어제가 저장됐는지 (2026-11-28 소천님)
  try {
    const { getDailySourceSheetId, getSpreadsheetTitlesById } = await import("@/lib/googleSheets");
    const { pickDailySheetTitle } = await import("@/lib/dailySales");
    const sid = getDailySourceSheetId();
    const title = pickDailySheetTitle(await getSpreadsheetTitlesById(sid));
    const ab = title ? ((await getSheetValuesById(sid, title, "A:B")) || []) : [];
    const dataRows = ab.slice(3).filter((r) => String(r?.[1] ?? "").trim());
    const base = String(dataRows[0]?.[1] ?? "").replace(/\D/g, "").slice(0, 8);
    const baseIso = base.length === 8 ? `${base.slice(0, 4)}-${base.slice(4, 6)}-${base.slice(6, 8)}` : "";
    let archived = false;
    try { archived = (await (await import("@/lib/pipArchive")).archivedSalesDates()).includes(y); } catch {}
    const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
    if (!title || !dataRows.length) lines.push("④ PIP ⚠ 시트를 못 읽었어요 — 새벽 업로드 확인");
    else if (baseIso && baseIso < y) lines.push(`④ PIP ⚠ 기준일 ${md(baseIso)} (어제 ${md(y)} 아님) · ${dataRows.length.toLocaleString("ko-KR")}줄`);
    else lines.push(`④ PIP ✅ ${baseIso ? md(baseIso) : "?"} 기준 ${dataRows.length.toLocaleString("ko-KR")}줄 · 보관 ${archived ? "✅" : "⚠ 어제 없음"}`);
  } catch {
    lines.push("④ PIP: 못 읽음");
  }

  // ⑤ 물류 가용재고(ERP ONOFF 7:00) · 보관 시트 재고(재고_일별, 어제) (2026-11-28 소천님)
  try {
    const parts: string[] = [];
    const { getWarehouseStockSnapshotMeta } = await import("@/lib/dataBuilder");
    const meta: any = await getWarehouseStockSnapshotMeta().catch(() => null);
    const at = String(meta?.uploadedAt || "");
    const atDay = at.replace(/[./]/g, "-").slice(0, 10);
    const rc = Number(meta?.rowCount || 0);
    if (!at) parts.push("물류가용 ⚠ 기록 없음");
    else if (atDay === today) parts.push(`물류가용 ✅ ${at.slice(11, 16)} ${rc ? `${rc.toLocaleString("ko-KR")}줄` : ""}`.trim());
    else parts.push(`물류가용 ⚠ 마지막 ${at.slice(5, 16)}`);
    const { archivedStockHasDate } = await import("@/lib/pipArchive");
    const has = await archivedStockHasDate(y).catch(() => null);
    parts.push(has == null ? "보관재고 못 읽음" : has ? "보관재고 ✅" : "보관재고 ⚠ 어제 없음");
    lines.push(`⑤ ${parts.join(" · ")}`);
  } catch {
    lines.push("⑤ 물류가용·보관재고: 못 읽음");
  }

  // ⑥ 밤사이 쌓인 다른 알림
  const id = getDbSheetId();
  await ensureSheetExistsById(id, TAB, HEADER);
  const raw = await getSheetValuesById(id, TAB, "A:D").catch(() => [] as any[][]);
  const pending: { row: number; subject: string }[] = [];
  (raw || []).forEach((r, i) => {
    if (i === 0 || !r?.[1] || String(r?.[3] || "")) return;
    pending.push({ row: i + 1, subject: String(r[1]) });
  });
  // 인샵 검증·용인/무신사 알림은 ②③에 이미 들어 있으니 ⑥에선 뺌
  const others = [...new Set(pending.map((p) => p.subject).filter((s) => !/인샵 매출 업로드 확인필요|업데이트 확인필요/.test(s)))];
  if (others.length) {
    lines.push(`⑥ 그 외 알림 ${others.length}건`);
    for (const s of others.slice(0, 8)) lines.push(`· ${s.replace(/^\[MARK\]\s*/, "")}`);
  } else lines.push("⑥ 그 외 알림 없음");

  // 2026-12-16 소천님: 카톡은 글자색이 안 돼서 문제 줄이 안 보였음(12/15 무신사 누락) → 문제 줄은 🔴로 시작·⚠는 🚨로,
  // 제목 바로 밑에 "🚨 확인필요 N건" 요약을 올림. 다 정상이면 "✅ 전부 정상".
  const isBad = (l: string) => /⚠|못 읽음|못 읽었/.test(l);
  const marked = lines.map((l, i) => (i > 0 && isBad(l) ? `🔴 ${l.replace(/⚠\s?/g, "🚨 ")}` : l));
  const badItems = lines.slice(1).filter(isBad).map((l) => l.replace(/^[①-⑩]\s*/, "").replace(/⚠\s?/g, "").split(" — ")[0].trim());
  marked.splice(1, 0, badItems.length ? `🚨🚨 확인필요 ${badItems.length}건 🚨🚨\n${badItems.map((b) => `👉 ${b}`).join("\n")}\n──────` : "✅ 전부 정상");
  const msgs = chunk(marked.join("\n").split("\n"));
  if (opts.dryRun) return { ok: true, dryRun: true, messages: msgs, results: [] as any[] };
  const results = [];
  for (const m of msgs) results.push(await sendKakaoMemo(m, undefined, { button: false })); // 점검은 눌러서 할 게 없어 버튼 없음
  const ok = results.every((r) => r.ok);
  // 2026-12-07: 받는 사람 중 "아침 점검"을 고른 사람에게도(기본은 안 받음)
  {
    const { sendToRecipients } = await import("@/lib/kakaoRecipients");
    for (const m of msgs) await sendToRecipients("digest", m, undefined, { button: false }).catch(() => []);
  }
  // 2026-12-21: 텔레그램("digest"를 받는 대화방) — 글 한 통(길이 제한 넉넉), 하루 한 번
  try {
    const { telegramReady, sendTgAll } = await import("@/lib/telegram");
    const { alreadySent, logSent } = await import("@/lib/salesReview");
    const day = kstStamp().slice(0, 10);
    if (telegramReady() && !(await alreadySent("digest-telegram", day).catch(() => false))) {
      const t = await sendTgAll("digest", marked.join("\n"));
      if (t.length) await logSent("digest-telegram", day, t.every((x) => x.ok), t.map((x) => `${x.name} ${x.ok ? "ok" : x.error}`).join(" | "));
    }
  } catch {}
  // 2026-11-30: 점검 알림도 카톡리뷰_로그에 남김(실패 이유 포함)
  {
    const { logSent } = await import("@/lib/salesReview");
    const note = results.map((r: any, i) => (r.ok ? (r.retried ? `${i + 1}: 재시도 후 성공 ${r.retried.join(" | ")}` : "") : `${i + 1}: ${r.error || ""} ${(r.tries || []).join(" | ")}`)).filter(Boolean).join(" / ");
    await logSent("digest", kstStamp().slice(0, 10), ok, note).catch(() => {});
  }
  if (ok && pending.length) {
    const sheets = await getSheetsClient();
    const stamp = kstStamp();
    await sheets.spreadsheets.values.batchUpdate({
      spreadsheetId: id,
      requestBody: { valueInputOption: "RAW", data: pending.map((p) => ({ range: `'${TAB}'!D${p.row}`, values: [[stamp]] })) },
    });
  }
  return { ok, messages: msgs, results };
}
