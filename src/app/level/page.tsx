import Link from "next/link";
import type { Difficulty } from "@/lib/gto/evaluator";

const LEVELS: {
  id: Difficulty;
  title: string;
  subtitle: string;
  desc: string;
  features: string[];
  color: string;
  border: string;
  badge: string;
}[] = [
  {
    id: "beginner",
    title: "입문자",
    subtitle: "Beginner",
    desc: "포커를 처음 배우거나 기본기를 다지고 싶은 분",
    features: [
      "오픈 레이즈 여부만 판단 (폴드 vs 레이즈)",
      "100bb 스택 고정",
      "주요 포지션 (CO, BTN, SB) 위주",
      "강한 핸드와 폴드 핸드 위주",
    ],
    color: "text-blue-400",
    border: "border-blue-700 hover:border-blue-500",
    badge: "bg-blue-900/40 text-blue-400",
  },
  {
    id: "intermediate",
    title: "중급자",
    subtitle: "Intermediate",
    desc: "기본 레인지를 알고 있으며 3bet/콜 판단을 연습하고 싶은 분",
    features: [
      "오픈 레이즈 + 3bet/콜/폴드 상황",
      "50bb ~ 100bb 스택",
      "모든 포지션 (UTG ~ BB)",
      "혼합 전략 핸드 포함",
    ],
    color: "text-emerald-400",
    border: "border-emerald-700 hover:border-emerald-500",
    badge: "bg-emerald-900/40 text-emerald-400",
  },
  {
    id: "advanced",
    title: "고급자",
    subtitle: "Advanced",
    desc: "GTO 빈도와 혼합 전략까지 정밀하게 이해하고 싶은 분",
    features: [
      "4bet 상황 포함 전체 시나리오",
      "25bb ~ 100bb 다양한 스택 뎁스",
      "모든 포지션 및 액션 히스토리",
      "혼합 전략 빈도 정밀 분석",
    ],
    color: "text-amber-400",
    border: "border-amber-700 hover:border-amber-500",
    badge: "bg-amber-900/40 text-amber-400",
  },
];

export default function LevelPage() {
  return (
    <main className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 px-6 py-4">
        <div className="max-w-4xl mx-auto flex items-center gap-4">
          <Link href="/" className="text-slate-400 hover:text-white transition-colors text-sm">
            ← 홈
          </Link>
          <div className="flex items-center gap-2">
            <span className="text-xl">♠</span>
            <span className="font-bold text-white">GTO 트레이너</span>
          </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col items-center justify-center px-6 py-12">
        <div className="max-w-3xl w-full mx-auto flex flex-col gap-8">
          <div className="text-center flex flex-col gap-2">
            <h1 className="text-3xl font-black text-white">난이도 선택</h1>
            <p className="text-slate-400">자신의 실력에 맞는 단계를 선택하세요. 언제든지 변경 가능합니다.</p>
          </div>

          <div className="grid md:grid-cols-3 gap-4">
            {LEVELS.map((level) => (
              <Link
                key={level.id}
                href={`/study?difficulty=${level.id}`}
                className={`flex flex-col gap-4 p-6 bg-slate-800/50 rounded-2xl border-2 ${level.border} transition-all duration-200 hover:bg-slate-800 group`}
              >
                <div className="flex items-start justify-between">
                  <div>
                    <span className={`text-xs font-bold px-2 py-0.5 rounded ${level.badge}`}>
                      {level.subtitle}
                    </span>
                    <h2 className={`text-xl font-black mt-2 ${level.color}`}>{level.title}</h2>
                  </div>
                </div>

                <p className="text-slate-400 text-sm leading-relaxed">{level.desc}</p>

                <ul className="flex flex-col gap-1.5">
                  {level.features.map((f) => (
                    <li key={f} className="flex items-start gap-2 text-sm text-slate-300">
                      <span className="text-emerald-500 mt-0.5 shrink-0">✓</span>
                      {f}
                    </li>
                  ))}
                </ul>

                <div className={`mt-auto pt-2 text-sm font-semibold ${level.color} group-hover:translate-x-1 transition-transform`}>
                  이 단계로 시작 →
                </div>
              </Link>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
