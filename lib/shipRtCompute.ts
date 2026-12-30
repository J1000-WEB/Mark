import { readMoves } from "@/lib/shipReturn";
// MARK 2026-11-19: 출고·RT 제안기(lib/shipRtEngine.ts) 입력을 MARK 데이터로 채움 — 재고MD님 아티팩트에서 손으로 올리던 파일 대신:
//   매장재고DB(가용재고·누계판매·기간판매) → PIP 매장별 재고 스냅샷(재고·누적판매, 새벽 3:00·9:30) + Daily_Sales_History 최근 7일 판매(어제까지)
//   물류재고DB(가용(오프)·바코드)          → 물류가용재고_스냅샷(ERP ONOFF 재고 직접 조회, 7:00·9:40·13:00)
//   재런칭 매핑                            → MARK_DB 상품_기준표 "재런칭"(신품번→통합/구품번)
//   금일 지시현황                          → MARK_DB RT_지시이력의 오늘 지시분(ERP 이동 지시 현황, 7:05에 받음)
//   설정(등급·매장·예외 등)                → MARK_DB "출고RT_설정"(화면에서 고침, 재고MD님과 같이 씀)
import { ensureSheetExistsById, getDbSheetId, getSheetValuesById, safeReplaceSheetValuesById } from "./googleSheets";
import { readStoreStockSnapshot, readWarehouseStockSnapshot } from "./dataBuilder";
import { readOfflineSalesRows } from "./salesSource";
import { buildRefMaps, readProductRefs } from "./productRefs";
import { readRtOrders } from "./rtOrders";
// 2026-12-08 소천님: 최근 14일 RT로 받은 품번+컬러는 다시 못 보내고, 보낸 건 다시 못 받음
const PINGPONG_DAYS = 14;
import { proposeMarkdowns, DEFAULT_MARKDOWN_RULES } from "./storeMarkdown";
import { DEFAULT_SHIP_RT_CONFIG, runShipRtEngine, type ShipRtConfig, type StoreRequest, type StoreOutRequest, type RecentMove } from "./shipRtEngine";

const CONFIG_SHEET = "출고RT_설정";

const kstDate = (off = 0) => new Date(Date.now() + 9 * 3600 * 1000 + off * 86400000).toISOString().slice(0, 10);
const up = (v: any) => String(v ?? "").trim().toUpperCase();
const normSize = (v: any) => {
  const s = up(v).replace(/\s+/g, "");
  return /^0+[A-Z]/.test(s) ? s.replace(/^0+/, "") : s;
};
export function normStoreKey(name: string) {
  return String(name || "").replace(/^오프라인[_\s-]*/i, "").replace(/점$/g, "").replace(/[\s_\-·.()]/g, "").toLowerCase();
}

export async function readShipRtConfig(): Promise<{ config: ShipRtConfig; savedAt: string | null; savedBy: string }> {
  const dbId = getDbSheetId();
  const rows = (await getSheetValuesById(dbId, CONFIG_SHEET, "A1:C2").catch(() => [] as any[][])) || [];
  const raw = rows[1]?.[0];
  if (!raw) return { config: DEFAULT_SHIP_RT_CONFIG, savedAt: null, savedBy: "" };
  try {
    return { config: { ...DEFAULT_SHIP_RT_CONFIG, ...JSON.parse(String(raw)) }, savedAt: String(rows[1]?.[1] || "") || null, savedBy: String(rows[1]?.[2] || "") };
  } catch {
    return { config: DEFAULT_SHIP_RT_CONFIG, savedAt: null, savedBy: "" };
  }
}

export async function saveShipRtConfig(config: ShipRtConfig, by = "") {
  const dbId = getDbSheetId();
  await ensureSheetExistsById(dbId, CONFIG_SHEET, ["설정JSON", "저장시각", "저장자"]);
  const json = JSON.stringify({ ...DEFAULT_SHIP_RT_CONFIG, ...config });
  if (json.length > 45000) throw new Error("설정이 너무 길어요(4.5만 자 초과).");
  const savedAt = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 16).replace("T", " ");
  await safeReplaceSheetValuesById(dbId, CONFIG_SHEET, [["설정JSON", "저장시각", "저장자"], [json, savedAt, by]]);
  return { savedAt };
}

