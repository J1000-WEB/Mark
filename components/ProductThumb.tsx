"use client";

import { useEffect, useState } from "react";

// 같은 세션 안에서 같은 품번을 여러 번 렌더링해도 API를 한 번만 호출하도록 캐싱합니다.
// MARK 2026-12-02: gi-board가 컬러별 사진(colors[].hero)도 주므로 color를 넘기면 그 컬러 사진, 없으면 대표 사진
// MARK 2026-12-02 소천님(이사님 갤러리 정리 반영): shot=cut으로 받아 **제품컷(누끼) 1번**을 기본으로 —
//  컬러 있으면 그 컬러 제품컷 첫 장 → 컬러 없는 공통 제품컷 → 그 컬러 착장컷, 컬러 없으면 대표 누끼(product.hero)
type Imgs = { hero: string | null; colors: Record<string, string> };
const imageCache = new Map<string, Imgs>();
const pending = new Map<string, Promise<Imgs>>();

async function fetchImages(styleCode: string): Promise<Imgs> {
  if (imageCache.has(styleCode)) return imageCache.get(styleCode)!;
  if (pending.has(styleCode)) return pending.get(styleCode)!;

  const p = (async () => {
    try {
      const res = await fetch(`/api/product-images?code=${encodeURIComponent(styleCode)}&shot=cut`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      const prod = json?.ok ? json?.product : null;
      const cuts: string[] = prod?.productCuts || [];
      const cutColors: (string | null)[] = prod?.productCutColors || [];
      const common = cuts.find((_, i) => !cutColors[i]) || null; // 컬러 모르는 공통 제품컷
      const colors: Record<string, string> = {};
      for (const c of prod?.colors || []) {
        const u = c?.productCuts?.[0] || common || c?.hero;
        if (c?.colorCode && u) colors[String(c.colorCode).toUpperCase()] = u;
      }
      const v: Imgs = { hero: prod?.hero || null, colors };
      imageCache.set(styleCode, v);
      return v;
    } catch {
      const v: Imgs = { hero: null, colors: {} };
      imageCache.set(styleCode, v);
      return v;
    } finally {
      pending.delete(styleCode);
    }
  })();
  pending.set(styleCode, p);
  return p;
}
const pick = (v: Imgs | undefined, color?: string) => (v ? (color && v.colors[color.toUpperCase()]) || v.hero : undefined);

export default function ProductThumb({ styleCode, size = 40, color }: { styleCode: string; size?: number; color?: string }) {
  const [url, setUrl] = useState<string | null | undefined>(styleCode ? pick(imageCache.get(styleCode), color) : null);

  useEffect(() => {
    let alive = true;
    if (!styleCode) return;
    if (imageCache.has(styleCode)) {
      setUrl(pick(imageCache.get(styleCode), color));
      return;
    }
    fetchImages(styleCode).then((v) => {
      if (alive) setUrl(pick(v, color));
    });
    return () => {
      alive = false;
    };
  }, [styleCode, color]);

  if (!styleCode) return null;

  const boxStyle = { width: size, height: size };

  if (url === undefined) {
    return <div style={boxStyle} className="shrink-0 animate-pulse rounded-lg bg-slate-100" />;
  }
  if (!url) {
    return (
      <div style={boxStyle} className="flex shrink-0 items-center justify-center rounded-lg bg-slate-100 text-[8px] font-bold text-slate-300">
        No Img
      </div>
    );
  }

  // 크게 보여줄 땐(100px↑, VMD 등) 썸네일이 흐려서 원본을 씀
  const thumbUrl = size >= 100 ? url : url.replace(/\.jpg(\?|$)/i, ".thumb.jpg$1"); // ?v= 붙은 주소도
  const isCut = /\/cut_\d+\.(thumb\.)?jpg/i.test(url); // 누끼는 잘리지 않게 통째로
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={thumbUrl}
      alt={styleCode}
      style={boxStyle}
      className={`shrink-0 rounded-lg ${isCut ? "bg-white object-contain" : "bg-slate-100 object-cover"}`}
      onError={(e) => {
        const el = e.target as HTMLImageElement;
        if (el.src !== url) el.src = url; // 썸네일이 없으면 원본으로 폴백
      }}
    />
  );
}
