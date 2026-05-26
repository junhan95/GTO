import Link from "next/link";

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
    href: "#",
    icon: "🌐",
    badge: "구현중",
    badgeColor: "bg-slate-800 text-slate-500 border-slate-700",
    title: "온라인 가상게임",
    desc: "실제 유저와 실시간으로 플레이하는 온라인 게임 모드입니다. 현재 서비스 준비 중입니다.",
    features: ["실시간 멀티플레이어", "글로벌 랭킹 시스템", "토너먼트 지원", "핸드 히스토리 분석"],
    border: "border-slate-700",
    glow: "",
    ctaColor: "text-slate-600",
    available: false,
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

          <div className="grid md:grid-cols-3 gap-5">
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
        </div>
      </div>
    </main>
  );
}
