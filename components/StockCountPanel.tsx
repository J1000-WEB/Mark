"use client";
// 2026-12-15 소천님: 재고CTRL "재고조사(임시)" — 업로드 탭(취합결과 → ERP 재고실사 업로드 양식 엑셀) / 결과 탭(나중에)
import { useMemo, useState } from "react";

type Line = {
  barcode: string; qty: number; style: string; color: string; size: string; name: string; colorName: string;
  order: string; status: "ok" | "guess" | "unknown"; note: string;
};

const ST: Record<string, [string, string]> = {
  ok: ["확인됨", "bg-emerald-50 text-emerald-700"],
  guess: ["확인필요", "bg-amber-50 text-amber-700"],
  unknown: ["상품정보 없음", "bg-rose-50 text-rose-700"],
};

export default function StockCountPanel() {
  const [tab, setTab] = useState<"upload" | "result">("upload");
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        {([["upload", "업로드"], ["result", "결과"]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`rounded-full px-4 py-1.5 text-sm font-black ${tab === k ? "bg-slate-900 text-white" : "bg-white text-slate-600 border border-slate-200"}`}>{l}</button>
        ))}
      </div>
      {tab === "upload" ? <UploadTab /> : (
        <div className="rounded-3xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm font-bold text-slate-400">결과 탭은 준비 중이에요.</div>
      )}
    </div>
  );
}

