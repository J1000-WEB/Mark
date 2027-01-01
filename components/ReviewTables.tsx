"use client";

// MARK 2026-12-07 소천님: 리뷰를 폰에서 보기 좋게 표로. 글(읽어주기용)은 뒤에 숨기고, 표는 저장된 숫자(data)로 그림.
import ProductThumb from "@/components/ProductThumb";

const man = (n: number) => `${Math.round((n || 0) / 10000).toLocaleString("ko-KR")}만`;
const eok = (n: number) => (Math.abs(n || 0) >= 1e8 ? `${((n || 0) / 1e8).toFixed(2)}억` : man(n));
const rate = (a: number, b: number) => (b ? a / b - 1 : null);
const md = (d: string) => (d ? `${+d.slice(5, 7)}/${+d.slice(8, 10)}` : "");

function Pct({ v, big }: { v: number | null | undefined; big?: boolean }) {
  if (v == null || !isFinite(v)) return <span className="text-slate-300">-</span>;
  const p = Math.round(v * 100);
  const cls = p > 0 ? "text-rose-600" : p < 0 ? "text-blue-600" : "text-slate-500";
  return <span className={`${cls} font-black tabular-nums ${big ? "text-base" : ""}`}>{p > 0 ? "▲" : p < 0 ? "▼" : ""}{Math.abs(p)}%</span>;
}
function Bar({ v }: { v: number | null }) {
  if (v == null || !isFinite(v)) return null;
  const w = Math.max(0, Math.min(100, v * 100));
  return (
    <div className="mt-1 h-1.5 w-full rounded-full bg-slate-100">
      <div className={`h-1.5 rounded-full ${v >= 1 ? "bg-emerald-500" : v >= 0.8 ? "bg-amber-400" : "bg-rose-400"}`} style={{ width: `${w}%` }} />
    </div>
  );
}
function Section({ title, children, note }: { title: string; children: React.ReactNode; note?: string }) {
  return (
    <div className="rounded-xl ring-1 ring-slate-200">
      <div className="flex items-baseline gap-2 rounded-t-xl bg-slate-50 px-3 py-1.5">
        <span className="text-[13px] font-black text-slate-800">{title}</span>
        {note && <span className="text-[11px] text-slate-400">{note}</span>}
      </div>
      <div className="px-1 pb-1">{children}</div>
    </div>
  );
}
const TH = "px-1.5 py-1.5 text-[11px] font-bold text-slate-400 whitespace-nowrap";
const TD = "px-1.5 py-1.5 text-[13px] tabular-nums whitespace-nowrap";
const TDW = "px-1.5 py-1.5 text-[13px]"; // 이름 칸(줄바꿈 허용)

function KpiCard({ label, value, sub, ratio }: { label: string; value: string; sub?: React.ReactNode; ratio?: number | null }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2">
      <div className="text-[11px] font-bold text-slate-400">{label}</div>
      <div className="whitespace-nowrap text-base font-black text-slate-900">{value}</div>
      {sub && <div className="text-[11px] text-slate-500">{sub}</div>}
      {ratio !== undefined && <Bar v={ratio ?? null} />}
    </div>
  );
}

