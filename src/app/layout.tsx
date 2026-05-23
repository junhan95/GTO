import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "GTO 트레이너 - 텍사스 홀덤 스터디",
  description: "GTO 기반 텍사스 홀덤 의사결정 트레이너. 폴드/콜/레이즈 최적 전략을 반복 훈련으로 체득하세요.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ko" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-slate-900 text-slate-100">{children}</body>
    </html>
  );
}
