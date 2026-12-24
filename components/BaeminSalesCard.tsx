"use client";
// MARK 2026-12-22 소천님: 매출탭 맨 아래 — 배달의민족 매출만 따로(위 표에선 원래 매장에 합쳐져 있음)
import { useEffect, useState } from "react";
import ProductThumb from "@/components/ProductThumb";

type Agg = { amt: number; qty: number; rc: number };
type Store = { code: string; name: string; parentName: string; first: string; day: Agg; week: Agg; month: Agg; total: Agg; daily: Record<string, number>; parent: { day: number; week: number; month: number } };
type Resp = { ok: boolean; asOf: string; weekStart: string; monthStart: string; days: string[]; stores: Store[]; total: { day: Agg; week: Agg; month: Agg; all: Agg }; dailyTotal: { date: string; amt: number }[]; error?: string };

type Item = { styleCode: string; colorCode: string; name: string; colorName: string; qty: number; amt: number; returnQty: number; stores: Record<string, number>; sizes: Record<string, number> };
type ItemsResp = { ok: boolean; asOf: string; from: string; missingDates: string[]; day: Item[]; cum: Item[]; dayTotal: { qty: number; amt: number }; cumTotal: { qty: number; amt: number }; error?: string };
const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "3XL", "F", "FREE"];
const sizeSort = (a: string, b: string) => {
  const ia = SIZE_ORDER.indexOf(a.toUpperCase()), ib = SIZE_ORDER.indexOf(b.toUpperCase());
  if (ia >= 0 || ib >= 0) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  return a.localeCompare(b, undefined, { numeric: true });
};
const shortStore = (s: string) => s.replace(/플래그십|점$/g, "").replace(/현대아울렛\s*/, "현대 ").trim();

export function ItemList({ title, sub, items, total, max }: { title: string; sub: string; items: Item[]; total: { qty: number; amt: number }; max: number }) {
  const [all, setAll] = useState(false);
  const list = all ? items : items.slice(0, max);
  return (
    <div className="min-w-0 flex-1 rounded-lg border border-slate-200">
      <div className="flex items-baseline gap-2 border-b border-slate-200 bg-slate-50 px-3 py-2">
        <span className="text-sm font-black text-slate-800">{title}</span>
        <span className="text-[11px] text-slate-500">{sub}</span>
        <span className="ml-auto text-[11px] font-bold text-slate-600">{total.qty.toLocaleString()}장 · {won(total.amt)}</span>
      </div>
      {!items.length ? <div className="px-3 py-6 text-center text-xs text-slate-400">판매 없음</div> : null}
      <ol>
        {list.map((it, i) => (
          <li key={`${it.styleCode}|${it.colorCode}`} className="flex items-center gap-2 border-t border-slate-100 px-2 py-1.5 first:border-t-0">
            <span className={`w-5 text-center text-xs font-black ${i < 3 ? "text-amber-600" : "text-slate-400"}`}>{i + 1}</span>
            <ProductThumb styleCode={it.styleCode} color={it.colorCode} size={44} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-bold text-slate-800">{it.name || it.styleCode}</div>
              <div className="truncate text-[10px] text-slate-500">
                {it.styleCode} · {it.colorName || it.colorCode}
                {Object.keys(it.sizes).length ? (
                  <span className="ml-1 text-slate-400">
                    ({Object.entries(it.sizes).filter(([, q]) => q).sort((a, b) => sizeSort(a[0], b[0])).map(([sz, q]) => `${sz} ${q}`).join(" · ")})
                  </span>
                ) : null}
              </div>
              <div className="truncate text-[10px] text-slate-400">
                {Object.entries(it.stores).filter(([, q]) => q).sort((a, b) => b[1] - a[1]).map(([st, q]) => `${shortStore(st)} ${q}`).join(" · ")}
                {it.returnQty ? <span className="ml-1 text-rose-500">반품 {it.returnQty}</span> : null}
              </div>
            </div>
            <div className="text-right">
              <div className="text-sm font-black text-slate-900">{it.qty.toLocaleString()}장</div>
              <div className="text-[10px] text-slate-500">{won(it.amt)}</div>
            </div>
          </li>
        ))}
      </ol>
      {items.length > max ? (
        <button onClick={() => setAll((v) => !v)} className="w-full border-t border-slate-100 py-1.5 text-[11px] font-bold text-slate-500 hover:bg-slate-50">
          {all ? "접기" : `전체 ${items.length}개 보기`}
        </button>
      ) : null}
    </div>
  );
}

const won = (n: number) => (n ? Math.round(n).toLocaleString() : "—");
const pct = (a: number, b: number) => (b > 0 && a ? `${((a / b) * 100).toFixed(1)}%` : "—");
const avg = (a: Agg) => (a.rc > 0 ? Math.round(a.amt / a.rc).toLocaleString() : "—");
const md = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
const DOW = ["일", "월", "화", "수", "목", "금", "토"];

