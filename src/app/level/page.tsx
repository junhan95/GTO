import Link from "next/link";

const CURRICULUM = [
  {
    level: "입문 (Beginner)",
    icon: "🌱",
    color: "border-blue-700/60",
    bg: "bg-blue-900/15",
    headerColor: "text-blue-300",
    steps: [
      { label: "Step 1", desc: "CO / BTN 오픈 레인지 — 레이트 포지션의 넓은 레인지 이해" },
      { label: "Step 2", desc: "SB / BB 기본 수비 개념 — 강제 투자와 팟 오즈" },
      { label: "Step 3", desc: "프리미엄 핸드 처리 — AA/KK/QQ/AKs의 표준 플레이" },
      { label: "Step 4", desc: "림프(Limp) vs 오픈 레이즈 — 림프가 잘못인 이유" },
    ],
  },
  {
    level: "중급 (Intermediate)",
    icon: "📈",
    color: "border-emerald-700/60",
    bg: "bg-emerald-900/15",
    headerColor: "text-emerald-300",
    steps: [
      { label: "Step 1", desc: "UTG / HJ 타이트 레인지 — 얼리 포지션의 핸드 선택" },
      { label: "Step 2", desc: "3-bet 대응 (폴드·콜·4bet) — 핸드 강도별 반응" },
      { label: "Step 3", desc: "혼합 전략(Mixed Strategy) — 같은 핸드를 다른 빈도로" },
      { label: "Step 4", desc: "숏스택 50bb 조정 — 스택 깊이에 따른 전략 변화" },
    ],
  },
  {
    level: "고급 (Advanced)",
    icon: "🔥",
    color: "border-amber-700/60",
    bg: "bg-amber-900/15",
    headerColor: "text-amber-300",
    steps: [
      { label: "Step 1", desc: "25bb 셔브-오어-폴드 — 숏스택 올인 전략" },
      { label: "Step 2", desc: "포스트플랍 C-bet 주파수 — 보드 텍스처별 베팅 빈도" },
      { label: "Step 3", desc: "세미-블러프 & 드로우 플레이 — 폴드 에쿼티 활용" },
      { label: "Step 4", desc: "밸류 vs 블러프 균형 — 레인지 구성의 균형 원리" },
    ],
  },
] as const;

const MODES = [
  {
    href: "/study",
    icon: "📊",
    badge: "GTO 트레이너",
    badgeColor: "bg-blue-900/50 text-blue-300 border-blue-700/60",
    title: "핸드레인지 연습",
    desc: "각 포지션별 GTO 핸드레인지를 반복 훈련합니다. 폴드/레이즈/3bet 상황에서 최적 판단력을 기릅니다.",
    features: ["포지션별 RFI / 3bet 레인지", "EV 손실 피드백", "레인지 매트릭스 시각화", "게임 설정에서 난이도 변경"],
    border: "border-blue-700 hover:border-blue-400",
    glow: "hover:shadow-blue-900/30",
    ctaColor: "text-blue-400",
    available: true,
  },
  {
    href: "/ai-game",
    icon: "🤖",
    badge: "NEW",
    badgeColor: "bg-emerald-900/50 text-emerald-300 border-emerald-700/60",
    title: "AI 가상게임",
    desc: "가상의 AI 플레이어와 실전 텍사스 홀덤을 플레이합니다. GTO 기반 AI와 멀티 스트리트 게임을 진행합니다.",
    features: ["2 ~ 9인 테이블 선택", "100bb 시작 스택", "GTO 기반 AI 결정", "프리플랍~리버 완전 게임"],
    border: "border-emerald-700 hover:border-emerald-400",
    glow: "hover:shadow-emerald-900/30",
    ctaColor: "text-emerald-400",
    available: true,
  },
  {
    href: "/hand-review",
    icon: "↩",
    badge: "핸드 복기",
    badgeColor: "bg-violet-900/50 text-violet-300 border-violet-700/60",
    title: "핸드 복기",
    desc: "AI 가상게임에서 플레이했던 핸드를 단계별로 다시 살펴봅니다. 원하는 시점부터 복기해 실수를 분석하세요.",
    features: ["핸드별 단계 이동 (슬라이더·키보드)", "스트릿 단위 점프 (프리플랍·플랍·턴·리버)", "모든 플레이어 홀카드 공개 복기", "액션 로그 + 플레이어 칩 현황"],
    border: "border-violet-700 hover:border-violet-400",
    glow: "hover:shadow-violet-900/30",
    ctaColor: "text-violet-400",
    available: true,
  },
] as const;

