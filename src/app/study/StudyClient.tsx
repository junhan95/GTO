"use client";

import { useState, useCallback } from "react";
import { Action, Difficulty, EvaluationResult, Scenario, evaluateDecision, generateScenario } from "@/lib/gto/evaluator";
import { PokerTable } from "@/components/poker/PokerTable";
import { FeedbackPanel } from "@/components/poker/FeedbackPanel";
import { Button } from "@/components/ui/button";
import Link from "next/link";

interface StudyClientProps {
  difficulty: Difficulty;
}

type Phase = "question" | "feedback";

export function StudyClient({ difficulty }: StudyClientProps) {
  const [scenario, setScenario] = useState<Scenario>(() => generateScenario(difficulty));
  const [phase, setPhase] = useState<Phase>("question");
  const [result, setResult] = useState<EvaluationResult | null>(null);
  const [stats, setStats] = useState({ total: 0, optimal: 0, streak: 0 });

  const handleAction = useCallback((action: Action) => {
    const evaluation = evaluateDecision(scenario, action);
    setResult(evaluation);
    setPhase("feedback");
    setStats((prev) => ({
      total: prev.total + 1,
      optimal: prev.optimal + (evaluation.isOptimal ? 1 : 0),
      streak: evaluation.isOptimal ? prev.streak + 1 : 0,
    }));
  }, [scenario]);

  const handleNext = useCallback(() => {
    setScenario(generateScenario(difficulty));
    setResult(null);
    setPhase("question");
  }, [difficulty]);

  const accuracy = stats.total > 0 ? Math.round((stats.optimal / stats.total) * 100) : 0;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Header */}
      <header className="border-b border-slate-800 px-6 py-3">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link href="/level" className="text-slate-400 hover:text-white transition-colors text-sm">
              ← 난이도 변경
            </Link>
            <span className="text-slate-700">|</span>
            <span className="text-sm text-slate-400">
              난이도: <span className="text-white font-medium capitalize">{difficulty}</span>
            </span>
          </div>
          {/* Session stats */}
          <div className="flex gap-4 text-sm">
            <div className="flex flex-col items-center">
              <span className="text-slate-400 text-xs">핸드</span>
              <span className="text-white font-mono font-bold">{stats.total}</span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-slate-400 text-xs">정확도</span>
              <span className={`font-mono font-bold ${accuracy >= 70 ? "text-emerald-400" : accuracy >= 50 ? "text-amber-400" : "text-red-400"}`}>
                {accuracy}%
              </span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-slate-400 text-xs">연속</span>
              <span className="text-yellow-400 font-mono font-bold">{stats.streak}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 flex flex-col items-center px-6 py-8 gap-8">
        {phase === "question" ? (
          <>
            <PokerTable scenario={scenario} />

            {/* Action buttons */}
            <div className="flex flex-col items-center gap-4 w-full max-w-sm">
              <p className="text-slate-400 text-sm">액션을 선택하세요</p>
              <div className="grid grid-cols-3 gap-3 w-full">
                <Button
                  variant="fold"
                  size="xl"
                  onClick={() => handleAction("fold")}
                  className="flex flex-col items-center gap-1 py-5"
                >
                  <span className="text-2xl">✕</span>
                  <span>폴드</span>
                </Button>
                <Button
                  variant="call"
                  size="xl"
                  onClick={() => handleAction("call")}
                  className="flex flex-col items-center gap-1 py-5"
                >
                  <span className="text-2xl">→</span>
                  <span>콜</span>
                </Button>
                <Button
                  variant="raise"
                  size="xl"
                  onClick={() => handleAction("raise")}
                  className="flex flex-col items-center gap-1 py-5"
                >
                  <span className="text-2xl">↑</span>
                  <span>레이즈</span>
                </Button>
              </div>
            </div>
          </>
        ) : (
          result && (
            <FeedbackPanel
              result={result}
              scenario={scenario}
              onNext={handleNext}
            />
          )
        )}
      </main>
    </div>
  );
}