export default function BaeminSalesCard() {
  const [date, setDate] = useState("");
  const [data, setData] = useState<Resp | null>(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const [showDaily, setShowDaily] = useState(false);
  const [showItems, setShowItems] = useState(false);
  const [items, setItems] = useState<ItemsResp | null>(null);
  const [itemsErr, setItemsErr] = useState("");
  const [itemsLoading, setItemsLoading] = useState(false);

  useEffect(() => {
    if (!showItems) return;
    const d = date || data?.asOf || "";
    if (items && items.asOf === d) return;
    setItemsLoading(true);
    setItemsErr("");
    fetch(`/api/sales-summary?baemin=1&items=1${d ? `&date=${d}` : ""}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: ItemsResp) => (j.ok ? setItems(j) : setItemsErr(j.error || "불러오기 실패")))
      .catch((e) => setItemsErr(String(e)))
      .finally(() => setItemsLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showItems, date, data?.asOf]);

  useEffect(() => {
    setLoading(true);
    setErr("");
    fetch(`/api/sales-summary?baemin=1${date ? `&date=${date}` : ""}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j: Resp) => (j.ok ? setData(j) : setErr(j.error || "불러오기 실패")))
      .catch((e) => setErr(String(e)))
      .finally(() => setLoading(false));
  }, [date]);

  const parentSum = (k: "day" | "week" | "month") => (data?.stores || []).reduce((x, s) => x + s.parent[k], 0);

  return (
    <section className="mt-6 rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h3 className="text-base font-black text-slate-900">🛵 배달의민족 매출</h3>
        <span className="text-xs text-slate-500">위 표에선 원래 매장(신사·한남·서울숲·현대아울렛 송도·스타필드 고양)에 합쳐져 있어요 · 여기는 배민만</span>
        <div className="ml-auto flex items-center gap-2 text-xs">
          <span className="text-slate-500">기준일</span>
          <input type="date" value={date || data?.asOf || ""} onChange={(e) => setDate(e.target.value)} className="rounded border border-slate-300 px-2 py-1" />
        </div>
      </div>
      {loading && !data ? <div className="py-6 text-center text-sm text-slate-400">불러오는 중…</div> : null}
      {err ? <div className="rounded bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</div> : null}
      {data && !data.stores.length ? (
        <div className="rounded bg-slate-50 px-3 py-4 text-center text-sm text-slate-500">아직 매출탭에 들어온 배민 매출이 없어요. 개인 매출시트에 배민 줄이 생기면 다음 매출탭 갱신(4:00·9:20) 때 같이 들어와요.</div>
      ) : null}
      {data && data.stores.length ? (
        <>
          <div className="mb-3 grid grid-cols-2 gap-2 md:grid-cols-4">
            {([
              ["어제", data.total.day, `${md(data.asOf)}(${DOW[new Date(`${data.asOf}T00:00:00Z`).getUTCDay()]})`, parentSum("day")],
              ["이번주", data.total.week, `${md(data.weekStart)}~${md(data.asOf)}`, parentSum("week")],
              ["이번달", data.total.month, `${md(data.monthStart)}~${md(data.asOf)}`, parentSum("month")],
              ["오픈 이후", data.total.all, "누계", 0],
            ] as const).map(([label, a, sub, p]) => (
              <div key={label} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
                <div className="text-[11px] font-bold text-slate-500">
                  {label} <span className="font-normal">{sub}</span>
                </div>
                <div className="text-lg font-black text-slate-900">{won(a.amt)}</div>
                <div className="text-[11px] text-slate-500">
                  {a.qty.toLocaleString()}장 · {a.rc.toLocaleString()}건 · 객단가 {avg(a)}
                  {p ? ` · 매장 매출의 ${pct(a.amt, p)}` : ""}
                </div>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 text-slate-600">
                  <th className="px-2 py-1.5 text-left">배민 매장</th>
                  <th className="px-2 py-1.5 text-left">합쳐지는 매장</th>
                  <th className="px-2 py-1.5 text-right">어제</th>
                  <th className="px-2 py-1.5 text-right">이번주</th>
                  <th className="px-2 py-1.5 text-right">이번달</th>
                  <th className="px-2 py-1.5 text-right">건수(월)</th>
                  <th className="px-2 py-1.5 text-right">객단가(월)</th>
                  <th className="px-2 py-1.5 text-right">매장 중 배민(월)</th>
                  <th className="px-2 py-1.5 text-right">오픈 이후</th>
                </tr>
              </thead>
              <tbody>
                {data.stores.map((s) => (
                  <tr key={s.code || s.name} className="border-t border-slate-100">
                    <td className="px-2 py-1.5 font-bold text-slate-800">
                      {s.name} <span className="text-[10px] font-normal text-slate-400">{s.code}</span>
                    </td>
                    <td className="px-2 py-1.5 text-slate-500">{s.parentName}</td>
                    <td className="px-2 py-1.5 text-right">{won(s.day.amt)}</td>
                    <td className="px-2 py-1.5 text-right">{won(s.week.amt)}</td>
                    <td className="px-2 py-1.5 text-right font-bold">{won(s.month.amt)}</td>
                    <td className="px-2 py-1.5 text-right">{s.month.rc ? s.month.rc.toLocaleString() : "—"}</td>
                    <td className="px-2 py-1.5 text-right">{avg(s.month)}</td>
                    <td className="px-2 py-1.5 text-right">{pct(s.month.amt, s.parent.month)}</td>
                    <td className="px-2 py-1.5 text-right">
                      {won(s.total.amt)}
                      {s.first ? <span className="ml-1 text-[10px] text-slate-400">({md(s.first)}~)</span> : null}
                    </td>
                  </tr>
                ))}
                <tr className="border-t-2 border-slate-300 bg-amber-50 font-black">
                  <td className="px-2 py-1.5" colSpan={2}>합계</td>
                  <td className="px-2 py-1.5 text-right">{won(data.total.day.amt)}</td>
                  <td className="px-2 py-1.5 text-right">{won(data.total.week.amt)}</td>
                  <td className="px-2 py-1.5 text-right">{won(data.total.month.amt)}</td>
                  <td className="px-2 py-1.5 text-right">{data.total.month.rc ? data.total.month.rc.toLocaleString() : "—"}</td>
                  <td className="px-2 py-1.5 text-right">{avg(data.total.month)}</td>
                  <td className="px-2 py-1.5 text-right">{pct(data.total.month.amt, parentSum("month"))}</td>
                  <td className="px-2 py-1.5 text-right">{won(data.total.all.amt)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <button
            onClick={() => setShowItems((v) => !v)}
            className="mt-3 flex w-full items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-left text-sm font-black text-slate-800 hover:bg-slate-100"
          >
            <span>🏆 배민에서 잘 팔린 상품 <span className="text-xs font-normal text-slate-500">기준일 · 오픈 이후 누적</span></span>
            <span className="text-xs text-slate-500">{showItems ? "▲ 접기" : "▼ 펼치기"}</span>
          </button>
          {showItems ? (
            <div className="mt-2">
              {itemsLoading ? <div className="py-6 text-center text-sm text-slate-400">상품별 판매 불러오는 중… (10초쯤)</div> : null}
              {itemsErr ? <div className="rounded bg-rose-50 px-3 py-2 text-sm text-rose-700">{itemsErr}</div> : null}
              {items && !itemsLoading ? (
                <>
                  <div className="flex flex-col gap-3 md:flex-row">
                    <ItemList
                      title="기준일"
                      sub={`${md(items.asOf)}(${DOW[new Date(`${items.asOf}T00:00:00Z`).getUTCDay()]})`}
                      items={items.day}
                      total={items.dayTotal}
                      max={10}
                    />
                    <ItemList title="오픈 이후 누적" sub={`${md(items.from)}~${md(items.asOf)}`} items={items.cum} total={items.cumTotal} max={10} />
                  </div>
                  <div className="mt-1 text-[10px] text-slate-400">
                    품번+컬러별 판매 수량 순 · 원본 = PIP 보관(전날까지, 새벽 3시·아침 9시 갱신) · 괄호 = 사이즈별 수량, 아래 = 매장별 수량
                    {items.missingDates.length ? <span className="ml-1 text-rose-500">· 아직 보관 안 된 날짜: {items.missingDates.map(md).join(", ")}</span> : null}
                  </div>
                </>
              ) : null}
            </div>
          ) : null}
          <button onClick={() => setShowDaily((v) => !v)} className="mt-3 text-xs font-bold text-slate-600 underline">
            {showDaily ? "일별 접기" : "최근 14일 일별 보기"}
          </button>
          {showDaily ? (
            <div className="mt-2 overflow-x-auto">
              <table className="border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-600">
                    <th className="sticky left-0 bg-slate-100 px-2 py-1 text-left">매장</th>
                    {data.days.map((d) => (
                      <th key={d} className="px-2 py-1 text-right whitespace-nowrap">{md(d)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.stores.map((s) => (
                    <tr key={s.code || s.name} className="border-t border-slate-100">
                      <td className="sticky left-0 bg-white px-2 py-1 whitespace-nowrap">{s.parentName}</td>
                      {data.days.map((d) => (
                        <td key={d} className="px-2 py-1 text-right">{won(s.daily[d] || 0)}</td>
                      ))}
                    </tr>
                  ))}
                  <tr className="border-t-2 border-slate-300 bg-amber-50 font-bold">
                    <td className="sticky left-0 bg-amber-50 px-2 py-1">합계</td>
                    {data.dailyTotal.map((x) => (
                      <td key={x.date} className="px-2 py-1 text-right">{won(x.amt)}</td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