function UploadTab() {
  const [fileName, setFileName] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [filter, setFilter] = useState<"all" | "check" | "swapped">("check");
  const [memo, setMemo] = useState("");

  const onFile = async (f: File) => {
    setErr(""); setLines([]); setSummary(null); setBusy(true); setFileName(f.name);
    try {
      const XLSX = await import("xlsx");
      const wb = XLSX.read(await f.arrayBuffer(), { type: "array" });
      const items = readItems(XLSX, wb);
      if (!items.list.length) throw new Error("바코드·수량 머리글이 있는 시트를 못 찾았어요");
      setSource(items.source);
      const r = await fetch("/api/stock-count", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ items: items.list }) }).then((x) => x.json());
      if (!r.ok) throw new Error(r.error || "변환 실패");
      setLines(r.lines); setSummary(r.summary);
      setFilter(r.summary.guess + r.summary.unknown > 0 ? "check" : "all");
    } catch (e: any) {
      setErr(e?.message || String(e));
    } finally {
      setBusy(false);
    }
  };

  const edit = (i: number, k: "style" | "color" | "size", v: string) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, [k]: v.trim().toUpperCase(), status: "ok", note: l.note ? `${l.note} → 직접 고침` : "직접 고침" } : l)));

  const shown = useMemo(() => lines.map((l, i) => ({ l, i })).filter(({ l }) =>
    filter === "all" ? true : filter === "check" ? l.status !== "ok" || /직접/.test(l.note) : l.order === "사이즈+칼라"), [lines, filter]);
  const totalQty = lines.reduce((s, l) => s + l.qty, 0);
  const pending = lines.filter((l) => l.status !== "ok").length;

  const download = async () => {
    if (pending && !confirm(`확인 안 된 줄이 ${pending}개 있어요. 그대로 엑셀로 받을까요?`)) return;
    const ExcelJS = (await import("exceljs")).default;
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Sample");
    ws.columns = [{ width: 14 }, { width: 8 }, { width: 8 }, { width: 8 }, { width: 20 }];
    ws.addRow(["스타일", "칼라", "사이즈", "수량", "비고"]);
    for (const l of lines) {
      if (!l.style || !l.qty) continue;
      const row = ws.addRow([l.style, l.color, l.size, l.qty, memo]);
      [1, 2, 3, 5].forEach((c) => (row.getCell(c).numFmt = "@")); // 텍스트(앞자리 0 사이즈 보존)
    }
    const buf = await wb.xlsx.writeBuffer();
    const url = URL.createObjectURL(new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `재고실사_업로드_${fileName.replace(/\.xlsx?$/i, "").replace(/_?취합결과/, "") || "업로드"}.xlsx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
        <p className="text-sm font-black text-slate-900">재고실사 취합결과 → ERP 재고실사 업로드 양식</p>
        <p className="mt-1 text-xs font-semibold text-slate-500">
          취합결과 엑셀(“실사리스트” 시트 바코드·조사수량, 없으면 “스캔원본”을 바코드별로 합침)을 올리면 상품정보로 스타일·칼라·사이즈를 나눠요.
          구품번처럼 바코드가 [사이즈][칼라] 순서인 것도 상품정보에 있는 조합으로 맞춰 올바르게 나눕니다.
        </p>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <label className="cursor-pointer rounded-xl bg-slate-900 px-4 py-2 text-sm font-black text-white">
            {busy ? "변환 중..." : "📂 취합결과 파일 올리기"}
            <input type="file" accept=".xlsx,.xls" className="hidden" disabled={busy} onChange={(e) => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ""; }} />
          </label>
          {fileName && <span className="text-xs font-bold text-slate-500">{fileName}{source ? ` · ${source}` : ""}</span>}
        </div>
        {err && <p className="mt-2 text-sm font-bold text-rose-600">{err}</p>}
      </div>

      {summary && (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            <Box t="바코드" v={`${summary.barcodes.toLocaleString()}개`} />
            <Box t="수량" v={`${totalQty.toLocaleString()}장`} />
            <Box t="확인됨" v={`${lines.filter((l) => l.status === "ok").length}개`} tone="text-emerald-700" />
            <Box t="확인필요 · 상품정보 없음" v={`${pending}개`} tone={pending ? "text-rose-600" : "text-slate-400"} />
            <Box t="사이즈·칼라 순서 바꿈(구품번)" v={`${summary.swapped}개`} tone="text-indigo-700" />
          </div>

          <div className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              {([["check", `확인필요 ${lines.filter((l) => l.status !== "ok" || /직접/.test(l.note)).length}`], ["swapped", `순서 바꾼 구품번 ${summary.swapped}`], ["all", `전체 ${lines.length}`]] as const).map(([k, l]) => (
                <button key={k} onClick={() => setFilter(k)} className={`rounded-full px-3 py-1 text-xs font-black ${filter === k ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"}`}>{l}</button>
              ))}
              <div className="ml-auto flex items-center gap-2">
                <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="비고(모든 줄, 선택)" className="w-44 rounded-lg border border-slate-200 px-2 py-1 text-xs" />
                <button onClick={download} className="rounded-xl bg-emerald-600 px-4 py-2 text-sm font-black text-white">⬇ 업로드 양식 엑셀</button>
              </div>
            </div>
            <p className="mt-2 text-[11px] font-semibold text-slate-400">확인필요 줄은 스타일·칼라·사이즈 칸을 눌러 직접 고칠 수 있어요(고치면 확인됨으로 바뀜).</p>
            <div className="mt-3 max-h-[60vh] overflow-auto">
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-slate-50 text-slate-500">
                  <tr>{["상태", "바코드", "스타일", "칼라", "사이즈", "수량", "상품명", "칼라명", "바코드 순서", "메모"].map((h) => <th key={h} className="px-2 py-2 text-left font-black">{h}</th>)}</tr>
                </thead>
                <tbody>
                  {shown.slice(0, 2000).map(({ l, i }) => (
                    <tr key={l.barcode} className="border-t border-slate-100">
                      <td className="px-2 py-1"><span className={`rounded px-1.5 py-0.5 text-[10px] font-black ${ST[l.status][1]}`}>{ST[l.status][0]}</span></td>
                      <td className="px-2 py-1 font-mono">{l.barcode}</td>
                      {(["style", "color", "size"] as const).map((k) => (
                        <td key={k} className="px-1 py-1">
                          <input value={l[k]} onChange={(e) => edit(i, k, e.target.value)} className={`w-full rounded border px-1 py-0.5 font-mono ${l.status === "ok" ? "border-transparent bg-transparent" : "border-amber-300 bg-amber-50"}`} style={{ minWidth: k === "style" ? 96 : 44 }} />
                        </td>
                      ))}
                      <td className="px-2 py-1 text-right font-black">{l.qty}</td>
                      <td className="px-2 py-1">{l.name}</td>
                      <td className="px-2 py-1">{l.colorName}</td>
                      <td className="px-2 py-1">{l.order === "사이즈+칼라" ? <span className="font-bold text-indigo-700">사이즈+칼라</span> : l.order}</td>
                      <td className="px-2 py-1 text-slate-500">{l.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!shown.length && <p className="py-6 text-center text-xs font-bold text-slate-400">해당하는 줄이 없어요.</p>}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Box({ t, v, tone = "text-slate-900" }: { t: string; v: string; tone?: string }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      <p className="text-[11px] font-bold text-slate-500">{t}</p>
      <p className={`mt-1 text-lg font-black ${tone}`}>{v}</p>
    </div>
  );
}

// 시트에서 바코드·수량 찾기: "실사리스트"(바코드·조사수량) 우선, 없으면 바코드·수량 머리글이 있는 시트를 바코드별로 합침
function readItems(XLSX: any, wb: any): { list: [string, number][]; source: string } {
  const names: string[] = [...wb.SheetNames].sort((a: string, b: string) => (/실사리스트/.test(b) ? 1 : 0) - (/실사리스트/.test(a) ? 1 : 0));
  for (const n of names) {
    const rows: any[][] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: "" });
    for (let h = 0; h < Math.min(rows.length, 15); h++) {
      const hdr = (rows[h] || []).map((x: any) => String(x).replace(/\s/g, ""));
      const bi = hdr.findIndex((x: string) => x === "바코드");
      let qi = hdr.findIndex((x: string) => x === "조사수량");
      if (qi < 0) qi = hdr.findIndex((x: string) => x === "수량");
      if (bi < 0 || qi < 0) continue;
      const m = new Map<string, number>();
      for (const r of rows.slice(h + 1)) {
        const bc = String(r[bi] ?? "").trim().toUpperCase();
        if (!bc || /합계/.test(bc)) continue;
        m.set(bc, (m.get(bc) || 0) + (Number(r[qi]) || 0));
      }
      if (m.size) return { list: [...m.entries()], source: `"${n}" 시트` };
    }
  }
  return { list: [], source: "" };
}
