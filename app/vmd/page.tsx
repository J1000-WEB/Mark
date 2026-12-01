import NavTabs from "@/components/NavTabs";
import VmdOutfitBoard from "@/components/VmdOutfitBoard";

// MARK 2026-12-01: VMD 탭 — 주차별 착장 지시(메인1·메인2·서브1·서브2) + 매장별 S·M 재고·창고 투입가능 + 판매 추이
// 예전 VMD 화면(라운딩 일정·전사지시·gi-board 코디 제안·코디 미리보기)은 /vmd/legacy
export default function Page() {
  return (
    <main className="min-h-screen bg-slate-50 pb-20">
      <div className="mx-auto max-w-[1600px] px-4 pt-6">
        <NavTabs active="vmd" />
        <VmdOutfitBoard />
      </div>
    </main>
  );
}