function StoreTable({ good, bad, mode }: { good: any[]; bad: any[]; mode: "wow" | "yoy" }) {
  const rows = [...good.map((x) => ({ ...x, up: true })), ...bad.map((x) => ({ ...x, up: false }))];
  if (!rows.length) return null;
  return (
    <Section title="매장 신장 · 부진" note={mode === "wow" ? "전주 같은 요일 대비, 인샵 제외" : "전년 대비, 인샵 제외"}>
      <table className="w-full">
        <thead><tr><th className={`${TH} text-left`}>매장</th><th className={`${TH} text-right`}>매출</th><th className={`${TH} text-right`}>{mode === "wow" ? "전주" : "전년"}</th><th className={`${TH} text-right`}>증감</th></tr></thead>
        <tbody>
          {rows.map((x, i) => {
            const base = mode === "wow" ? x.w : x.ly;
            return (
              <tr key={i} className={`border-t border-slate-100 ${i === good.length && good.length ? "border-t-2 border-slate-200" : ""}`}>
                <td className={`${TDW} font-bold`}>{x.up ? "📈" : "📉"} {x.n}</td>
                <td className={`${TD} text-right`}>{man(x.a)}</td>
                <td className={`${TD} text-right text-slate-400`}>{man(base)}</td>
                <td className={`${TD} text-right`}><Pct v={mode === "wow" ? rate(x.a, x.w) : x.yoy} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Section>
  );
}

function OfferTable({ offers, title = "스페셜오퍼위크" }: { offers: any[]; title?: string }) {
  if (!offers?.length) return null;
  return (
    <Section title={title}>
      <table className="w-full">
        <thead><tr><th className={`${TH} text-left`}>점포</th><th className={`${TH} text-right`}>실적</th><th className={`${TH} text-right`}>목표</th><th className={`${TH} w-20 text-right`}>진척</th></tr></thead>
        <tbody>
          {offers.map((o, i) => {
            const r = o.target ? o.act / o.target : null;
            return (
              <tr key={i} className="border-t border-slate-100">
                <td className={TDW}><div className="font-bold">{o.store}</div><div className="text-[11px] text-slate-400">{md(o.start)}~{md(o.end)}{o.ongoing ? " 진행중" : ""}</div></td>
                <td className={`${TD} text-right font-black`}>{man(o.act)}</td>
                <td className={`${TD} text-right text-slate-400`}>{o.target ? man(o.target) : "-"}</td>
                <td className={`${TD} text-right`}>{r != null ? <><span className="font-black">{Math.round(r * 100)}%</span><Bar v={r} /></> : "-"}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Section>
  );
}

export function DailyTables({ d }: { d: any }) {
  const k = d.kpi || {};
  const tr = k.tgt ? k.a / k.tgt : null;
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-slate-900 px-4 py-3 text-white">
        <div className="text-[11px] font-bold text-slate-300">💰 {md(d.day)}({d.dow}) 매출</div>
        <div className="flex items-end gap-2">
          <div className="text-3xl font-black">{eok(k.a)}</div>
          {tr != null && <div className="pb-1 text-sm font-bold text-slate-300">목표 {eok(k.tgt)}의 <span className="text-white">{Math.round(tr * 100)}%</span></div>}
        </div>
        {tr != null && <div className="mt-1.5 h-1.5 rounded-full bg-white/20"><div className={`h-1.5 rounded-full ${tr >= 1 ? "bg-emerald-400" : "bg-amber-300"}`} style={{ width: `${Math.min(100, tr * 100)}%` }} /></div>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <KpiCard label="전주 동요일" value={eok(k.aw)} sub={<Pct v={rate(k.a, k.aw)} />} />
        <KpiCard label="전년" value={eok(k.ay)} sub={<Pct v={rate(k.a, k.ay)} />} />
        <KpiCard label="동일매장" value={k.likeLy ? eok(k.likeCur) : "-"} sub={<Pct v={rate(k.likeCur, k.likeLy)} />} />
      </div>

      {(d.month || d.landing) && (
        <Section title={`${d.month?.m || ""}월 누계 · 착지 예상`}>
          <table className="w-full">
            <thead><tr><th className={`${TH} text-left`}></th><th className={`${TH} text-right`}>금액</th><th className={`${TH} text-right`}>목표</th><th className={`${TH} w-20 text-right`}>달성</th><th className={`${TH} text-right`}>전년비</th></tr></thead>
            <tbody>
              {d.month && (
                <tr className="border-t border-slate-100">
                  <td className={`${TD} font-bold`}>누계</td><td className={`${TD} text-right font-black`}>{eok(d.month.a)}</td><td className={`${TD} text-right text-slate-400`}>{d.month.t ? eok(d.month.t) : "-"}</td>
                  <td className={`${TD} text-right`}>{d.month.t ? <><b>{Math.round((d.month.a / d.month.t) * 100)}%</b><Bar v={d.month.a / d.month.t} /></> : "-"}</td><td className={`${TD} text-right`}><Pct v={rate(d.month.a, d.month.ly)} /></td>
                </tr>
              )}
              {d.landing && (
                <tr className="border-t border-slate-100">
                  <td className={`${TD} font-bold`}>착지예상</td><td className={`${TD} text-right font-black`}>{eok(d.landing.a)}</td><td className={`${TD} text-right text-slate-400`}>{d.landing.t ? eok(d.landing.t) : "-"}</td>
                  <td className={`${TD} text-right`}>{d.landing.t ? <><b>{Math.round((d.landing.a / d.landing.t) * 100)}%</b><Bar v={d.landing.a / d.landing.t} /></> : "-"}</td><td className={`${TD} text-right`}><Pct v={rate(d.landing.a, d.landing.ly)} /></td>
                </tr>
              )}
            </tbody>
          </table>
        </Section>
      )}

      {d.groups?.length > 0 && (
        <Section title="형태별" note="전주 같은 요일 대비">
          <table className="w-full">
            <thead><tr><th className={`${TH} text-left`}>형태</th><th className={`${TH} text-right`}>매출</th><th className={`${TH} text-right`}>전주</th><th className={`${TH} text-right`}>증감</th></tr></thead>
            <tbody>
              {d.groups.map((g: any) => (
                <tr key={g.g} className="border-t border-slate-100"><td className={`${TD} font-bold`}>{g.g}</td><td className={`${TD} text-right`}>{man(g.a)}</td><td className={`${TD} text-right text-slate-400`}>{man(g.w)}</td><td className={`${TD} text-right`}><Pct v={rate(g.a, g.w)} /></td></tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <StoreTable good={d.good || []} bad={d.bad || []} mode="wow" />

      {d.top?.length > 0 && (
        <Section title="👕 품번 TOP5" note="오프라인 수량 순">
          <table className="w-full">
            <tbody>
              {d.top.map((t: any, i: number) => (
                <tr key={t.style} className="border-t border-slate-100 first:border-t-0">
                  <td className={`${TD} w-6 text-center font-black text-slate-400`}>{i + 1}</td>
                  <td className="py-1"><ProductThumb styleCode={t.style} size={40} /></td>
                  <td className={TDW}><div className="font-bold leading-tight">{t.name || t.style}</div><div className="text-[11px] text-slate-400">{t.style}</div></td>
                  <td className={`${TD} text-right`}><div className="font-black">{t.qty}장</div><div className="text-[11px] text-slate-400">{man(t.amt)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}

      <OfferTable offers={d.offers || []} title="🏷 스오크 진행" />

      {d.weather && (
        <div className="rounded-xl bg-sky-50 px-3 py-2 text-[13px] text-sky-900">
          🌡 서울 <b>{Math.round(d.weather.min)}~{Math.round(d.weather.max)}°C</b>{d.weather.rain ? " · 비/눈" : ""}
          {d.weather.diff != null && <> · 전년보다 <b>{d.weather.diff >= 0 ? "+" : ""}{d.weather.diff.toFixed(1)}°C</b></>}
        </div>
      )}
      {d.musinsaMissing && <div className="rounded-xl bg-amber-50 px-3 py-2 text-[12px] text-amber-800">※ 무신사 매출은 아직 미반영</div>}
    </div>
  );
}

export function WeeklyTables({ d }: { d: any }) {
  const k = d.kpi || {};
  const tr = k.target ? k.cur / k.target : null;
  const p = d.promo;
  const pt = p?.total || p?.groups?.reduce((s: any, g: any) => ({ q: s.q + g.q, a: s.a + g.a, pq: s.pq + g.pq, pa: s.pa + g.pa }), { q: 0, a: 0, pq: 0, pa: 0 });
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-slate-900 px-4 py-3 text-white">
        <div className="text-[11px] font-bold text-slate-300">💰 {md(d.week)}~{md(d.end)} 매출{k.days < 7 ? ` (${k.days}일치)` : ""}</div>
        <div className="flex items-end gap-2">
          <div className="text-3xl font-black">{eok(k.cur)}</div>
          {tr != null && <div className="pb-1 text-sm font-bold text-slate-300">목표 {eok(k.target)}의 <span className="text-white">{Math.round(tr * 100)}%</span></div>}
        </div>
        {tr != null && <div className="mt-1.5 h-1.5 rounded-full bg-white/20"><div className={`h-1.5 rounded-full ${tr >= 1 ? "bg-emerald-400" : "bg-amber-300"}`} style={{ width: `${Math.min(100, tr * 100)}%` }} /></div>}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <KpiCard label="전주" value={eok(k.lw)} sub={<Pct v={rate(k.cur, k.lw)} />} />
        <KpiCard label="전년" value={eok(k.ly)} sub={<Pct v={rate(k.cur, k.ly)} />} />
        <KpiCard label="동일매장" value="전년비" sub={<Pct v={k.like} />} />
      </div>
      {d.temp != null && (
        <div className="rounded-xl bg-sky-50 px-3 py-2 text-[13px] text-sky-900">
          🌡 서울 평균 <b>{d.temp.toFixed(1)}°C</b>{d.tempLy != null && <> · 전년 {d.tempLy.toFixed(1)}°C (<b>{d.temp - d.tempLy >= 0 ? "+" : ""}{(d.temp - d.tempLy).toFixed(1)}°C</b>)</>}
          {d.rainDays?.length > 0 && <> · {d.rainDays.join("/")} 우천</>}
        </div>
      )}
      <StoreTable good={d.good || []} bad={d.bad || []} mode="yoy" />
      {p?.groups?.length > 0 && (
        <Section title="프로모션" note={p.share != null ? `매출 비중 ${Math.round(p.share * 1000) / 10}%` : ""}>
          <table className="w-full">
            <thead><tr><th className={`${TH} text-left`}>프로모션</th><th className={`${TH} text-right`}>판매</th><th className={`${TH} text-right`}>금액</th><th className={`${TH} text-right`}>전주비</th></tr></thead>
            <tbody>
              {p.groups.map((g: any, i: number) => (
                <tr key={i} className="border-t border-slate-100">
                  <td className={`${TDW} font-bold`}>{g.t}</td>
                  <td className={`${TD} text-right`}>{g.q.toLocaleString("ko-KR")}장</td>
                  <td className={`${TD} text-right`}>{man(g.a)}</td>
                  <td className={`${TD} text-right`}><Pct v={rate(g.a, g.pa)} /></td>
                </tr>
              ))}
              {pt && (
                <tr className="border-t-2 border-slate-200 bg-amber-50/60">
                  <td className={`${TD} font-black`}>합계{p?.total ? <span className="ml-1 text-[10px] font-bold text-slate-400">중복 품번 1번만</span> : null}</td>
                  <td className={`${TD} text-right font-black`}>{pt.q.toLocaleString("ko-KR")}장</td>
                  <td className={`${TD} text-right font-black`}>{man(pt.a)}</td>
                  <td className={`${TD} text-right`}><Pct v={rate(pt.a, pt.pa)} /></td>
                </tr>
              )}
            </tbody>
          </table>
        </Section>
      )}
      <OfferTable offers={d.offers || []} title="🏷 스오크 (지난주)" />
      {d.upcoming && (d.upcoming.w1?.length > 0 || d.upcoming.w2?.length > 0) && (
        <Section title="이번주 · 차주 스오크 일정">
          <table className="w-full">
            <tbody>
              {[["금주", d.upcoming.w1], ["차주", d.upcoming.w2]].map(([lab, xs]: any) =>
                (xs || []).map((o: any, i: number) => (
                  <tr key={`${lab}${i}`} className="border-t border-slate-100 first:border-t-0">
                    <td className={`${TD} w-12 font-black ${lab === "금주" ? "text-indigo-600" : "text-slate-400"}`}>{i === 0 ? lab : ""}</td>
                    <td className={`${TDW} font-bold`}>{o.store}</td>
                    <td className={`${TD} text-right text-slate-500`}>{md(o.start)}~{md(o.end)}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </Section>
      )}
    </div>
  );
}

// MARK 2026-12-07 소천님: 15시 리뷰(탭 이름 "15시", kind는 midday)(15시 기점 오늘 마감 예측)
export function MiddayTables({ d }: { d: any }) {
  const lw = d.lw || {};
  const tr = d.target && d.pred ? d.pred / d.target : null;
  const stores: any[] = d.stores || [];
  const tot = stores.reduce((s, x) => ({ a: s.a + x.a, lw: s.lw + (x.lw || 0), pred: s.pred + (x.pred || 0), tgt: s.tgt + (x.tgt || 0) }), { a: 0, lw: 0, pred: 0, tgt: 0 });
  return (
    <div className="space-y-3">
      <div className="rounded-2xl bg-slate-900 px-4 py-3 text-white">
        <div className="text-[11px] font-bold text-slate-300">🎯 {md(d.day)}({d.dow}) 오늘 예상 마감 · {d.asOf} 기준</div>
        <div className="flex items-end gap-2">
          <div className="text-3xl font-black">{d.pred ? eok(d.pred) : "-"}</div>
          {tr != null && <div className="pb-1 text-sm font-bold text-slate-300">목표 {eok(d.target)}의 <span className="text-white">{Math.round(tr * 100)}%</span></div>}
        </div>
        {tr != null && <div className="mt-1.5 h-1.5 rounded-full bg-white/20"><div className={`h-1.5 rounded-full ${tr >= 1 ? "bg-emerald-400" : "bg-amber-300"}`} style={{ width: `${Math.min(100, tr * 100)}%` }} /></div>}
        {d.inshopPred ? <div className="mt-1 text-[11px] font-bold text-slate-300">실시간 매장 {eok(d.predRt || 0)} + 위탁·용인 {man(d.inshopPred)}</div> : null}
        <div className="mt-1 text-[11px] text-slate-400">지금까지 + 남은 시간 × 같은 요일 최근 8주 평균{d.momentum && Math.abs(d.momentum - 1) >= 0.01 ? ` × 최근 7일 흐름 ${Math.round(d.momentum * 100)}%` : ""} (하루 매출의 {Math.round((d.share || 0) * 100)}%가 이 시각까지 나옴){d.inshopPred ? " · 위탁·용인은 다음 날 올라와서 같은 요일 8주 중앙값" : ""}</div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <KpiCard label="지금까지" value={eok(d.now?.a || 0)} sub={<>{(d.now?.q || 0).toLocaleString("ko-KR")}장</>} />
        <KpiCard label="전주 동시각" value={lw.a ? eok(lw.a) : "-"} sub={<Pct v={lw.a ? rate(d.now.a, lw.a) : null} />} />
        <KpiCard label={lw.inshop ? "지난주 마감(인샵 포함)" : "지난주 마감"} value={lw.final ? eok(lw.final) : "-"} sub={<>예상 <Pct v={lw.final && d.pred ? rate(d.pred, lw.final) : null} /></>} />
      </div>
      {(d.month || d.landing) && (
        <Section title={`${d.month?.m || d.landing?.m || ""}월 누계 · 착지 예상`} note="누계 = 어제까지 + 오늘 지금까지 · 착지 = 오늘 예상 마감 + 남은 날 같은 요일 평균">
          <table className="w-full">
            <thead><tr><th className={`${TH} text-left`}></th><th className={`${TH} text-right`}>금액</th><th className={`${TH} text-right`}>목표</th><th className={`${TH} w-20 text-right`}>달성</th><th className={`${TH} text-right`}>전년비</th></tr></thead>
            <tbody>
              {d.month && (
                <tr className="border-t border-slate-100">
                  <td className={`${TD} font-bold`}>누계</td><td className={`${TD} text-right font-black`}>{eok(d.month.a)}</td><td className={`${TD} text-right text-slate-400`}>{d.month.t ? eok(d.month.t) : "-"}</td>
                  <td className={`${TD} text-right`}>{d.month.t ? <><b>{Math.round((d.month.a / d.month.t) * 100)}%</b><Bar v={d.month.a / d.month.t} /></> : "-"}</td><td className={`${TD} text-right`}><Pct v={d.month.ly ? rate(d.month.a, d.month.ly) : null} /></td>
                </tr>
              )}
              {d.landing && (
                <tr className="border-t border-slate-100">
                  <td className={`${TD} font-bold`}>착지예상</td><td className={`${TD} text-right font-black`}>{eok(d.landing.a)}</td><td className={`${TD} text-right text-slate-400`}>{d.landing.t ? eok(d.landing.t) : "-"}</td>
                  <td className={`${TD} text-right`}>{d.landing.t ? <><b>{Math.round((d.landing.a / d.landing.t) * 100)}%</b><Bar v={d.landing.a / d.landing.t} /></> : "-"}</td><td className={`${TD} text-right`}><Pct v={d.landing.ly ? rate(d.landing.a, d.landing.ly) : null} /></td>
                </tr>
              )}
            </tbody>
          </table>
        </Section>
      )}
      {lw.src && <div className="text-[11px] text-slate-400">전주 비교: {lw.src}{/정시/.test(lw.src) ? " — 다음 주부터는 15시 리뷰끼리 같은 시각으로 비교해요" : ""}</div>}

      {stores.length > 0 && (
        <Section title="매장별" note={d.inshopPred ? "실시간 매장 + 위탁·용인 예상" : "실시간 매장(위탁·용인 제외)"}>
          <table className="w-full">
            <thead><tr><th className={`${TH} text-left`}>매장</th><th className={`${TH} text-right`}>지금까지</th><th className={`${TH} text-right`}>전주 동시각</th><th className={`${TH} text-right`}>예상 마감</th></tr></thead>
            <tbody>
              {stores.map((s, i) => (
                <tr key={i} className="border-t border-slate-100">
                  <td className={`${TDW} font-bold`}>{s.n}</td>
                  <td className={`${TD} text-right font-black`}>{man(s.a)}</td>
                  <td className={`${TD} text-right`}>{s.lw ? <><span className="text-slate-400">{man(s.lw)}</span> <Pct v={rate(s.a, s.lw)} /></> : <span className="text-slate-300">-</span>}</td>
                  <td className={`${TD} text-right`}>{s.pred ? man(s.pred) : "-"}{s.tgt && s.pred ? <div className="text-[10px] text-slate-400">목표 {Math.round((s.pred / s.tgt) * 100)}%</div> : null}</td>
                </tr>
              ))}
              {d.inshopPred ? (
                <tr className="border-t border-slate-100 text-slate-500">
                  <td className={`${TDW} font-bold`}>위탁·용인(인샵)</td>
                  <td className={`${TD} text-right`}>다음 날 반영</td>
                  <td className={`${TD} text-right`}>{lw.inshop ? <span className="text-slate-400">지난주 {man(lw.inshop)}</span> : "-"}</td>
                  <td className={`${TD} text-right`}>{man(d.inshopPred)}</td>
                </tr>
              ) : null}
              <tr className="border-t-2 border-slate-200 bg-amber-50/60">
                <td className={`${TD} font-black`}>합계</td>
                <td className={`${TD} text-right font-black`}>{man(tot.a)}</td>
                <td className={`${TD} text-right`}>{tot.lw ? <Pct v={rate(tot.a, tot.lw)} /> : "-"}</td>
                <td className={`${TD} text-right font-black`}>{tot.pred ? man(tot.pred + (d.inshopPred || 0)) : "-"}</td>
              </tr>
            </tbody>
          </table>
        </Section>
      )}

      {d.top?.length > 0 && (
        <Section title="👕 오늘 품번 TOP5" note={`${d.asOf}까지 수량 순`}>
          <table className="w-full">
            <tbody>
              {d.top.map((t: any, i: number) => (
                <tr key={t.style} className="border-t border-slate-100 first:border-t-0">
                  <td className={`${TD} w-6 text-center font-black text-slate-400`}>{i + 1}</td>
                  <td className="py-1"><ProductThumb styleCode={t.style} size={40} /></td>
                  <td className={TDW}><div className="font-bold leading-tight">{t.name || t.style}</div><div className="text-[11px] text-slate-400">{t.style}</div></td>
                  <td className={`${TD} text-right`}><div className="font-black">{t.qty}장</div><div className="text-[11px] text-slate-400">{man(t.amt)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      )}
    </div>
  );
}

// 2027-01-01 소천님: 월간·연간 리뷰 한 장(텔레그램 이미지, 760px)
const TIER_COLOR: Record<string, string> = { "당시즌": "#3f6ea8", "올해 지난 시즌": "#8fb0d6", "러닝": "#5c9a7c", "이월": "#d08a4e", "기타": "#cbd5e1" };
export function PeriodTables({ d }: { d: any }) {
  const k = d.kpi || {};
  const tr = k.t ? k.a / k.t : null;
  const pipA = d.pip?.a || 0, pipLy = d.pip?.ly || 0;
  const yearly = d.kind === "yearly";
  const maxT = Math.max(1, ...(d.trend || []).map((x: any) => Math.max(x.a || 0, x.t || 0, x.ly || 0)));
  const carry = (d.mix || []).find((x: any) => x.t === "이월");
  const half = Math.ceil((d.stores || []).length / 2);
  const storeCols = [(d.stores || []).slice(0, half), (d.stores || []).slice(half)];
  const StoreRows = ({ rows }: { rows: any[] }) => (
    <table className="w-full">
      <thead><tr><th className={`${TH} text-left`}>매장</th><th className={`${TH} text-right`}>매출</th><th className={`${TH} text-right`}>달성</th><th className={`${TH} text-right`}>전년비</th></tr></thead>
      <tbody>
        {rows.map((s: any, i: number) => {
          const newG = i === 0 || rows[i - 1].g !== s.g;
          return (
            <tr key={s.n} className={newG ? "border-t-2 border-slate-200" : "border-t border-slate-100"}>
              <td className="px-1 py-[3px] text-[11.5px]">{newG && <span className="mr-1 rounded bg-slate-100 px-1 text-[9.5px] font-bold text-slate-500">{s.g}</span>}{s.n}</td>
              <td className="px-1 py-[3px] text-right text-[11.5px] font-bold tabular-nums">{yearly ? eok(s.a) : man(s.a)}</td>
              <td className={`px-1 py-[3px] text-right text-[11.5px] tabular-nums ${s.t && s.a / s.t >= 1 ? "font-bold text-emerald-700" : "text-slate-500"}`}>{s.t ? `${Math.round((s.a / s.t) * 100)}%` : "-"}</td>
              <td className="px-1 py-[3px] text-right text-[11.5px]">{s.ly ? <Pct v={rate(s.a, s.ly)} /> : <span className="text-[10px] text-slate-400">신규</span>}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
  const CatTable = ({ rows, good }: { rows: any[]; good: boolean }) => (
    <table className="w-full">
      <thead><tr><th className={`${TH} text-left`}>카테고리</th><th className={`${TH} text-right`}>매출</th><th className={`${TH} text-right`}>구성비</th><th className={`${TH} text-right`}>전년비</th></tr></thead>
      <tbody>
        {rows.map((x: any) => (
          <tr key={x.k} className="border-t border-slate-100">
            <td className="px-1 py-1 text-[12px] font-bold">{x.k}</td>
            <td className="whitespace-nowrap px-1 py-1 text-right text-[12px] tabular-nums">{eok(x.a)}</td>
            <td className="whitespace-nowrap px-1 py-1 text-right text-[12px] tabular-nums">{Math.round(x.sh * 1000) / 10}% <span className={`text-[10.5px] font-bold ${good ? "text-rose-600" : "text-blue-600"}`}>{x.pp >= 0 ? "+" : ""}{x.pp.toFixed(1)}p</span></td>
            <td className="px-1 py-1 text-right text-[12px]">{x.ly ? <Pct v={rate(x.a, x.ly)} /> : <span className="text-[10px] text-slate-400">신규</span>}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-[1.35fr_1fr] gap-2">
        <div className="rounded-2xl bg-slate-900 px-4 py-3 text-white">
          <div className="text-[11px] font-bold text-slate-300">💰 {d.label} 오프라인 매출</div>
          <div className="flex items-end gap-2">
            <div className="text-[34px] font-black leading-tight">{eok(k.a)}</div>
            {tr != null && <div className="pb-1.5 text-sm font-bold text-slate-300">목표 {eok(k.t)}의 <span className="text-white">{Math.round(tr * 100)}%</span></div>}
          </div>
          {tr != null && <div className="mt-1.5 h-1.5 rounded-full bg-white/20"><div className={`h-1.5 rounded-full ${tr >= 1 ? "bg-emerald-400" : "bg-amber-300"}`} style={{ width: `${Math.min(100, tr * 100)}%` }} /></div>}
          <div className="mt-1.5 text-[11px] text-slate-400">매장 {k.storeN}곳 (전년 {k.lyStoreN}곳)</div>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <KpiCard label="전년" value={eok(k.ly)} sub={<Pct v={rate(k.a, k.ly)} />} />
          <KpiCard label={`동일매장 ${k.likeN}곳`} value={k.likeLy ? eok(k.likeA) : "-"} sub={<Pct v={rate(k.likeA, k.likeLy)} />} />
          {yearly ? (
            <KpiCard label="월평균" value={eok(k.a / 12)} sub={<span className="text-slate-400">전년 {eok(k.ly / 12)}</span>} />
          ) : (
            <KpiCard label="전월" value={eok(k.pm)} sub={<Pct v={rate(k.a, k.pm)} />} />
          )}
          <KpiCard label="이월 비중" value={carry && pipA ? `${Math.round((carry.a / pipA) * 100)}%` : "-"} sub={carry && pipLy ? <span className="text-slate-500">전년 {Math.round((carry.ly / pipLy) * 100)}%</span> : undefined} />
        </div>
      </div>

      <Section title={yearly ? "월별 매출" : "일별 매출"} note={yearly ? "막대 = 올해 · 점 = 전년 · 선 = 목표" : "막대 = 실적(주말 진하게) · 점 = 전년 같은 날"}>
        <div className="flex h-28 items-end gap-[3px] px-2 pt-3">
          {(d.trend || []).map((x: any, i: number) => {
            const weekend = !yearly && (x.dow === 0 || x.dow === 6);
            return (
              <div key={i} className="relative flex flex-1 flex-col items-center justify-end" style={{ height: "100%" }}>
                {yearly && <div className="mb-0.5 text-[9px] font-bold tabular-nums text-slate-600">{(x.a / 1e8).toFixed(1)}</div>}
                <div className={`w-full rounded-t ${weekend ? "bg-slate-700" : "bg-slate-400"} ${yearly ? "bg-slate-700" : ""}`} style={{ height: `${(x.a / maxT) * 100}%` }} />
                {x.ly > 0 && <div className="absolute h-1.5 w-1.5 rounded-full bg-amber-500" style={{ bottom: `calc(${(x.ly / maxT) * 100}% - 3px)` }} />}
                {yearly && x.t > 0 && <div className="absolute w-full border-t-2 border-dashed border-rose-400" style={{ bottom: `${(x.t / maxT) * 100}%` }} />}
              </div>
            );
          })}
        </div>
        <div className="flex gap-[3px] px-2 pb-1">
          {(d.trend || []).map((x: any, i: number) => (
            <div key={i} className="flex-1 text-center text-[9px] text-slate-400">{yearly ? `${x.m}월` : x.d % 5 === 1 || x.d === 31 ? x.d : ""}</div>
          ))}
        </div>
        {yearly && (
          <div className="flex gap-[3px] px-2 pb-1.5">
            {(d.trend || []).map((x: any, i: number) => (
              <div key={i} className="flex-1 text-center text-[9.5px]"><Pct v={rate(x.a, x.ly)} /></div>
            ))}
          </div>
        )}
      </Section>

      <div className="grid grid-cols-2 gap-2">
        <Section title="형태별">
          <table className="w-full">
            <thead><tr><th className={`${TH} text-left`}>형태</th><th className={`${TH} text-right`}>매출</th><th className={`${TH} text-right`}>달성</th><th className={`${TH} text-right`}>전년비</th></tr></thead>
            <tbody>
              {(d.groups || []).map((g: any) => (
                <tr key={g.g} className="border-t border-slate-100">
                  <td className="px-1 py-1 text-[12px] font-bold">{g.g} <span className="text-[10px] font-normal text-slate-400">{g.n}곳</span></td>
                  <td className="px-1 py-1 text-right text-[12px] font-bold tabular-nums">{eok(g.a)}</td>
                  <td className="px-1 py-1 text-right text-[12px] tabular-nums">{g.t ? `${Math.round((g.a / g.t) * 100)}%` : "-"}</td>
                  <td className="px-1 py-1 text-right text-[12px]"><Pct v={rate(g.a, g.ly)} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
        <Section title="상품 구분 비중" note="오프라인 판매금액">
          <div className="px-2 pt-2">
            <div className="flex h-5 overflow-hidden rounded">
              {(d.mix || []).map((x: any) => (
                <div key={x.t} style={{ width: `${(x.a / (pipA || 1)) * 100}%`, background: TIER_COLOR[x.t] }} />
              ))}
            </div>
            <table className="mt-1 w-full">
              <thead><tr><th className={`${TH} text-left`}></th><th className={`${TH} text-right`}>비중</th><th className={`${TH} text-right`}>전년</th><th className={`${TH} text-right`}>금액</th></tr></thead>
              <tbody>
                {(d.mix || []).filter((x: any) => x.t !== "기타").map((x: any) => (
                  <tr key={x.t} className="border-t border-slate-100">
                    <td className="py-[3px] text-[11.5px] font-bold"><span className="mr-1 inline-block h-2 w-2 rounded-sm" style={{ background: TIER_COLOR[x.t] }} />{x.t}</td>
                    <td className="py-[3px] text-right text-[11.5px] font-black tabular-nums">{Math.round((x.a / (pipA || 1)) * 100)}%</td>
                    <td className="py-[3px] text-right text-[11px] tabular-nums text-slate-500">{pipLy ? `${Math.round((x.ly / pipLy) * 100)}%` : "-"}</td>
                    <td className="py-[3px] text-right text-[11px] tabular-nums text-slate-500">{eok(x.a)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="pb-1 pt-1 text-[10px] leading-4 text-slate-400">시즌별 {(d.seasons || []).slice(0, 6).map((s: any) => `${s.s} ${Math.round((s.a / (pipA || 1)) * 100)}%`).join(" · ")}</div>
          </div>
        </Section>
      </div>

      {yearly && (d.mixByMonth || []).length > 0 && (
        <Section title="월별 상품 구분 비중">
          <div className="flex gap-1 px-2 py-2">
            {d.mixByMonth.map((m: any) => {
              const tot = ["당시즌", "올해 지난 시즌", "러닝", "이월", "기타"].reduce((a, t) => a + (m[t] || 0), 0) || 1;
              return (
                <div key={m.m} className="flex flex-1 flex-col items-center">
                  <div className="flex h-20 w-full flex-col-reverse overflow-hidden rounded">
                    {["당시즌", "올해 지난 시즌", "러닝", "이월", "기타"].map((t) => <div key={t} style={{ height: `${((m[t] || 0) / tot) * 100}%`, background: TIER_COLOR[t] }} />)}
                  </div>
                  <div className="mt-0.5 text-[9.5px] font-bold text-amber-700">{Math.round(((m["이월"] || 0) / tot) * 100)}%</div>
                  <div className="text-[9px] text-slate-400">{m.m}월</div>
                </div>
              );
            })}
          </div>
          <div className="px-2 pb-1.5 text-[10px] text-slate-400">막대 아래 숫자 = 이월 비중</div>
        </Section>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Section title="📈 잘 팔린 카테고리" note="전년 대비 구성비↑"><CatTable rows={d.good || []} good /></Section>
        <Section title="📉 부진 카테고리" note="전년 대비 구성비↓"><CatTable rows={d.bad || []} good={false} /></Section>
      </div>

      {d.top?.length > 0 && (
        <Section title={`🏆 ${d.label} TOP 5 품번`} note="오프라인 판매금액">
          <div className="grid grid-cols-5 gap-2 p-2">
            {d.top.map((t: any, i: number) => (
              <div key={t.style} className="text-center">
                <div className="mx-auto w-fit"><ProductThumb styleCode={t.style} size={96} /></div>
                <div className="mt-1 text-[10.5px] font-bold leading-tight text-slate-800">{i + 1}. {t.name || t.style}</div>
                <div className="text-[10px] text-slate-400">{t.style}{t.also?.length ? <span className="text-violet-500"> +{t.also.length}</span> : ""}</div>
                <div className="text-[11px] font-black tabular-nums">{man(t.a)} · {t.q.toLocaleString("ko-KR")}장</div>
              </div>
            ))}
          </div>
        </Section>
      )}

      <Section title="매장별 실적" note={`매출 순 (형태별), 전년비 = ${yearly ? "작년 연간" : "작년 같은 달"}`}>
        <div className="grid grid-cols-2 gap-3">{storeCols.map((rows, i) => <StoreRows key={i} rows={rows} />)}</div>
      </Section>
      <div className="px-1 text-[9.5px] leading-4 text-slate-400">
        매출·매장 = ERP 매출(매출탭, 위탁 포함) · 상품 구분·카테고리·TOP = 오프라인팀 판매(PIP) · 당시즌 = 판매 시점 시즌 상품, 올해 지난 시즌 = 올해 상품 중 시즌 지난 것, 이월 = 작년 이전 상품(러닝 제외) · 카테고리 = 품목·복종, 구성비 변화(p)로 순위(새 매장 효과 제외)
      </div>
    </div>
  );
}
