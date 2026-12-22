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
