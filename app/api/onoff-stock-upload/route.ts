import { NextResponse } from "next/server";
import { saveWarehouseStockSnapshot, saveOnlineTransferStockSnapshot, getWarehouseStockSnapshotMeta, getOnlineTransferStockSnapshotMeta } from "@/lib/dataBuilder";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 120;

// MARK 2026-11-19: ERP "ONOFF 재고현황"(FSDSSR0140, /fs/dssr/Dssr0140.do) 직접 조회 결과 받기.
// PC erp-agent의 fetch-onoff-stock.js가 매일 자동으로 조회해서 SKU별로 합친 값을 보내면,
// 예전에 손으로 엑셀을 올려야 갱신되던 두 스냅샷을 한 번에 갱신합니다.
//   - 물류가용재고_스냅샷(스타일·칼라·사이즈·가용(오프)·바코드) → 판매분 배분, SKU RT, 라운딩 재고 점검의 창고 가용
//   - 온라인이관_재고_스냅샷(스타일·스타일명·칼라·칼라명·사이즈·가용(온)·가용(오프)) → 온라인 이관 요청
// body: { rows: [[스타일,스타일명,칼라,칼라명,사이즈,바코드,재고,할당,가용(온),가용(오프),가용(합계)], ...], source }

export async function GET() {
  try {
    const [warehouse, online] = await Promise.all([getWarehouseStockSnapshotMeta(), getOnlineTransferStockSnapshotMeta()]);
    return NextResponse.json({ ok: true, warehouse, online }, { headers: { "Cache-Control": "no-store, max-age=0" } });
  } catch (error: any) {
    return NextResponse.json({ ok: false, error: error?.message || "조회 실패" }, { status: 500 });
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const rows: any[][] = Array.isArray(body?.rows) ? body.rows : [];
    const source = typeof body?.source === "string" ? body.source : "ERP 직접조회";
    if (rows.length < 1000) {
      // 평소 1만 행 이상 — 너무 적으면 조회가 잘못된 것으로 보고 기존 스냅샷을 지키기 위해 저장하지 않음
      return NextResponse.json({ ok: false, error: `행 수가 너무 적어요(${rows.length}행) — 저장하지 않았습니다.` }, { status: 400 });
    }
    const t = (v: any) => (v == null ? "" : String(v).trim());
    const n = (v: any) => {
      const x = Number(v);
      return Number.isFinite(x) ? x : 0;
    };
    // 2026-12-07 소천님: ERP 물류 가용이 온·오프로 나뉘어 있다가(같은 재고를 두 칸에 똑같이 보여줌) 오늘 오후부터 하나로 합쳐짐 →
    // 가용(오프)는 0, 가용(온)=가용(합계)로 옴. 이제 "창고 가용" = 합친 가용(합계)로 봄 — 가용(오프) 칸이 전부 0이면 가용(합계)를 가용(오프) 자리에 넣어 저장
    // (출고·RT·VMD·SOW·입고 알림 등 읽는 쪽은 그대로 가용(오프) 칸을 읽음). 재고는 있는데 합계까지 0이면 ERP 이상으로 보고 저장 안 함.
    {
      const s = (i: number) => rows.reduce((a, r) => a + n(r[i]), 0);
      const stockSum = s(6), onSum = s(8), offSum = s(9), totSum = s(10);
      if (stockSum > 10000 && totSum <= 0 && offSum <= 0) {
        const msg = `재고 ${stockSum.toLocaleString("ko-KR")} · 가용(온) ${onSum.toLocaleString("ko-KR")} · 가용(오프) ${offSum.toLocaleString("ko-KR")} · 가용(합계) 0 — 저장 안 함(이전 값 유지)`;
        await import("@/lib/alerts").then((m) => m.sendEmailAlert("[MARK] ERP 물류 가용재고 이상(저장 안 함)", msg)).catch(() => {});
        return NextResponse.json({ ok: false, error: msg }, { status: 400 });
      }
      // MARK 2026-12-21: 12/16 오후부터 가용(오프)가 전부 0이 아니라 일부 SKU만 조금(합 937장, 합계 54만) 들어와서 위 조건이 안 걸림
      //   → 창고 가용이 거의 0으로 저장돼 출고·RT·SOW 계획 후보가 확 줄었음. 가용(오프) 합이 가용(합계)의 5% 미만이면 통합된 것으로 보고 합계를 씀.
      if (totSum > 0 && offSum < totSum * 0.05) for (const r of rows) r[9] = n(r[10]);
    }
    const warehouseRows = rows.map((r) => [t(r[0]), t(r[2]), t(r[4]), n(r[9]), t(r[5])]);
    const onlineRows = rows.map((r) => ({
      styleCode: t(r[0]),
      productName: t(r[1]),
      colorCode: t(r[2]),
      colorName: t(r[3]),
      size: t(r[4]),
      stockOnline: n(r[8]),
      stockOffline: n(r[9]),
    }));
    const warehouse = await saveWarehouseStockSnapshot(warehouseRows, source);
    // 2026-12-08 소천님: 온·오프 통합 + 온라인 이관요청 탭 뺌 → 30분마다 받으면서 온라인이관 시트는 안 씀(가볍게). 다시 쓰려면 body.withOnline=true
    const online = body?.withOnline ? await saveOnlineTransferStockSnapshot(onlineRows, source) : { skipped: true };
    const sum = (i: number) => rows.reduce((a, r) => a + n(r[i]), 0);
    return NextResponse.json({
      ok: true,
      rows: rows.length,
      totals: { stock: sum(6), assigned: sum(7), availOnline: sum(8), availOffline: sum(9), availTotal: sum(10) },
      warehouse,
      online,
    });
  } catch (error: any) {
    console.error("onoff-stock-upload failed:", error);
    return NextResponse.json({ ok: false, error: error?.message || "온오프 재고 저장 실패" }, { status: 500 });
  }
}
