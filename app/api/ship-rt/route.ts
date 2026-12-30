import { NextResponse } from "next/server";
import { computeShipRt, readShipRtConfig, saveShipRtConfig } from "@/lib/shipRtCompute";
import { saveMarkdowns, markdownPerformance } from "@/lib/storeMarkdown";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 300;

// MARK 2026-11-19: 재고CTRL 출고·RT 제안기(재고MD님 아티팩트 로직, lib/shipRtEngine.ts)
// GET                       → 저장된 설정
// POST {action:"config", config, by} → 설정 저장(MARK_DB 출고RT_설정)
// POST {action:"run", requests:[{storeCode,style,color,size,qty,note}], config?} → 계산(설정은 저장값 + 이번만 바꾼 값)
// 2026-12-08: GET ?markdownPerf=1[&from=&to=] → 점포 가격조정 성과(조정 뒤 14일 판매), POST {action:"markdownSave", rows} → 점포가격조정_이력에 기록
export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    // 2026-12-22: 제안 vs ERP 실적(출고현황·이동지시) 대조
    if (sp.get("exec")) {
      const { shipRtExecution } = await import("@/lib/shipRtExec");
      return NextResponse.json(await shipRtExecution(Number(sp.get("days") || 7), Number(sp.get("lag") || 2)), { headers: { "Cache-Control": "no-store" } });
    }
    if (sp.get("markdownPerf")) {
      const r = await markdownPerformance({ from: sp.get("from") || undefined, to: sp.get("to") || undefined });
      return NextResponse.json({ ok: true, ...r }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ ok: true, ...(await readShipRtConfig()) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || "설정 조회 실패" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    if (body?.action === "markdownSave") {
      const r = await saveMarkdowns(Array.isArray(body.rows) ? body.rows : [], body.date || undefined);
      return NextResponse.json({ ok: true, ...r });
    }
    if (body?.action === "config") {
      const r = await saveShipRtConfig(body.config || {}, String(body.by || ""));
      return NextResponse.json({ ok: true, ...r });
    }
    const result = await computeShipRt({ requests: Array.isArray(body?.requests) ? body.requests : [], outRequests: Array.isArray(body?.outRequests) ? body.outRequests : [], config: body?.config || undefined });
    // 2026-12-22: 그날 제안을 저장(나중에 ERP 실적과 대조) — 실패해도 계산 결과는 그대로
    if (!body?.noSave) await (await import("@/lib/shipRtExec")).saveShipRtSuggestion(result).catch((e: any) => console.error("제안 저장 실패", e));
    return NextResponse.json({ ok: true, ...result });
  } catch (e: any) {
    console.error("ship-rt failed:", e);
    return NextResponse.json({ ok: false, error: e?.message || "계산 실패" }, { status: 500 });
  }
}
