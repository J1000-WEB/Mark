"use client";

// MARK 2026-12-01 소천님: VMD 착장 지시 — 주차 고르기 → 슬롯(M1·M2·S1 + 여MQ1~3·남MQ1~3)마다 코디 한 벌(품번+컬러 여러 개)
//  품번 넣으면 이미지 + 매장별 사이즈 재고(S·M 없는 매장 위로) + 창고 투입가능 → 저장 → 판매 추이
import { useEffect, useState } from "react";
import ProductThumb from "@/components/ProductThumb";

// 2026-12-02 소천님: 칸 = M1·M2·S1(한 줄에 하나, 안에서 상품 두 개씩) + 그 밑에 여MQ1~3·남MQ1~3(마네킹)
const SLOTS = ["M1", "M2", "S1", "여MQ1", "여MQ2", "여MQ3", "남MQ1", "남MQ2", "남MQ3"] as const;
const KINDS = ["M", "S", "여MQ", "남MQ", "메인", "서브"] as const; // 메인·서브 = 예전 이름(읽기만)
const kindOf = (k: string) => KINDS.find((x) => new RegExp(`^${x}\\d{1,2}$`).test(k)) || "";
const slotOrder = (keys: string[]) => {
  const n = (k: string) => {
    const kind = kindOf(k);
    const base = { M: 0, 메인: 0, S: 100, 서브: 100, 여MQ: 200, 남MQ: 300 }[kind as string] ?? 999;
    return base + (parseInt(k.replace(/\D/g, ""), 10) || 0);
  };
  return [...new Set(keys)].filter((k) => kindOf(k)).sort((a, b) => n(a) - n(b));
};
// 칸 종류별 색
const SLOT_STYLE: Record<string, { tag: string; border: string; btn: string }> = {
  M: { tag: "bg-blue-600 text-white", border: "border-blue-200", btn: "bg-blue-600 hover:bg-blue-700" },
  메인: { tag: "bg-blue-600 text-white", border: "border-blue-200", btn: "bg-blue-600 hover:bg-blue-700" },
  S: { tag: "bg-slate-700 text-white", border: "border-slate-200", btn: "bg-slate-700 hover:bg-slate-800" },
  서브: { tag: "bg-slate-700 text-white", border: "border-slate-200", btn: "bg-slate-700 hover:bg-slate-800" },
  여MQ: { tag: "bg-pink-600 text-white", border: "border-pink-200", btn: "bg-pink-600 hover:bg-pink-700" },
  남MQ: { tag: "bg-teal-600 text-white", border: "border-teal-200", btn: "bg-teal-600 hover:bg-teal-700" },
};
const slotStyle = (k: string) => SLOT_STYLE[kindOf(k)] || SLOT_STYLE.S;
const isMq = (k: string) => kindOf(k).endsWith("MQ");
const itemKey = (i: { style: string; color: string }) => `${i.style}|${i.color}`;
type Item = { style: string; color: string; colorName?: string; name?: string; tag?: string; pic?: string };
type SlotInfo = { title?: string; chips?: string[]; note?: string };
type Meta = { store?: string; period?: string };
type StoreRow = { name: string; sizes: Record<string, number>; total: number; missing: string[]; canFill: string[]; sold: number; sellable: number; weeks: number | null; thin: boolean };
type Verdict = { level: "good" | "ok" | "low"; weeks: number | null; perStore: number };
type ColorInfo = {
  color: string; colorName: string; sizes: string[]; target: string[]; wh: Record<string, number>; storeTotal: number; missingStores: number; stores: StoreRow[];
  whTotal: number; sold: number; soldBySize: Record<string, number>; weekly: number; dpQty: number; sellable: number; verdict: Verdict;
  targetWeeks: Record<string, { stock: number; weeks: number | null }>; thinStores: number;
};
type SalesMeta = { from: string; to: string; days: number } | null;
const VERDICT = {
  good: { label: "재고 넉넉", cls: "bg-emerald-100 text-emerald-700" },
  ok: { label: "재고 빠듯", cls: "bg-amber-100 text-amber-700" },
  low: { label: "재고 부족", cls: "bg-rose-600 text-white" },
} as const;
function VerdictBadge({ v, small }: { v?: Verdict; small?: boolean }) {
  if (!v) return null;
  const m = VERDICT[v.level];
  return (
    <span className={`rounded font-black ${small ? "px-1.5 text-[10px]" : "px-2 py-0.5 text-xs"} ${m.cls}`} title={`디피 후 판매 여유 ${v.weeks == null ? "(최근 2주 판매 없음)" : `${v.weeks}주`} · 매장당 ${v.perStore}장`}>
      {m.label}
      {v.weeks != null ? ` · ${v.weeks}주` : ""}
    </span>
  );
}
type Lookup = { style: string; productName: string; colors: ColorInfo[]; storeCount: number };

const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
};
const mondayOf = (d: string) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
const md = (d: string) => `${+d.slice(5, 7)}/${+d.slice(8, 10)}`;
// 주차 이름 = 그 주 목요일이 속한 달 기준(회의 탭과 같음)
const DOW = ["일", "월", "화", "수", "목", "금", "토"];
const mdDow = (d: string) => `${+d.slice(5, 7)}.${+d.slice(8, 10)}(${DOW[new Date(`${d}T00:00:00Z`).getUTCDay()]})`;
// 적용기간 기본값 = 지시 주 월요일 ~ 다음 주 일요일(착장 2주 유지)
const defaultPeriod = (monday: string) => `${mdDow(monday)} – ${mdDow(addDays(monday, 13))}`;
function weekLabel(monday: string) {
  const thu = addDays(monday, 3);
  const n = Math.ceil(+thu.slice(8, 10) / 7);
  return `${+thu.slice(5, 7)}월 ${n}주차 (${md(monday)}~${md(addDays(monday, 6))})`;
}
const num = (n: number) => Math.round(n || 0).toLocaleString("ko-KR");
const emptySlots = () => Object.fromEntries(SLOTS.map((s) => [s, [] as Item[]])) as Record<string, Item[]>;

