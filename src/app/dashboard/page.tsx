"use client";

import Link from "next/link";

export default function DashboardPage() {
  return (
    <main className="min-h-screen flex flex-col">
      <header className="border-b border-slate-800 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center gap-4">
          <Link href="/" className="text-slate-400 hover:text-white transition-colors text-sm">
            ← 홈
          </Link>
          <span className="font-bold text-white">내 통계</span>
        </div>
      </header>

      <div className="flex-1 flex items-center justify-center px-6">
        <div className="text-center flex flex-col gap-4 max-w-sm">
          <span className="text-5xl">📊</span>
          <h1 className="text-2xl font-bold text-white">통계 대시보드</h1>
          <p className="text-slate-400 text-sm leading-relaxed">
            학습 세션을 진행하면 포지션별 정확도, EV 손실 추이,
            약점 스팟 분석이 여기에 표시됩니다.
          </p>
          <Link
            href="/level"
            className="px-6 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl transition-all"
          >
            학습 시작하기
          </Link>
          <p className="text-slate-600 text-xs">Phase 2에서 세션 저장 및 통계 기능이 추가될 예정입니다.</p>
        </div>
      </div>
    </main>
  );
}