function dateList(from: string, to: string) {
  const out: string[] = [];
  for (let d = new Date(`${from}T00:00:00Z`); d.toISOString().slice(0, 10) <= to; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
}

export async function computeShipRt(opts: { requests?: StoreRequest[]; outRequests?: StoreOutRequest[]; config?: Partial<ShipRtConfig> } = {}) {
  const t0 = Date.now();
  const saved = await readShipRtConfig();
  const cfg: ShipRtConfig = { ...saved.config, ...(opts.config || {}) };
  const today = kstDate(0);
  const yesterday = kstDate(-1);
  const periodFrom = kstDate(-cfg.periodDays);
  const [pip, wh, flat, refs, orders] = await Promise.all([
    readStoreStockSnapshot({ strict: true }),
    readWarehouseStockSnapshot(),
    // MARK 2026-11-21: Daily_Sales_History 구간 찾기가 가끔 실패("구간을 찾지 못했어요") → PIP 보관 1순위(없는 날짜만 DSH)
    // 2026-12-08: 가격조정 제안(최근 28일 그 매장 판매 0)도 같이 보려고 28일치를 읽고, 기간판매는 그중 periodDays만 씀
    readOfflineSalesRows(dateList(kstDate(-Math.max(cfg.periodDays, 28, (cfg.markdown || DEFAULT_MARKDOWN_RULES).noSaleDays)), yesterday)).then((x) => x.rows),
    readProductRefs().catch(() => [] as any[]),
    // 2026-12-08: 오늘 지시분 차감 + 핑퐁 방지용 최근 14일 RT 이동을 한 번에 읽음
    readRtOrders(kstDate(-PINGPONG_DAYS), today).catch(() => ({ rows: [] as any[], coverFrom: "", coverTo: "" })),
  ]);
  const recentMoves: RecentMove[] = (orders.rows as any[])
    .filter((o) => o.fromCode && o.toCode && Number(o.ordQty || o.doneQty || 0) > 0)
    .map((o) => ({ from: String(o.fromCode), to: String(o.toCode), style: up(o.style), color: up(o.color), date: String(o.date) }));
  const todayOrders = (orders.rows as any[]).filter((o) => o.date === today);

  const storeByKey = new Map(cfg.stores.map((s) => [normStoreKey(s.name), s]));
  const storeByCode = new Map(cfg.stores.map((s) => [String(s.code), s]));
  const unmatched = new Map<string, number>();
  const codeOf = (name: string) => {
    const s = storeByKey.get(normStoreKey(name));
    if (!s) unmatched.set(name, (unmatched.get(name) || 0) + 1);
    return s;
  };

  // 매장×SKU: PIP 재고·누적 + 최근 7일 판매
  const agg = new Map<string, any>();
  const keyOf = (code: string, st: string, c: string, z: string) => `${code}|${st}|${c}|${z}`;
  for (const r of pip.rows as any[]) {
    const s = codeOf(r.storeName);
    if (!s) continue;
    const st = up(r.styleCode), c = up(r.color), z = normSize(r.size);
    if (!st || !c || !z) continue;
    const k = keyOf(s.code, st, c, z);
    const e = agg.get(k) || { storeCode: s.code, storeName: s.name, style: st, color: c, size: z, stock: 0, cum: 0, period: 0 };
    e.stock += Number(r.stock || 0);
    e.cum = Math.max(e.cum, Number(r.cumQty || 0));
    agg.set(k, e);
  }
  const mdSales: { date: string; storeCode: string; style: string; color: string; qty: number }[] = [];
  for (const r of flat as any[]) {
    if (!r.colorCode || !r.size || !r.styleCode) continue;
    {
      const s0 = (r.channelCode && storeByCode.get(String(r.channelCode))) || storeByKey.get(normStoreKey(r.storeName));
      mdSales.push({ date: r.date, storeCode: s0 ? s0.code : "", style: up(r.styleCode), color: up(r.colorCode), qty: Number(r.qty || 0) });
    }
    if (r.date < periodFrom) continue;
    const s = (r.channelCode && storeByCode.get(String(r.channelCode))) || storeByKey.get(normStoreKey(r.storeName));
    if (!s) continue;
    const st = up(r.styleCode), c = up(r.colorCode), z = normSize(r.size);
    const k = keyOf(s.code, st, c, z);
    const e = agg.get(k) || { storeCode: s.code, storeName: s.name, style: st, color: c, size: z, stock: 0, cum: 0, period: 0 };
    e.period += Number(r.qty || 0);
    agg.set(k, e);
  }
  const storeRaw = [...agg.values()];

  const whRaw = (wh.rows as any[]).map((r) => ({ style: up(r.styleCode), color: up(r.color), size: normSize(r.size), availOff: Number(r.offlineStock || 0), barcode: String(r.barcode || "") }));

  const maps = buildRefMaps(refs as any);
  const relaunchNewToOld = new Map<string, string>();
  for (const r of refs as any[]) {
    if (r.kind === "재런칭" && r.value && up(r.value) !== up(r.style)) relaunchNewToOld.set(up(r.style), up(r.value));
  }

  const issuedToday = todayOrders.map((o: any) => ({ fromStore: o.fromCode, style: up(o.style), color: up(o.color), size: normSize(o.size), qty: Number(o.ordQty || 0) }));

  const requests = (opts.requests || [])
    .map((r) => ({ ...r, storeCode: String(r.storeCode).trim(), style: up(r.style), color: up(r.color), size: normSize(r.size), qty: Number(r.qty || 0) }))
    .filter((r) => r.storeCode && r.style && r.qty > 0);

  const outRequests = (opts.outRequests || [])
    .map((r) => ({ storeCode: String(r.storeCode || "").trim(), style: up(r.style), color: up(r.color), size: r.size ? normSize(r.size) : "", qty: Number(r.qty || 0), note: r.note || "" }))
    .filter((r) => r.storeCode && r.style);

  // 2026-12-30 소천님: 판매부진 RT — 매장·스타일·칼라 최근 28일 판매, 최근 28일 출고·14일 RT로 받은 컬러는 부진에서 뺌(새로 들어와 아직 안 팔린 것)
  const from28 = kstDate(-28);
  const colorSales4w = new Map<string, number>();
  for (const m of mdSales) if (m.storeCode && m.date >= from28) colorSales4w.set(`${m.storeCode}|${m.style}|${m.color}`, (colorSales4w.get(`${m.storeCode}|${m.style}|${m.color}`) || 0) + m.qty);
  const slowBlocked = new Set<string>();
  for (const m of recentMoves) slowBlocked.add(`${m.to}|${m.style}|${m.color}`);
  const [ships, rtns] = await Promise.all([readMoves("출고", from28, today).catch(() => null), readMoves("반품", kstDate(-PINGPONG_DAYS), today).catch(() => null)]);
  for (const m of ships?.rows || []) slowBlocked.add(`${String(m.shopCd)}|${up(m.style)}|${up(m.color)}`);
  // 2026-12-30 소천님: 핑퐁 방지에 물류 출고·반품도 — 최근 14일 창고에서 출고받은 매장은 그 품번+컬러를 RT로 안 보내고, 창고로 반품한 매장은 RT로 안 받음
  const pp14 = kstDate(-PINGPONG_DAYS);
  for (const m of ships?.rows || []) if (m.date >= pp14 && m.qty > 0 && m.style) recentMoves.push({ from: "창고", to: String(m.shopCd), style: up(m.style), color: up(m.color), date: m.date, via: "출고" });
  for (const m of rtns?.rows || []) if (m.date >= pp14 && m.style) recentMoves.push({ from: String(m.shopCd), to: "창고", style: up(m.style), color: up(m.color), date: m.date, via: "반품" });
  const colorSalesOk = ships !== null && mdSales.some((m) => m.date >= from28);

  const result = runShipRtEngine({ cfg, storeRaw, colorSales4w: colorSalesOk ? colorSales4w : undefined, slowBlocked, whRaw, issuedToday, storeRequests: requests, storeOutRequests: outRequests, relaunchNewToOld, relaunchSet: maps.relaunch, recentMoves, pingPongDays: PINGPONG_DAYS });

  // 2026-12-08 소천님: RT로 옮기기 비효율적인 매장 잔여상품 → 점포별 가격조정 제안(lib/storeMarkdown.ts)
  const demand = new Set<string>();
  for (const r of result.analysisRows as any[]) if ((r.rtNeed || 0) > 0 || (r.shortage || 0) > 0) demand.add(`${r.style}|${r.color}`);
  const rtOut = new Set<string>();
  for (const k of ["rtUpload", "bonusRtUpload", "relaunchFallbackRtUpload", "requestRtUpload", "requestOutRtUpload"]) {
    for (const l of ((result as any)[k] || []) as any[]) if (l.보낼채널코드) rtOut.add(`${l.보낼채널코드}|${up(l.스타일)}|${up(l.칼라)}`);
  }
  const md = await proposeMarkdowns({
    rules: { ...DEFAULT_MARKDOWN_RULES, ...(cfg.markdown || {}) },
    stores: cfg.stores, storeRaw: storeRaw as any, sales: mdSales, demandStyleColors: demand, rtOutStoreStyleColors: rtOut, refs: refs as any[],
  }).catch((e) => { console.error("가격조정 제안 실패", e); return { rows: [] as any[], skipped: null, rules: null }; });

  return {
    ...result,
    markdownRows: md.rows,
    markdownInfo: { skipped: md.skipped, rules: md.rules },
    // 응답 크기 때문에(전체 8만 줄 ≈ 20MB) 재고분석은 부족·출고·RT가 걸린 줄만, 보충RT 매칭 원본(bonusRt)은 업로드 양식만 보냄
    analysisRows: result.analysisRows.filter((r) => r.shortage > 0 || r.shipQty > 0 || r.rtNeed > 0).slice(0, 15000),
    bonusRt: undefined,
    analysisTotal: result.analysisRows.length,
    inputs: {
      today,
      period: `${periodFrom}~${yesterday}`,
      pip: { uploadedAt: (pip as any).meta?.uploadedAt || null, rows: pip.rows.length },
      warehouse: { uploadedAt: (wh as any).meta?.uploadedAt || null, rows: wh.rows.length, source: (wh as any).meta?.fileName || "" },
      issuedToday: { lines: issuedToday.length, qty: issuedToday.reduce((a, r) => a + r.qty, 0), coverTo: orders.coverTo },
      relaunchPairs: relaunchNewToOld.size,
      storeSkuRows: storeRaw.length,
      unmatchedStores: [...unmatched.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20).map(([name, n]) => `${name}(${n})`),
    },
    config: cfg,
    configSavedAt: saved.savedAt,
    computeMs: Date.now() - t0,
  };
}
