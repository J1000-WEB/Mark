"use client";

// 2026-11-30 소천님: 오른쪽 아래 ↑ 버튼 — 누르면 맨 위로(모든 화면 공통, 조금 내려왔을 때만 보임)
import { useEffect, useState } from "react";

export default function ScrollTopButton() {
  const [show, setShow] = useState(false);
  useEffect(() => {
    const on = () => setShow(window.scrollY > 300);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  if (!show) return null;
  return (
    <button
      type="button"
      aria-label="맨 위로"
      title="맨 위로"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      className="fixed bottom-5 right-5 z-50 flex h-11 w-11 items-center justify-center rounded-full bg-slate-900/85 text-xl font-black text-white shadow-lg ring-1 ring-white/20 backdrop-blur transition hover:bg-slate-900 print:hidden"
    >
      ↑
    </button>
  );
}
