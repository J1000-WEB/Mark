import type { Metadata } from "next";
import AuthGate from "@/components/AuthGate";
import ScrollTopButton from "@/components/ScrollTopButton";
import "./globals.css";

export const metadata: Metadata = {
  title: "GENERAL IDEA 오프라인 대시보드",
  description: "GENERAL IDEA offline dashboard",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <head>
        {/* MARK 2026-12-21: 글꼴 Pretendard(숫자 폭 일정) + 이모티콘 흑백(Noto Emoji) */}
        <link rel="preconnect" href="https://cdn.jsdelivr.net" crossOrigin="" />
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Emoji:wght@400;600&display=swap" />
      </head>
      <body>
        <AuthGate>{children}</AuthGate>
        <ScrollTopButton />
      </body>
    </html>
  );
}
