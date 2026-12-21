"use client";

// MARK 2026-12-21 소천님: 주간데이터 "사이즈별·결품" — 품번(여러 개) 또는 IMC 프로모션으로 찾아서 사이즈별 주간 판매·재고·결품율.
// 계산 기준은 lib/weeklySizeReport.ts 맨 위 주석(결품 = 그 컬러를 취급하는 매장 중 그 사이즈 재고 0 이하).
import { useEffect, useState } from "react";
import ProductThumb from "@/components/ProductThumb";

const num = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) || v === 0 ? "" : Math.round(v).toLocaleString("ko-KR"));
const pct = (v: number | null | undefined) => (v === null || v === undefined || !Number.isFinite(v) ? "" : `${Math.round(v * 100)}%`);
const md = (s: string) => (s ? `${Number(s.slice(5, 7))}.${s.slice(8, 10)}` : "");
const TH = "whitespace-nowrap border-b border-slate-200 px-1.5 py-1 text-right font-black";
const TD = "whitespace-nowrap px-1.5 py-1 text-right tabular-nums";
const rateTone = (r: number | null) => (r === null ? "" : r >= 0.3 ? "bg-rose-100 font-black text-rose-700" : r >= 0.15 ? "bg-amber-50 font-bold text-amber-700" : "text-slate-600");

