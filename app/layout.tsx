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
      <body>
        <AuthGate>{children}</AuthGate>
        <ScrollTopButton />
      </body>
    </html>
  );
}
