import Link from "next/link";

export default function Home() {
  return (
    <main className="flex flex-col min-h-screen">
      {/* Header */}
      <header className="border-b border-slate-800 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-2xl">♠</span>
            <span className="font-bold text-lg text-white">GTO 트레이너</span>
          </div>
          <nav className="flex gap-4 text-sm text-slate-400">
            <Link href="/level" className="hover:text-white transition-colors">모드 선택</Link>
            <Link href="/dashboard" className="hover:text-white transition-colors">내 통계</Link>
          </nav>
        </div>
      </header>

      {/* Hero */}
      <section className="flex-1 flex flex-col items-center justify-center px-6 py-20 text-center">
        <div className="max-w-2xl mx-auto flex flex-col items-center gap-8">
          <div className="flex gap-2 text-5xl">
            <span>♠</span>
            <span className="text-red-400">♥</span>
            <span className="text-blue-400">♦</span>
            <span className="text-green-400">♣</span>
          </div>

          <div className="flex flex-col gap-4">
            <h1 className="text-4xl md:text-5xl font-black text-white leading-tight">
              GTO로 배우는
              <br />
              <span className="text-emerald-400">텍사스 홀덤</span>
            </h1>
            <p className="text-slate-400 text-lg leading-relaxed">
              수학적으로 최적화된 GTO 전략을 반복 훈련으로 체득하세요.
              <br />
              폴드, 콜, 레이즈 — 매 상황마다 최적의 판단을 내릴 수 있도록.
            </p>
          </div>

          <div className="flex flex-wrap justify-center gap-2 text-sm">
            {["프리플랍 레인지", "포지션별 전략", "EV 피드백", "GTO 빈도 분석"].map((f) => (
              <span
                key={f}
                className="px-3 py-1 bg-slate-800 border border-slate-700 rounded-full text-slate-300"
              >
                {f}
              </span>
            ))}
          </div>

          <Link
            href="/level"
            className="px-10 py-4 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-lg rounded-xl transition-all active:scale-95 shadow-lg shadow-emerald-900/50"
          >
            지금 시작하기 →
          </Link>

          <p className="text-slate-500 text-sm">무료 · 회원가입 불필요 · 즉시 시작</p>
        </div>
      </section>

      {/* How it works */}
      <section className="border-t border-slate-800 px-6 py-16">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl font-bold text-center text-white mb-10">어떻게 작동하나요?</h2>
          <div className="grid md:grid-cols-3 gap-6">
            {[
              {
                step: "1",
                title: "상황 제시",
                desc: "포지션, 핸드, 스택 정보가 포커 테이블 위에 표시됩니다.",
                icon: "🃏",
              },
              {
                step: "2",
                title: "액션 선택",
                desc: "폴드, 콜, 레이즈 중 GTO 기준 최적이라 생각하는 액션을 선택하세요.",
                icon: "🤔",
              },
              {
                step: "3",
                title: "GTO 피드백",
                desc: "선택한 액션의 GTO 빈도와 EV 손실량, 레인지 시각화로 학습합니다.",
                icon: "📊",
              },
            ].map(({ step, title, desc, icon }) => (
              <div
                key={step}
                className="flex flex-col gap-3 p-5 bg-slate-800/50 rounded-xl border border-slate-700"
              >
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{icon}</span>
                  <span className="text-xs font-bold text-emerald-400 bg-emerald-900/40 px-2 py-0.5 rounded">
                    STEP {step}
                  </span>
                </div>
                <h3 className="font-bold text-white">{title}</h3>
                <p className="text-slate-400 text-sm leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-800 px-6 py-6 text-center text-slate-500 text-sm">
        <p>GTO 트레이너 · 텍사스 홀덤 학습 플랫폼</p>
      </footer>
    </main>
  );
}
