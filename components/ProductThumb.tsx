"use client";

import { useEffect, useState } from "react";

// 같은 세션 안에서 같은 품번을 여러 번 렌더링해도 API를 한 번만 호출하도록 캐싱합니다.
// MARK 2026-12-02: gi-board가 컬러별 사진(colors[].hero)도 주므로 color를 넘기면 그 컬러 사진, 없으면 대표 사진
type Imgs = { hero: string | null; colors: Record<string, string> };
const imageCache = new Map<string, Imgs>();
const pending = new Map<string, Promise<Imgs>>();

async function fetchImages(styleCode: string): Promise<Imgs> {
  if (imageCache.has(styleCode)) return imageCache.get(styleCode)!;
  if (pending.has(styleCode)) return pending.get(styleCode)!;

  const p = (async () => {
    try {
      const res = await fetch(`/api/product-images?code=${encodeURIComponent(styleCode)}`, { cache: "no-store" });
      const json = await res.json().catch(() => null);
      const prod = json?.ok ? json?.product : null;
      const colors: Record<string, string> = {};
      for (const c of prod?.colors || []) if (c?.colorCode && c?.hero) colors[String(c.colorCode).toUpperCase()] = c.hero;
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
  const thumbUrl = size >= 100 ? url : url.replace(/\.jpg$/i, ".thumb.jpg");
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={thumbUrl}
      alt={styleCode}
      style={boxStyle}
      className="shrink-0 rounded-lg bg-slate-100 object-cover"
      onError={(e) => {
        const el = e.target as HTMLImageElement;
        if (el.src !== url) el.src = url; // 썸네일이 없으면 원본으로 폴백
      }}
    />
  );
}
