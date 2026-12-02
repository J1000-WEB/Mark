"use client";

// MARK 2026-12-02 소천님: VMD 탭 안 하위 탭 — 착장(지시) / 성과(지시 주 vs 다음·다다음 주)
import { useEffect, useState } from "react";
import SideSubTabs from "@/components/SideSubTabs";
import VmdOutfitBoard from "@/components/VmdOutfitBoard";
import VmdPerformancePanel from "@/components/VmdPerformancePanel";

export default function VmdTabs() {
  const [tab, setTab] = useState<"outfit" | "perf">("outfit");
  useEffect(() => {
    try {
      const v = localStorage.getItem("vmdTab");
      if (v === "outfit" || v === "perf") setTab(v);
    } catch {}
  }, []);
  const pick = (v: "outfit" | "perf") => {
    setTab(v);
    try {
      localStorage.setItem("vmdTab", v);
    } catch {}
  };
  return (
    <>
      <SideSubTabs
        items={
          [
            ["outfit", "착장"],
            ["perf", "성과"],
          ] as const
        }
        active={tab}
        onPick={pick}
      />
      {tab === "outfit" ? <VmdOutfitBoard /> : <VmdPerformancePanel />}
    </>
  );
}