export default function VmdOutfitBoard() {
  const [week, setWeek] = useState(mondayOf(kstToday()));
  const [slots, setSlots] = useState<Record<string, Item[]>>(emptySlots());
  const [memo, setMemo] = useState("");
  const [slotInfo, setSlotInfo] = useState<Record<string, SlotInfo>>({}); // 칸 소제목·컬러칩·하단 문구
  const [meta, setMeta] = useState<Meta>({});
  const [pptBusy, setPptBusy] = useState(false);
  const [savedAt, setSavedAt] = useState("");
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadingDoc, setLoadingDoc] = useState(false);
  const [history, setHistory] = useState<{ week: string; savedAt: string; count: number }[]>([]);
  const [info, setInfo] = useState<Record<string, Lookup>>({}); // 품번 → 재고 조회 결과
  const [asOf, setAsOf] = useState({ stock: "", wh: "" });
  const [salesMeta, setSalesMeta] = useState<SalesMeta>(null);
  const [opened, setOpened] = useState<string[]>([]); // 재고 펼친 품번|컬러(아래 재고 카드)
  const [msg, setMsg] = useState("");

  async function fetchStyles(styles: string[]) {
    const need = [...new Set(styles.map((s) => s.toUpperCase()))].filter((s) => s && !info[s]);
    if (!need.length) return;
    const j = await fetch(`/api/vmd-outfit?style=${encodeURIComponent(need.join(","))}`, { cache: "no-store" }).then((r) => r.json());
    if (!j.ok) throw new Error(j.error || "재고 조회 실패");
    setInfo((o) => ({ ...o, ...Object.fromEntries(j.items.map((it: Lookup) => [it.style, it])) }));
    setAsOf({ stock: j.stockAsOf, wh: j.whAsOf });
    if (j.sales) setSalesMeta(j.sales);
  }

  const loadHistory = () =>
    fetch("/api/vmd-outfit?list=1", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => j.ok && setHistory(j.items))
      .catch(() => {});
  useEffect(() => {
    loadHistory();
  }, []);

  useEffect(() => {
    let alive = true;
    setLoadingDoc(true);
    setMsg("");
    fetch(`/api/vmd-outfit?week=${week}`, { cache: "no-store" })
      .then((r) => r.json())
      .then(async (j) => {
        if (!alive) return;
        const doc = j.doc;
        const s = emptySlots();
        if (doc) for (const k of slotOrder([...SLOTS, ...Object.keys(doc.slots || {})])) s[k] = doc.slots?.[k] || [];
        setSlots(s);
        setMemo(doc?.memo || "");
        setSlotInfo(doc?.slotInfo || {});
        setMeta(doc?.meta || {});
        setSavedAt(doc?.savedAt || "");
        setDirty(false);
        setOpened([]);
        const styles = Object.values(s).flatMap((l) => l.map((i) => i.style));
        if (styles.length) await fetchStyles(styles).catch((e) => setMsg(String(e.message || e)));
      })
      .finally(() => alive && setLoadingDoc(false));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [week]);

  async function save() {
    setSaving(true);
    try {
      const j = await fetch("/api/vmd-outfit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ week, slots, slotInfo, meta, memo }) }).then((r) => r.json());
      if (!j.ok) throw new Error(j.error);
      setSavedAt(j.savedAt);
      setDirty(false);
      loadHistory();
      setTrendKey((k) => k + 1);
    } catch (e: any) {
      setMsg(`저장 실패: ${e?.message || e}`);
    }
    setSaving(false);
  }

  const addItem = (slot: string, it: Item) => {
    setSlots((s) => (s[slot].some((x) => x.style === it.style && x.color === it.color) ? s : { ...s, [slot]: [...s[slot], it] }));
    setDirty(true);
    setOpened((o) => (o.includes(itemKey(it)) ? o : [...o, itemKey(it)])); // 넣으면 재고 카드 바로 펼침
  };
  const toggleOpen = (k: string) =>
    setOpened((o) => {
      if (o.includes(k)) return o.filter((x) => x !== k);
      // 펼치면 아래 재고 카드로 바로 이동
      setTimeout(() => document.querySelector(`[data-stock-card="${CSS.escape(k)}"]`)?.scrollIntoView({ behavior: "smooth", block: "start" }), 150);
      return [...o, k];
    });
  const addSlot = (kind: "M" | "S" | "여MQ" | "남MQ") => {
    setSlots((s) => {
      let n = 1;
      while (s[`${kind}${n}`]) n++;
      return { ...s, [`${kind}${n}`]: [] };
    });
    setDirty(true);
  };
  const removeSlot = (slot: string) => {
    setSlots((s) => {
      const c = { ...s };
      delete c[slot];
      return c;
    });
    setDirty(true);
  };
  const order = slotOrder(Object.keys(slots));
  const setInfoOf = (slot: string, v: SlotInfo) => {
    setSlotInfo((o) => ({ ...o, [slot]: v }));
    setDirty(true);
  };
  // 2026-12-02 소천님: 넣은 상품의 컬러를 칸 안에서 바로 바꿈(태그는 그대로, 같은 품번+컬러가 이미 있으면 안 바꿈)
  const setColor = (slot: string, i: number, color: string, colorName: string) => {
    setSlots((s) => {
      const list = s[slot];
      if (list.some((x, k) => k !== i && x.style === list[i].style && x.color === color)) return s;
      const old = list[i];
      setOpened((o) => o.map((k) => (k === itemKey(old) ? itemKey({ style: old.style, color }) : k)));
      return { ...s, [slot]: list.map((x, k) => (k === i ? { ...x, color, colorName, pic: undefined } : x)) };
    });
    setDirty(true);
  };
  const setPic = (slot: string, i: number, pic: string) => {
    setSlots((s) => ({ ...s, [slot]: s[slot].map((x, k) => (k === i ? { ...x, pic: pic || undefined } : x)) }));
    setDirty(true);
  };
  const setTag = (slot: string, i: number, tag: string) => {
    setSlots((s) => ({ ...s, [slot]: s[slot].map((x, k) => (k === i ? { ...x, tag } : x)) }));
    setDirty(true);
  };
  // VMD 가이드 PPT(지금 화면 그대로 — 저장 안 해도 됨)
  async function downloadPpt() {
    setPptBusy(true);
    setMsg("");
    try {
      const r = await fetch("/api/vmd-outfit/ppt", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ week, slots, slotInfo, meta, memo }) });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || `PPT 만들기 실패 (${r.status})`);
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `VM가이드_${weekLabel(week).split(" (")[0].replace(/\s/g, "")}.pptx`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch (e: any) {
      setMsg(String(e?.message || e));
    }
    setPptBusy(false);
  }
  // 펼친 재고 카드 = 착장 칸 순서대로
  const openList = order.flatMap((slot) => slots[slot].filter((it) => opened.includes(itemKey(it))).map((it) => ({ slot, it })));
  const allItems = order.flatMap((slot) => slots[slot]);
  const removeItem = (slot: string, i: number) => {
    setSlots((s) => ({ ...s, [slot]: s[slot].filter((_, k) => k !== i) }));
    setDirty(true);
  };

  const colorInfo = (style: string, color: string) => info[style]?.colors.find((c) => c.color === color);
  const [trendKey, setTrendKey] = useState(0);

  return (
    <div className="mt-4 space-y-4">
      {/* 머리: 주차 */}
      <div className="flex flex-wrap items-end gap-3">
        <div>
          <div className="text-xs font-bold text-slate-400">VMD 착장 지시</div>
          <h1 className="text-2xl font-black text-slate-900">{weekLabel(week)}</h1>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <button type="button" onClick={() => setWeek(addDays(week, -7))} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-black">◀ 전주</button>
          <input type="date" value={week} onChange={(e) => e.target.value && setWeek(mondayOf(e.target.value))} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-bold" />
          <button type="button" onClick={() => setWeek(addDays(week, 7))} className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-black">다음주 ▶</button>
          <button type="button" disabled={pptBusy || !Object.values(slots).some((l) => l.length)} onClick={downloadPpt} className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm font-black text-slate-700 disabled:opacity-40">
            {pptBusy ? "PPT 만드는 중…" : "📑 가이드 PPT"}
          </button>
          <button type="button" disabled={saving || !dirty} onClick={save} className="rounded-xl bg-slate-900 px-4 py-2 text-sm font-black text-white disabled:opacity-40">
            {saving ? "저장 중…" : dirty ? "💾 이 주차로 저장" : "저장됨"}
          </button>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
        {savedAt ? <span>마지막 저장 {savedAt}</span> : <span>아직 저장 안 된 주차예요</span>}
        {asOf.stock && <span>· 매장 재고 {asOf.stock} 기준</span>}
        {asOf.wh && <span>· 창고 가용 {asOf.wh} 기준</span>}
        {salesMeta && <span>· 판매 {md(salesMeta.from)}~{md(salesMeta.to)} 오프라인 2주</span>}
        {loadingDoc && <span className="font-bold text-blue-500">불러오는 중…</span>}
        {msg && <span className="font-bold text-rose-600">{msg}</span>}
      </div>
      {history.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-slate-400">저장된 주차</span>
          {history.map((h) => (
            <button key={h.week} type="button" onClick={() => setWeek(h.week)} className={`rounded-full px-2.5 py-1 text-[11px] font-bold ${h.week === week ? "bg-slate-900 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"}`}>
              {weekLabel(h.week).split(" (")[0]} · {h.count}개
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 rounded-xl bg-white px-3 py-2 text-xs ring-1 ring-slate-200">
        <span className="font-black text-slate-500">PPT 정보</span>
        <label className="flex items-center gap-1">
          매장 도면
          <input
            value={meta.store ?? ""}
            onChange={(e) => {
              setMeta({ ...meta, store: e.target.value });
              setDirty(true);
            }}
            placeholder="LF 광양점"
            className="w-28 rounded-lg border border-slate-200 px-2 py-1"
          />
        </label>
        <label className="flex items-center gap-1">
          적용기간
          <input
            value={meta.period ?? ""}
            onChange={(e) => {
              setMeta({ ...meta, period: e.target.value });
              setDirty(true);
            }}
            placeholder={defaultPeriod(week)}
            className="w-44 rounded-lg border border-slate-200 px-2 py-1"
          />
        </label>
        <span className="text-slate-400">비우면 기본값 · 칸마다 소제목·컬러칩·하단 문구, 상품마다 필수/코디/예시(마네킹은 TOP/IN)</span>
      </div>

      {/* 착장 칸: M·S는 한 줄에 하나(안에서 상품 두 개씩), 그 밑에 여MQ·남MQ는 한 줄에 셋 */}
      <div className="space-y-3">
        {order.filter((k) => !isMq(k)).map((slot) => (
          <SlotCard
            key={slot}
            slot={slot}
            items={slots[slot]}
            colorInfo={colorInfo}
            productName={(s) => info[s]?.productName || ""}
            opened={opened}
            onToggle={toggleOpen}
            slotInfo={slotInfo[slot] || {}}
            onInfo={(v) => setInfoOf(slot, v)}
            onTag={(i, tg) => setTag(slot, i, tg)}
            onColor={(i, c, n) => setColor(slot, i, c, n)}
            onPic={(i, u) => setPic(slot, i, u)}
            onRemoveSlot={!(SLOTS as readonly string[]).includes(slot) && !slots[slot].length ? () => removeSlot(slot) : undefined}
            onRemove={(i) => removeItem(slot, i)}
            onAdd={(it) => addItem(slot, it)}
            fetchStyles={fetchStyles}
            info={info}
            cols={2}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => addSlot("M")} className="rounded-xl border border-dashed border-blue-300 bg-white px-3 py-1.5 text-xs font-black text-blue-700 hover:bg-blue-50">
          + M 칸 추가
        </button>
        <button type="button" onClick={() => addSlot("S")} className="rounded-xl border border-dashed border-slate-300 bg-white px-3 py-1.5 text-xs font-black text-slate-600 hover:bg-slate-50">
          + S 칸 추가
        </button>
      </div>
      {(["여MQ", "남MQ"] as const).map((kind) => (
        <div key={kind}>
          <div className="mb-1.5 flex items-center gap-2">
            <span className={`text-sm font-black ${kind === "여MQ" ? "text-pink-700" : "text-teal-700"}`}>{kind === "여MQ" ? "👗 여자 마네킹" : "🧥 남자 마네킹"}</span>
            <button type="button" onClick={() => addSlot(kind)} className="rounded-lg border border-dashed border-slate-300 bg-white px-2 py-0.5 text-[11px] font-black text-slate-500 hover:bg-slate-50">
              + {kind} 추가
            </button>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            {order
              .filter((k) => kindOf(k) === kind)
              .map((slot) => (
                <SlotCard
                  key={slot}
                  slot={slot}
                  items={slots[slot]}
                  colorInfo={colorInfo}
                  productName={(s) => info[s]?.productName || ""}
                  opened={opened}
                  onToggle={toggleOpen}
                  slotInfo={slotInfo[slot] || {}}
                  onInfo={(v) => setInfoOf(slot, v)}
                  onTag={(i, tg) => setTag(slot, i, tg)}
            onColor={(i, c, n) => setColor(slot, i, c, n)}
            onPic={(i, u) => setPic(slot, i, u)}
                  onRemoveSlot={!(SLOTS as readonly string[]).includes(slot) && !slots[slot].length ? () => removeSlot(slot) : undefined}
                  onRemove={(i) => removeItem(slot, i)}
                  onAdd={(it) => addItem(slot, it)}
                  fetchStyles={fetchStyles}
                  info={info}
                  cols={1}
                />
              ))}
          </div>
        </div>
      ))}

      <div>
        <div className="mb-1 text-xs font-bold text-slate-500">메모</div>
        <textarea
          value={memo}
          onChange={(e) => {
            setMemo(e.target.value);
            setDirty(true);
          }}
          rows={2}
          placeholder="이번 주 착장 포인트, 매장 전달 사항 등"
          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm"
        />
      </div>

      {/* 재고 상황 카드(펼친 것만, 각각 독립된 칸) */}
      {allItems.length > 0 && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-base font-black">📦 재고 상황</div>
            <span className="text-xs text-slate-400">{openList.length ? `${openList.length}개 펼침` : "착장 상품의 \"재고 펼치기\"를 누르면 여기에 카드로 나와요"}</span>
            <div className="ml-auto flex gap-1">
              <button type="button" onClick={() => setOpened(allItems.map(itemKey))} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-black text-slate-700">
                전체 펼치기
              </button>
              <button type="button" onClick={() => setOpened([])} className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-black text-slate-700">
                전체 접기
              </button>
            </div>
          </div>
          {openList.map(({ slot, it }) =>
            info[it.style] ? (
              <div key={`${slot}|${itemKey(it)}`} data-stock-card={itemKey(it)} className="scroll-mt-24">
              <StockDetail slot={slot} look={info[it.style]} color={it.color} onClose={() => toggleOpen(itemKey(it))} />
              </div>
            ) : (
              <div key={`${slot}|${itemKey(it)}`} data-stock-card={itemKey(it)} className="scroll-mt-24 rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-400">
                {it.style} {it.color} 재고 불러오는 중… (판매까지 읽어서 처음엔 30초쯤 걸려요)
              </div>
            ),
          )}
        </div>
      )}

    </div>
  );
}

function SlotCard({
  slot,
  items,
  colorInfo,
  productName,
  opened,
  onToggle,
  slotInfo,
  onInfo,
  onTag,
  onColor,
  onPic,
  onRemoveSlot,
  onRemove,
  onAdd,
  fetchStyles,
  info,
  cols = 1,
}: {
  slot: string;
  items: Item[];
  colorInfo: (s: string, c: string) => ColorInfo | undefined;
  productName: (s: string) => string;
  opened: string[];
  onToggle: (k: string) => void;
  slotInfo: SlotInfo;
  onInfo: (v: SlotInfo) => void;
  onTag: (i: number, tag: string) => void;
  onColor: (i: number, color: string, colorName: string) => void;
  onPic: (i: number, url: string) => void;
  onRemoveSlot?: () => void;
  onRemove: (i: number) => void;
  onAdd: (it: Item) => void;
  fetchStyles: (s: string[]) => Promise<void>;
  info: Record<string, Lookup>;
  cols?: 1 | 2;
}) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [picking, setPicking] = useState<string>(""); // 컬러 고르는 중인 품번
  const [picOpen, setPicOpen] = useState<string>(""); // PPT 사진 고르는 중인 상품(itemKey)
  const [addingRaw, setAdding] = useState(false); // "+ 상품 추가" 눌러야 입력칸(빈 칸은 바로 입력칸)
  const adding = addingRaw || items.length === 0;
  const st = slotStyle(slot);

  async function lookup() {
    const s = q.trim().toUpperCase();
    if (!s) return;
    setBusy(true);
    setErr("");
    try {
      await fetchStyles([s]);
      setPicking(s);
    } catch (e: any) {
      setErr(String(e?.message || e));
    }
    setBusy(false);
  }
  const look = picking ? info[picking] : null;

  return (
    <div className={`min-w-0 rounded-2xl border bg-white p-3 shadow-sm ${st.border}`}>
      <div className="mb-2 flex items-center gap-2">
        <span className={`rounded-lg px-2 py-0.5 text-sm font-black ${st.tag}`}>{slot}</span>
        <span className="text-xs text-slate-400">{items.length ? `${items.length}개 상품` : "비어 있어요"}</span>
        <div className="ml-auto flex items-center gap-1.5">
          {onRemoveSlot && (
            <button type="button" onClick={onRemoveSlot} className="text-xs text-slate-300 hover:text-rose-500" title="빈 칸 지우기">
              칸 지우기
            </button>
          )}
          <button
            type="button"
            onClick={() => setAdding(true)}
            className={`rounded-lg px-2.5 py-1 text-xs font-black text-white ${st.btn}`}
          >
            + 상품 추가
          </button>
        </div>
      </div>
      {/* PPT용: 소제목·컬러칩(M·S만) + 하단 문구 */}
      <div className="mb-2 flex flex-wrap items-center gap-1.5 text-xs">
        {!isMq(slot) && (
          <>
            <input
              value={slotInfo.title ?? ""}
              onChange={(e) => onInfo({ ...slotInfo, title: e.target.value })}
              placeholder="소제목 (예: NORDIC LINE UP)"
              className="w-44 rounded-lg border border-slate-200 px-2 py-1"
            />
            <span className="ml-1 font-bold text-slate-400">컬러칩</span>
            {(slotInfo.chips || []).map((c, k) => (
              <button
                key={k}
                type="button"
                title={`#${c} 빼기`}
                onClick={() => onInfo({ ...slotInfo, chips: (slotInfo.chips || []).filter((_, j) => j !== k) })}
                className="h-5 w-7 rounded border border-slate-300"
                style={{ background: `#${c}` }}
              />
            ))}
            {(slotInfo.chips || []).length < 8 && (
              <label className="relative flex h-5 w-7 cursor-pointer items-center justify-center rounded border border-dashed border-slate-300 text-slate-400" title="컬러칩 추가">
                +
                <input
                  type="color"
                  className="absolute inset-0 cursor-pointer opacity-0"
                  onChange={(e) => onInfo({ ...slotInfo, chips: [...(slotInfo.chips || []), e.target.value.replace("#", "").toUpperCase()] })}
                />
              </label>
            )}
          </>
        )}
        <input
          value={slotInfo.note ?? ""}
          onChange={(e) => onInfo({ ...slotInfo, note: e.target.value })}
          placeholder={isMq(slot) ? "하단 문구 (기본: FW 신상 및 시즌 상품연출)" : "하단 문구 (예: 대표 룩 : CT507+KC536)"}
          className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1"
        />
      </div>
      <div className={`grid gap-1.5 ${cols === 2 ? "lg:grid-cols-2" : ""}`}>
        {items.map((it, i) => {
          const ci = colorInfo(it.style, it.color);
          const on = opened.includes(itemKey(it));
          return (
            <div key={itemKey(it)} className={`min-w-0 rounded-xl border px-2 py-1.5 ${on ? "border-blue-300 bg-blue-50/60" : "border-slate-100"}`}>
            <div className="flex items-center gap-2">
              <ProductThumb styleCode={it.style} color={it.color} size={cols === 2 ? 120 : 100} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-black">
                  {it.style} <span className="text-slate-500">{it.color}</span> <span className="font-normal text-slate-400">{it.colorName || ci?.colorName}</span>
                </div>
                <div className="flex items-center gap-1.5">
                  <select
                    value={it.tag || ""}
                    onChange={(e) => onTag(i, e.target.value)}
                    className={`rounded border px-1 py-0.5 text-[10px] font-black ${it.tag === "필수" ? "border-emerald-300 bg-emerald-50 text-emerald-700" : it.tag ? "border-slate-300 bg-slate-50 text-slate-700" : "border-slate-200 text-slate-400"}`}
                    title="PPT 태그"
                  >
                    <option value="">태그 없음</option>
                    {(isMq(slot) ? ["TOP", "IN"] : ["필수", "코디", "예시"]).map((x) => (
                      <option key={x} value={x}>
                        {x}
                      </option>
                    ))}
                  </select>
                  <div className="truncate text-[11px] text-slate-500">{it.name || productName(it.style)}</div>
                </div>
                {ci ? (
                  <div className="mt-0.5 flex flex-wrap gap-1 text-[10px] font-bold">
                    {ci.missingStores ? <span className="rounded bg-rose-100 px-1.5 text-rose-700">{ci.target.join("·")} 없는 매장 {ci.missingStores}곳</span> : <span className="rounded bg-emerald-100 px-1.5 text-emerald-700">전 매장 {ci.target.join("·")} 있음</span>}
                    <span className="rounded bg-slate-100 px-1.5 text-slate-600">창고 {ci.target.map((s) => `${s} ${num(ci.wh[s] || 0)}`).join(" · ")}</span>
                    <VerdictBadge v={ci.verdict} small />
                    <span className="rounded bg-slate-100 px-1.5 text-slate-600">2주 판매 {num(ci.sold)}</span>
                  </div>
                ) : (
                  <div className="text-[10px] text-slate-300">재고 불러오는 중…</div>
                )}
                {/* 컬러 탭: 누르면 이 상품 컬러를 바로 바꿈 */}
                {(info[it.style]?.colors.length || 0) > 1 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {info[it.style].colors.map((c) => (
                      <button
                        key={c.color}
                        type="button"
                        onClick={() => c.color !== it.color && onColor(i, c.color, c.colorName)}
                        title={`${c.colorName} · ${c.verdict ? VERDICT[c.verdict.level].label : ""}`}
                        className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                          c.color === it.color
                            ? "bg-slate-900 text-white"
                            : c.verdict?.level === "low"
                              ? "bg-white text-rose-600 ring-1 ring-rose-200 hover:ring-rose-400"
                              : "bg-white text-slate-600 ring-1 ring-slate-200 hover:ring-blue-400"
                        }`}
                      >
                        {c.color}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onToggle(itemKey(it))}
                className={`shrink-0 rounded-lg px-2 py-1 text-[11px] font-black ${on ? "bg-blue-600 text-white" : "bg-slate-100 text-slate-700 hover:bg-slate-200"}`}
              >
                {on ? "재고 접기" : "재고 펼치기"}
              </button>
              <button
                type="button"
                onClick={() => onRemove(i)}
                className="rounded-lg px-1.5 text-slate-300 hover:bg-rose-50 hover:text-rose-500"
                title="빼기"
              >
                ✕
              </button>
            </div>
            <button
              type="button"
              onClick={() => setPicOpen(picOpen === itemKey(it) ? "" : itemKey(it))}
              className={`mt-1 rounded-md px-2 py-0.5 text-[10px] font-black ${it.pic ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}
            >
              📷 PPT 사진 {it.pic ? "(직접 고름)" : "(자동: 제품컷 첫 장)"} {picOpen === itemKey(it) ? "▲" : "▼"}
            </button>
            {picOpen === itemKey(it) && <PicPicker style={it.style} color={it.color} value={it.pic || ""} onPick={(u) => onPic(i, u)} />}
            </div>
          );
        })}
      </div>
      {!adding ? null : (
      <div className="mt-2 flex gap-1.5">
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && lookup()}
          placeholder="품번 입력 (예: GF7LKC501)"
          className="min-w-0 flex-1 rounded-lg border border-slate-200 px-2 py-1.5 text-sm uppercase"
        />
        <button type="button" onClick={lookup} disabled={busy} className="rounded-lg bg-slate-100 px-3 text-sm font-black text-slate-700 disabled:opacity-50">
          {busy ? "조회 중…" : "조회"}
        </button>
        {items.length > 0 && (
          <button
            type="button"
            onClick={() => {
              setAdding(false);
              setPicking("");
              setQ("");
            }}
            className="rounded-lg px-2 text-xs text-slate-400"
          >
            취소
          </button>
        )}
      </div>
      )}
      {err && <div className="mt-1 text-xs font-bold text-rose-600">{err}</div>}
      {look && (
        <div className="mt-2 rounded-xl bg-slate-50 p-2">
          <div className="mb-1 flex items-center gap-2">
            <ProductThumb styleCode={look.style} size={72} />
            <div className="text-xs">
              <div className="font-black">{look.style}</div>
              <div className="text-slate-500">{look.productName || "상품명 없음"}</div>
            </div>
            <button type="button" onClick={() => setPicking("")} className="ml-auto text-xs text-slate-400">닫기</button>
          </div>
          {look.colors.length ? (
            <div className="flex flex-wrap gap-1">
              <span className="w-full text-[11px] text-slate-400">컬러를 누르면 이 칸에 들어가요(여러 개 넣을 수 있어요)</span>
              {look.colors.map((c) => (
                <button
                  key={c.color}
                  type="button"
                  onClick={() => {
                    if (c.verdict?.level === "low" && !window.confirm(`${look.style} ${c.color}는 디피하고 나면 팔 재고가 부족해요(${c.verdict.weeks == null ? `매장당 ${c.verdict.perStore}장` : `${c.verdict.weeks}주치`}). 그래도 넣을까요?`)) return;
                    onAdd({ style: look.style, color: c.color, colorName: c.colorName, name: look.productName });
                    setPicking("");
                    setQ("");
                    setAdding(false);
                  }}
                  className="flex items-center gap-2 rounded-lg bg-white p-1.5 pr-2 text-left text-xs font-bold ring-1 ring-slate-200 hover:ring-blue-400"
                >
                  <ProductThumb styleCode={look.style} color={c.color} size={64} />
                  <div className="space-y-0.5">
                    <div>
                      {c.color} <span className="font-normal text-slate-400">{c.colorName}</span>
                    </div>
                    <div className="font-normal text-slate-500">
                      매장 {num(c.storeTotal)}
                      {c.missingStores ? <span className="ml-1 text-rose-600">({c.target.join("·")} 없음 {c.missingStores})</span> : null}
                    </div>
                    <VerdictBadge v={c.verdict} small />
                  </div>
                </button>
              ))}
            </div>
          ) : (
            <div className="text-xs text-rose-600">이 품번은 매장·창고 재고가 없어요(품번을 확인해 주세요).</div>
          )}
        </div>
      )}
    </div>
  );
}

function StockDetail({ slot, look, color, onClose }: { slot: string; look: Lookup; color: string; onClose: () => void }) {
  const [view, setView] = useState(color); // 카드 안에서 다른 컬러도 볼 수 있음(착장은 그대로)
  const onColor = setView;
  const ci = look.colors.find((c) => c.color === view) || look.colors[0];
  const [onlyMissing, setOnlyMissing] = useState(false);
  if (!ci) return null;
  const rows = onlyMissing ? ci.stores.filter((s) => s.missing.length) : ci.stores;
  const tot = Object.fromEntries(ci.sizes.map((s) => [s, ci.stores.reduce((a, r) => a + (r.sizes[s] || 0), 0)]));
  const fillStores = ci.stores.filter((r) => r.missing.length && r.canFill.length === r.missing.length);
  const partStores = ci.stores.filter((r) => r.missing.length && r.canFill.length && r.canFill.length < r.missing.length);
  const rtStores = ci.stores.filter((r) => r.missing.length && !r.canFill.length);
  const thin = ci.stores.filter((r) => r.thin && r.total > 0 && !r.missing.length);
  const st = slotStyle(slot);
  const short = (n: string) => n.replace(/^오프라인_/, "");
  return (
    <div className={`rounded-2xl border-2 bg-white p-4 shadow-sm ${ci.verdict?.level === "low" ? "border-rose-200" : st.border}`}>
      {/* 카드 머리: 어느 착장 칸인지 + 대응 요약 + 닫기 */}
      <div className="mb-3 flex flex-wrap items-center gap-2 border-b border-slate-100 pb-2">
        <span className={`rounded-lg px-2 py-0.5 text-xs font-black ${st.tag}`}>{slot}</span>
        <span className="text-sm font-black">
          {look.style} {color}
        </span>
        {view !== color && <span className="text-[11px] text-amber-600">({ci.color} 컬러 보는 중 · 착장은 {color})</span>}
        <VerdictBadge v={ci.verdict} />
        <button type="button" onClick={onClose} className="ml-auto rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-black text-slate-600 hover:bg-slate-200">
          접기 ✕
        </button>
      </div>
      <div className="mb-3 grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <ActionBox tone="emerald" title={`창고에서 투입 (${fillStores.length}곳)`} names={fillStores.map((r) => `${short(r.name)} ${r.canFill.join("·")}`)} empty="없음" />
        <ActionBox tone="amber" title={`일부만 창고 투입 (${partStores.length}곳)`} names={partStores.map((r) => `${short(r.name)} ${r.canFill.join("·")}만 · ${r.missing.filter((x) => !r.canFill.includes(x)).join("·")} RT`)} empty="없음" />
        <ActionBox tone="rose" title={`RT 필요 (${rtStores.length}곳)`} names={rtStores.map((r) => `${short(r.name)} ${r.missing.join("·")}`)} empty="없음" />
        <ActionBox tone="slate" title={`디피 빼면 3장 미만 (${thin.length}곳)`} names={thin.map((r) => `${short(r.name)} ${r.sellable}장`)} empty="없음" />
      </div>
      <div className="flex flex-wrap items-start gap-3">
        <ProductThumb styleCode={look.style} color={ci.color} size={180} />
        <div>
          <div className="text-lg font-black">
            {look.style} <span className="text-slate-500">{ci.color}</span> <span className="text-sm font-bold text-slate-400">{ci.colorName}</span>
          </div>
          <div className="text-sm text-slate-500">{look.productName}</div>
          <div className="mt-1 flex flex-wrap gap-1">
            {look.colors.map((c) => (
              <button key={c.color} type="button" onClick={() => onColor(c.color)} className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${c.color === ci.color ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"}`}>
                {c.color}
              </button>
            ))}
          </div>
          <div className="mt-2 text-xs">
            <span className="font-bold text-slate-500">창고 가용(오프)</span>{" "}
            {ci.sizes.map((s) => (
              <span key={s} className={`ml-1 rounded px-1.5 py-0.5 font-black ${ci.target.includes(s) ? ((ci.wh[s] || 0) > 0 ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700") : "bg-slate-100 text-slate-600"}`}>
                {s} {num(ci.wh[s] || 0)}
              </span>
            ))}
          </div>
        </div>
        <StockSummary ci={ci} storeCount={ci.stores.length} />
        <div className="ml-auto text-right text-xs">
          <div className={`text-base font-black ${ci.missingStores ? "text-rose-600" : "text-emerald-600"}`}>
            {ci.target.join("·")} 없는 매장 {ci.missingStores} / {ci.stores.length}
          </div>
          <label className="mt-1 inline-flex items-center gap-1 text-slate-500">
            <input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} /> 없는 매장만
          </label>
        </div>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-slate-500">
            <tr>
              <th className="px-2 py-1.5 text-left font-black">매장</th>
              {ci.sizes.map((s) => (
                <th key={s} className={`px-2 py-1.5 text-right font-black ${ci.target.includes(s) ? "text-slate-900" : ""}`}>
                  {s}
                  {ci.target.includes(s) ? " ★" : ""}
                </th>
              ))}
              <th className="px-2 py-1.5 text-right font-black">합계</th>
              <th className="px-2 py-1.5 text-right font-black" title="최근 2주 이 매장 판매">2주 판매</th>
              <th className="px-2 py-1.5 text-right font-black" title="디피(착장 사이즈 1장씩) 빼고 남는 재고 ÷ 이 매장 주판매">디피 후 주수</th>
              <th className="px-2 py-1.5 text-left font-black">착장({ci.target.join("·")})</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.name} className={`border-t border-slate-100 ${r.missing.length ? "bg-rose-50/60" : ""}`}>
                <td className="whitespace-nowrap px-2 py-1.5 font-bold">{r.name.replace(/^오프라인_/, "")}</td>
                {ci.sizes.map((s) => (
                  <td key={s} className={`px-2 py-1.5 text-right tabular-nums ${(r.sizes[s] || 0) <= 0 ? (ci.target.includes(s) ? "font-black text-rose-600" : "text-slate-300") : ""}`}>
                    {num(r.sizes[s] || 0)}
                  </td>
                ))}
                <td className="px-2 py-1.5 text-right font-black tabular-nums">{num(r.total)}</td>
                <td className="px-2 py-1.5 text-right tabular-nums">{r.sold ? num(r.sold) : <span className="text-slate-300">0</span>}</td>
                <td className={`px-2 py-1.5 text-right tabular-nums ${r.weeks != null && r.weeks < 2 ? "font-black text-rose-600" : r.weeks != null && r.weeks < 3 ? "font-bold text-amber-600" : ""}`}>
                  {r.weeks != null ? `${r.weeks}주` : <span className="text-slate-300">—</span>}
                </td>
                <td className="whitespace-nowrap px-2 py-1.5">
                  {r.missing.length ? (
                    <>
                      <span className="font-black text-rose-600">{r.missing.join("·")} 없음</span>
                      {r.canFill.length ? (
                        <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 font-bold text-emerald-700">창고 투입가능 {r.canFill.join("·")}</span>
                      ) : (
                        <span className="ml-1 rounded bg-slate-100 px-1.5 py-0.5 font-bold text-slate-500">창고도 없음 → RT 필요</span>
                      )}
                    </>
                  ) : (
                    <span className="text-emerald-600">OK</span>
                  )}
                  {r.thin && r.total > 0 && <span className="ml-1 rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-700">디피 빼면 {r.sellable}장</span>}
                </td>
              </tr>
            ))}
            <tr className="border-t-2 border-slate-200 bg-slate-50 font-black">
              <td className="px-2 py-1.5">매장 합계</td>
              {ci.sizes.map((s) => (
                <td key={s} className="px-2 py-1.5 text-right tabular-nums">{num(tot[s])}</td>
              ))}
              <td className="px-2 py-1.5 text-right tabular-nums">{num(ci.storeTotal)}</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{num(ci.sold)}</td>
              <td />
              <td />
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function ActionBox({ tone, title, names, empty }: { tone: "emerald" | "amber" | "rose" | "slate"; title: string; names: string[]; empty: string }) {
  const c = { emerald: "border-emerald-200 bg-emerald-50 text-emerald-800", amber: "border-amber-200 bg-amber-50 text-amber-800", rose: "border-rose-200 bg-rose-50 text-rose-800", slate: "border-slate-200 bg-slate-50 text-slate-700" }[tone];
  return (
    <div className={`rounded-xl border p-2 ${c}`}>
      <div className="font-black">{title}</div>
      <div className="mt-0.5 leading-relaxed">{names.length ? names.join(", ") : <span className="opacity-50">{empty}</span>}</div>
    </div>
  );
}

function StockSummary({ ci, storeCount }: { ci: ColorInfo; storeCount: number }) {
  if (!ci.verdict) return null;
  const v = ci.verdict;
  return (
    <div className={`rounded-xl border p-3 text-xs ${v.level === "low" ? "border-rose-200 bg-rose-50" : v.level === "ok" ? "border-amber-200 bg-amber-50" : "border-emerald-200 bg-emerald-50"}`}>
      <div className="mb-1 flex items-center gap-2">
        <span className="font-black text-slate-700">팔 재고 충분한지</span>
        <VerdictBadge v={v} />
      </div>
      <div className="grid grid-cols-[auto_auto] gap-x-3 gap-y-0.5 tabular-nums">
        <span className="text-slate-500">매장 + 창고</span>
        <span className="text-right font-bold">{num(ci.storeTotal)} + {num(ci.whTotal)} = {num(ci.storeTotal + ci.whTotal)}장</span>
        <span className="text-slate-500">디피분({storeCount}개 매장 × {ci.target.join("·")})</span>
        <span className="text-right font-bold">− {num(ci.dpQty)}장</span>
        <span className="text-slate-500">디피 후 판매 여유</span>
        <span className="text-right font-black">{num(ci.sellable)}장 (매장당 {v.perStore})</span>
        <span className="text-slate-500">최근 2주 판매</span>
        <span className="text-right font-bold">{num(ci.sold)}장 (주 {num(ci.weekly)})</span>
        <span className="text-slate-500">버틸 수 있는 기간(3주 기준)</span>
        <span className="text-right font-black">{v.weeks == null ? "판매 없음" : `${v.weeks}주`}</span>
      </div>
      <div className="mt-1.5 border-t border-black/5 pt-1.5">
        {ci.target.map((s) => {
          const tw = ci.targetWeeks?.[s];
          return (
            <span key={s} className="mr-2">
              <b>{s}</b> {num(tw?.stock || 0)}장 · 2주 {num(ci.soldBySize?.[s] || 0)}
              {tw?.weeks != null ? <b className={tw.weeks < 2 ? "text-rose-600" : tw.weeks < 3 ? "text-amber-600" : ""}> · {tw.weeks}주</b> : ""}
            </span>
          );
        })}
      </div>
      {ci.thinStores > 0 && <div className="mt-1 font-bold text-amber-700">디피 빼면 3장도 안 남는 매장 {ci.thinStores}곳</div>}
      <div className="mt-1 text-[10px] text-slate-400">착장 2주 유지 기준 · 넉넉 3주↑ · 빠듯 2~3주 · 부족 2주 미만 또는 매장당 2장 미만(판매 없으면 매장당 5장↑ 넉넉)</div>
    </div>
  );
}

// PPT에 넣을 사진 고르기 — 펼쳤을 때만 그 품번 사진 목록을 받음(제품컷 + 이 컬러 모델컷)
type PicList = { cuts: string[]; cutColors: (string | null)[]; colors: { code: string; shots: string[] }[] };
const picListCache = new Map<string, Promise<PicList>>();
function loadPics(style: string) {
  if (!picListCache.has(style))
    picListCache.set(
      style,
      fetch(`/api/product-images?code=${encodeURIComponent(style)}&shot=cut`)
        .then((r) => r.json())
        .then((j) => ({
          cuts: (j?.product?.productCuts || []).map((x: any) => (typeof x === "string" ? x : x?.url)),
          cutColors: (j?.product?.productCutColors || []).map((x: any) => (x ? String(x).toUpperCase() : null)),
          colors: (j?.product?.colors || []).map((c: any) => ({ code: String(c.colorCode || "").toUpperCase(), shots: (c.shots?.length ? c.shots : [c.hero]).filter(Boolean) })),
        }))
        .catch(() => ({ cuts: [], cutColors: [], colors: [] })),
    );
  return picListCache.get(style)!;
}
function PicPicker({ style, color, value, onPick }: { style: string; color: string; value: string; onPick: (u: string) => void }) {
  const [d, setD] = useState<PicList | null>(null);
  useEffect(() => {
    let alive = true;
    loadPics(style).then((x) => alive && setD(x));
    return () => {
      alive = false;
    };
  }, [style]);
  if (!d) return <div className="mt-1 text-[11px] text-slate-400">사진 불러오는 중…</div>;
  const model = d.colors.find((c) => c.code === color.toUpperCase())?.shots || [];
  // 제품컷: 이 컬러 → 공통(컬러 모름) → 다른 컬러(갤러리 컬러 태그가 틀릴 수 있어 같이 보여줌)
  const C = color.toUpperCase();
  const cutsOf = (f: (c: string | null) => boolean) => d.cuts.filter((u, i) => u && f(d.cutColors[i] ?? null));
  const groups: [string, string[]][] = [
    [`제품컷 (${C})`, cutsOf((c) => c === C)],
    ["공통 제품컷 (컬러 모름)", cutsOf((c) => !c)],
    ["다른 컬러 제품컷", cutsOf((c) => !!c && c !== C)],
  ];
  const Pic = ({ u, kind }: { u: string; kind: string }) => (
    <button
      type="button"
      onClick={() => onPick(u === value ? "" : u)}
      title={`${kind} — 누르면 PPT에 이 사진(다시 누르면 자동)`}
      className={`h-20 w-[60px] shrink-0 overflow-hidden rounded-lg bg-slate-50 ${u === value ? "ring-4 ring-violet-500" : "ring-1 ring-slate-200 hover:ring-violet-300"}`}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={u} alt="" loading="lazy" className="h-full w-full object-contain" />
    </button>
  );
  return (
    <div className="mt-1 space-y-1.5 rounded-lg bg-slate-50 p-2">
      <div className="flex items-center gap-2 text-[10px] text-slate-500">
        사진을 누르면 PPT에 그 사진이 들어가요 (안 고르면 이 컬러 제품컷 1번)
        {value && (
          <button type="button" onClick={() => onPick("")} className="rounded bg-white px-1.5 font-bold text-slate-600 ring-1 ring-slate-200">
            자동으로 되돌리기
          </button>
        )}
      </div>
      {!d.cuts.length && <div className="text-[10px] font-black text-slate-400">제품컷 없음</div>}
      {groups
        .filter(([, us]) => us.length)
        .map(([label, us]) => (
          <div key={label}>
            <div className="mb-0.5 text-[10px] font-black text-slate-500">
              {label} {us.length}장
            </div>
            <div className="flex flex-wrap gap-1.5">
              {us.map((u) => (
                <Pic key={u} u={u} kind="제품컷" />
              ))}
            </div>
          </div>
        ))}
      <div>
        <div className="mb-0.5 text-[10px] font-black text-slate-500">모델컷 ({color}) {model.length ? `${model.length}장` : "없음"}</div>
        {model.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {model.map((u) => (
              <Pic key={u} u={u} kind="모델컷" />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
