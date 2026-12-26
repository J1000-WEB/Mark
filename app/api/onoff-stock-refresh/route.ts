import { NextResponse } from "next/server";
import { getDbSheetId, ensureSheetExistsById, getSheetValuesById, safeReplaceSheetValuesById } from "@/lib/googleSheets";
import { getWarehouseStockSnapshotMeta } from "@/lib/dataBuilder";

export const dynamic = "force-dynamic";
export const revalidate = 0;

// MARK 2026-12-26 소천님: 재고MD님이 ERP로 출고·RT를 낸 직후엔 창고 가용이 30분 주기 갱신 전이라 안 맞음 →
// 출고·RT 화면 "물류재고 지금 갱신" 버튼 = 요청 한 줄을 MARK_DB `물류재고_갱신요청`에 남기면,
// PC erp-agent(schedule-style-channel-upload.js)가 15초마다 보다가 fetch-onoff-stock.js(+RT 지시이력)를 바로 돌림.
//  GET            = 요청 상태 + 물류가용재고 마지막 갱신 시각
//  GET ?pending=1 = PC용(대기 중인 요청만)
//  POST {request:true} = 화면 요청 / POST {status:"처리중"|"완료"|"실패", result} = PC가 결과 기록
const TAB = "물류재고_갱신요청";
const HEAD = ["요청시각", "상태", "처리시작", "처리끝", "결과"];
const nowKst = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 19).replace("T", " ");

async function readReq() {
  const id = getDbSheetId();
  await ensureSheetExistsById(id, TAB, HEAD);
  const r = (((await getSheetValuesById(id, TAB, "A2:E2").catch(() => [])) || [])[0] || []) as any[];
  return { id, req: { requestedAt: String(r[0] || ""), status: String(r[1] || ""), startedAt: String(r[2] || ""), doneAt: String(r[3] || ""), result: String(r[4] || "") } };
}
async function writeReq(id: string, req: any) {
  await safeReplaceSheetValuesById(id, TAB, [HEAD, [req.requestedAt, req.status, req.startedAt, req.doneAt, req.result]]);
}

export async function GET(req: Request) {
  try {
    const sp = new URL(req.url).searchParams;
    const { req: r } = await readReq();
    if (sp.get("pending")) return NextResponse.json({ ok: true, pending: r.status === "대기", req: r }, { headers: { "Cache-Control": "no-store" } });
    const meta = await getWarehouseStockSnapshotMeta().catch(() => null);
    return NextResponse.json({ ok: true, req: r, warehouse: meta }, { headers: { "Cache-Control": "no-store" } });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const b = await req.json().catch(() => ({}));
    const { id, req: cur } = await readReq();
    if (b.request) {
      // 이미 대기·처리중이고 3분 안 지났으면 새로 안 만듦(여러 번 눌러도 한 번만)
      const age = cur.requestedAt ? (Date.parse(cur.requestedAt.replace(" ", "T") + "+09:00") ? Date.now() - Date.parse(cur.requestedAt.replace(" ", "T") + "+09:00") : 1e9) : 1e9;
      if ((cur.status === "대기" || cur.status === "처리중") && age < 3 * 60 * 1000) return NextResponse.json({ ok: true, req: cur, already: true });
      const next = { requestedAt: nowKst(), status: "대기", startedAt: "", doneAt: "", result: "" };
      await writeReq(id, next);
      return NextResponse.json({ ok: true, req: next });
    }
    if (b.status) {
      const next = { ...cur, status: String(b.status) };
      if (b.status === "처리중") next.startedAt = nowKst();
      else next.doneAt = nowKst();
      if (b.result != null) next.result = String(b.result).slice(0, 300);
      await writeReq(id, next);
      return NextResponse.json({ ok: true, req: next });
    }
    return NextResponse.json({ ok: false, error: "request 또는 status가 필요해요" }, { status: 400 });
  } catch (e: any) {
    return NextResponse.json({ ok: false, error: e?.message || String(e) }, { status: 500 });
  }
}