export default function LevelPage() {
  return (
    <main className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="border-b border-slate-800 px-6 py-4 bg-slate-900/40">
        <div className="max-w-5xl mx-auto flex items-center gap-3">
          <Link href="/" className="text-slate-400 hover:text-white transition-colors text-sm">← 홈</Link>
          <span className="text-slate-700">|</span>
          <div className="flex items-center gap-2">
            <span className="text-xl">♠</span>
            <span className="font-bold text-white">GTO 트레이너</span>
          </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col items-center justify-center px-6 py-14">
        <div className="max-w-5xl w-full mx-auto flex flex-col gap-10">
          <div className="text-center flex flex-col gap-3">
            <h1 className="text-4xl font-black text-white tracking-tight">모드 선택</h1>
            <p className="text-slate-400 text-lg">원하는 학습 방식을 선택하세요.</p>
          </div>

          <div className="grid md:grid-cols-3 gap-5 items-stretch">
            {MODES.map((mode) => {
              const card = (
                <div
                  className={`relative flex flex-col gap-5 p-6 bg-slate-900/60 rounded-2xl border-2 ${mode.border} transition-all duration-200 ${
                    mode.available ? `hover:bg-slate-800/70 hover:shadow-xl ${mode.glow} group cursor-pointer` : "opacity-50 cursor-not-allowed"
                  }`}
                >
                  {/* Badge + icon */}
                  <div className="flex items-start justify-between">
                    <div className="flex flex-col gap-3">
                      <span className={`self-start text-xs font-bold px-2.5 py-1 rounded-full border ${mode.badgeColor}`}>
                        {mode.badge}
                      </span>
                      <span className="text-4xl">{mode.icon}</span>
                    </div>
                  </div>

                  {/* Title + desc */}
                  <div className="flex flex-col gap-2">
                    <h2 className="text-xl font-black text-white">{mode.title}</h2>
                    <p className="text-slate-400 text-sm leading-relaxed">{mode.desc}</p>
                  </div>

                  {/* Features */}
                  <ul className="flex flex-col gap-1.5 flex-1">
                    {mode.features.map((f) => (
                      <li key={f} className="flex items-start gap-2 text-sm text-slate-300">
                        <span className={`mt-0.5 shrink-0 ${mode.available ? "text-emerald-500" : "text-slate-600"}`}>✓</span>
                        {f}
                      </li>
                    ))}
                  </ul>

                  {/* CTA */}
                  <div className={`pt-2 text-sm font-semibold ${mode.ctaColor} ${mode.available ? "group-hover:translate-x-1 transition-transform" : ""}`}>
                    {mode.available ? "시작하기 →" : "준비 중..."}
                  </div>
                </div>
              );

              return mode.available ? (
                <Link key={mode.title} href={mode.href} className="block">
                  {card}
                </Link>
              ) : (
                <div key={mode.title}>{card}</div>
              );
            })}
          </div>
          {/* 학습 커리큘럼 */}
          <div className="flex flex-col gap-5">
            <div className="text-center flex flex-col gap-1">
              <h2 className="text-2xl font-black text-white">학습 커리큘럼</h2>
              <p className="text-slate-400 text-sm">난이도별 단계적 학습 목표입니다. 입문부터 차례로 마스터하세요.</p>
            </div>

            <div className="grid md:grid-cols-3 gap-4">
              {CURRICULUM.map((c) => (
                <div key={c.level} className={`flex flex-col gap-3 p-5 rounded-2xl border-2 ${c.color} ${c.bg}`}>
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">{c.icon}</span>
                    <span className={`text-sm font-black ${c.headerColor}`}>{c.level}</span>
                  </div>
                  <ol className="flex flex-col gap-2">
                    {c.steps.map((step) => (
                      <li key={step.label} className="flex gap-2.5 items-start">
                        <span className={`shrink-0 text-[10px] font-black px-1.5 py-0.5 rounded mt-0.5 ${c.bg} border ${c.color} ${c.headerColor}`}>
                          {step.label}
                        </span>
                        <span className="text-xs text-slate-300 leading-relaxed">{step.desc}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          </div>

        </div>
      </div>
    </main>
  );
}