export default function WeeklySizePanel({ week }: { week: string }) {
  const [q, setQ] = useState("");
  const [group, setGroup] = useState("");
  const [groups, setGroups] = useState<string[]>([]);
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [openStores, setOpenStores] = useState<Record<string, boolean>>({});

  useEffect(() => {
    fetch("/api/promo-groups", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        const items = (j.items || []).filter((x: any) => x.active !== false);
        setGroups([...new Set(items.map((x: any) => String(x.group || "")).filter(Boolean))] as string[]);
      })
      .catch(() => {});
    try {
      const v = localStorage.getItem("weeklySizeQuery");
      if (v) {
        const o = JSON.parse(v);
        setQ(o.q || "");
        setGroup(o.group || "");
      }
    } catch {}
  }, []);

  const run = (qq = q, gg = group) => {
    if (!qq.trim() && !gg) return;
    setLoading(true);
    setError("");
    const qs = new URLSearchParams();
    if (week) qs.set("week", week);
    qs.set("sizes", qq.trim());
    if (gg) qs.set("group", gg);
    try {
      localStorage.setItem("weeklySizeQuery", JSON.stringify({ q: qq, group: gg }));
    } catch {}
    fetch(`/api/weekly-product?${qs}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => (j.ok ? setData(j) : setError(j.error || "불러오지 못했어요.")))
      .catch(() => setError("불러오지 못했어요."))
      .finally(() => setLoading(false));
  };
  // 주를 바꾸면 같은 조건으로 다시
  useEffect(() => {
    if (data && (q.trim() || group)) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week]);

  const stores: any[] = data?.stores || [];
  const colors: any[] = data?.colors || [];
  const tot = colors.reduce(
    (a, c) => ({ out: a.out + c.outCells, cells: a.cells + c.cells, sales: a.sales + c.sales[0], wh: a.wh + c.wh, store: a.store + c.storeStock }),
    { out: 0, cells: 0, sales: 0, wh: 0, store: 0 }
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200 bg-white p-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && run()}
          placeholder="품번(여러 개는 쉼표·띄어쓰기, 앞자리만도 됨)"
          className="w-80 rounded-lg border border-slate-200 px-2 py-1 text-xs"
        />
        <span className="text-[11px] font-black text-slate-400">또는 IMC</span>
        <select className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold" value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">프로모션 선택 안 함</option>
          {groups.map((g) => (
            <option key={g}>{g}</option>
          ))}
        </select>
        <button type="button" onClick={() => run()} disabled={loading || (!q.trim() && !group)} className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-black text-white disabled:opacity-40">
          {loading ? "조회 중…" : "조회"}
        </button>
        <span className="text-[11px] text-slate-400">
          결품 = 그 컬러를 취급하는 매장(어느 사이즈든 재고 있거나 4주 판매 있음) 중 그 사이즈 재고 0 · 결품율 = 결품 매장 ÷ 취급 매장 · 대상 = 주간데이터 23개 매장
        </span>
      </div>

      {error && <div className="rounded-2xl bg-rose-50 p-3 text-sm font-bold text-rose-700">{error}</div>}
      {loading && <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-400">불러오는 중… (20~40초)</div>}
      {!loading && !data && !error && <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-400">품번을 넣거나 IMC 프로모션을 골라 조회하세요.</div>}

      {!loading && data && (
        <>
          <div className="flex flex-wrap items-center gap-4 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm">
            <div>
              <div className="text-[11px] font-black text-slate-400">전체 결품율</div>
              <div className={`text-2xl font-black ${tot.cells && tot.out / tot.cells >= 0.3 ? "text-rose-600" : "text-slate-900"}`}>{tot.cells ? pct(tot.out / tot.cells) : "-"}</div>
              <div className="text-[11px] text-slate-400">
                결품 {tot.out.toLocaleString()}칸 / 취급 {tot.cells.toLocaleString()}칸(매장×사이즈)
              </div>
            </div>
            <div>
              <div className="text-[11px] font-black text-slate-400">주간 판매(오프라인)</div>
              <div className="text-xl font-black">{tot.sales.toLocaleString()}장</div>
            </div>
            <div>
              <div className="text-[11px] font-black text-slate-400">창고 가용 / 매장 재고</div>
              <div className="text-xl font-black">
                {tot.wh.toLocaleString()} / {tot.store.toLocaleString()}
              </div>
            </div>
            <div className="text-[11px] text-slate-400">
              {md(data.weekStart)}~{md(data.weekEnd)} 기준 · 매장 재고 {data.stockAt} · 창고 가용 {data.whAt} · {colors.length}개 컬러
              {data.notFound?.length ? <span className="ml-2 font-bold text-rose-600">못 찾은 품번: {data.notFound.join(", ")}</span> : null}
            </div>
          </div>

          {colors.map((c) => {
            const key = `${c.style}|${c.color}`;
            const open = !!openStores[key];
            return (
              <div key={key} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 bg-slate-50 px-3 py-2">
                  <ProductThumb styleCode={c.style} color={c.color} size={40} />
                  <div className="min-w-0">
                    <div className="text-sm font-black">
                      {c.style} <span className="text-slate-500">{c.color} {c.colorName}</span>
                    </div>
                    <div className="truncate text-[11px] text-slate-500">{c.name}</div>
                  </div>
                  <div className="ml-auto flex items-center gap-3 text-xs">
                    <span>
                      주간 <b>{c.sales[0].toLocaleString()}</b>장 · 2주전 {c.sales[1].toLocaleString()} · 온라인 <b className="text-purple-700">{c.online[0].toLocaleString()}</b>
                    </span>
                    <span>취급 매장 <b>{c.nCarry}</b>/{stores.length}</span>
                    <span className={`rounded px-2 py-0.5 ${rateTone(c.outRate)}`}>결품율 {pct(c.outRate) || "-"}</span>
                    <button type="button" onClick={() => setOpenStores((o) => ({ ...o, [key]: !open }))} className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-black">
                      {open ? "매장별 접기" : "매장별 보기"}
                    </button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  {/* 2026-12-21 소천님: 컬러마다 표가 따로라 칸 폭이 제각각이었음 → 고정 폭(table-fixed + colgroup)으로 모든 표 칸을 맞춤 */}
                  <table className="w-full min-w-[1100px] table-fixed text-[11px]">
                    <colgroup>
                      <col style={{ width: 56 }} />
                      {[0, 1, 2, 3].map((i) => <col key={`s${i}`} style={{ width: 62 }} />)}
                      <col style={{ width: 78 }} />
                      <col style={{ width: 82 }} />
                      <col style={{ width: 70 }} />
                      <col style={{ width: 70 }} />
                      <col style={{ width: 70 }} />
                      <col style={{ width: 62 }} />
                      <col />
                    </colgroup>
                    <thead className="bg-white text-slate-500">
                      <tr>
                        <th className={`${TH} text-left`}>사이즈</th>
                        <th className={`${TH} border-l`}>주간</th>
                        <th className={TH}>2주전</th>
                        <th className={TH}>3주전</th>
                        <th className={TH}>4주전</th>
                        <th className={`${TH} border-l text-purple-700`}>온라인 주간</th>
                        <th className={`${TH} text-purple-700`}>온라인 2주전</th>
                        <th className={`${TH} border-l`}>창고 가용</th>
                        <th className={TH}>매장 재고</th>
                        <th className={`${TH} border-l`}>결품 매장</th>
                        <th className={TH}>결품율</th>
                        <th className={`${TH} text-left`} title="창고 가용이 있으면 바로 채울 수 있음(매장당 1장 기준)">결품 매장(창고로 채울 수 있음)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {c.rows.map((r: any) => (
                        <tr key={r.size} className="border-t border-slate-100">
                          <td className="px-1.5 py-1 font-black">{r.size}</td>
                          <td className={`${TD} border-l border-slate-100 font-black`}>{num(r.sales[0])}</td>
                          <td className={TD}>{num(r.sales[1])}</td>
                          <td className={TD}>{num(r.sales[2])}</td>
                          <td className={TD}>{num(r.sales[3])}</td>
                          <td className={`${TD} border-l border-slate-100 text-purple-700`}>{num(r.online[0])}</td>
                          <td className={`${TD} text-purple-700`}>{num(r.online[1])}</td>
                          <td className={`${TD} border-l border-slate-100 ${r.wh <= 0 ? "text-rose-600" : ""}`}>{r.wh ? r.wh.toLocaleString() : "0"}</td>
                          <td className={TD}>{num(r.storeStock)}</td>
                          <td className={`${TD} border-l border-slate-100`}>{r.out ? `${r.out}/${r.carry}` : r.carry ? `0/${r.carry}` : ""}</td>
                          <td className={`${TD} ${rateTone(r.outRate)}`}>{pct(r.outRate)}</td>
                          <td className="truncate px-1.5 py-1 text-slate-500" title={r.outStores.join(", ")}>
                            {r.outStores.join(", ")}
                            {r.out > 0 && <span className={`ml-1 font-bold ${r.fillable ? "text-emerald-700" : "text-rose-600"}`}>{r.fillable ? `(창고로 ${r.fillable}곳 가능)` : "(창고 없음 → RT)"}</span>}
                          </td>
                        </tr>
                      ))}
                      <tr className="border-t border-slate-200 bg-amber-50/60 font-black">
                        <td className="px-1.5 py-1">합계</td>
                        <td className={`${TD} border-l border-slate-100`}>{num(c.sales[0])}</td>
                        <td className={TD}>{num(c.sales[1])}</td>
                        <td className={TD}>{num(c.sales[2])}</td>
                        <td className={TD}>{num(c.sales[3])}</td>
                        <td className={`${TD} border-l border-slate-100 text-purple-700`}>{num(c.online[0])}</td>
                        <td className={`${TD} text-purple-700`}>{num(c.online[1])}</td>
                        <td className={`${TD} border-l border-slate-100`}>{c.wh.toLocaleString()}</td>
                        <td className={TD}>{num(c.storeStock)}</td>
                        <td className={`${TD} border-l border-slate-100`}>{c.outCells}/{c.cells}</td>
                        <td className={`${TD} ${rateTone(c.outRate)}`}>{pct(c.outRate)}</td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
                {open && (
                  <div className="overflow-x-auto border-t border-slate-100">
                    <table className="text-[11px]">
                      <thead className="text-slate-500">
                        <tr>
                          <th className={`${TH} text-left`}>매장 재고 (4주 판매)</th>
                          {stores.map((s: any, i: number) => (
                            <th key={s.code} className={`${TH} text-center ${c.carry[i] ? "" : "text-slate-300"}`} title={s.name}>
                              {s.grade}·{s.short}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {c.rows.map((r: any) => (
                          <tr key={r.size} className="border-t border-slate-100">
                            <td className="px-1.5 py-1 font-black">{r.size}</td>
                            {stores.map((s: any, i: number) => {
                              const st = r.stock[i], sl = r.storeSales4w[i];
                              const out = c.carry[i] && st <= 0;
                              return (
                                <td key={s.code} className={`px-1.5 py-1 text-center tabular-nums ${out ? "bg-rose-100 font-black text-rose-700" : !c.carry[i] ? "text-slate-300" : ""}`}>
                                  {c.carry[i] ? (
                                    <>
                                      {st}
                                      {sl ? <span className="text-[10px] text-slate-400"> ({sl})</span> : null}
                                    </>
                                  ) : (
                                    "·"
                                  )}
                                </td>
                              );
                            })}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

