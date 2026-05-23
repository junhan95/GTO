"use client";

import { EvaluationResult, Scenario } from "@/lib/gto/evaluator";
import { RangeGrid } from "./RangeGrid";
import { Button } from "@/components/ui/button";
import rfiRanges from "@/data/ranges/rfi.json";


const GRADE_CONFIG = {
  excellent: {
    label: "완벽한 선택",
    emoji: "🎯",
    color: "text-emerald-400",
    bg: "bg-emerald-900/30 border-emerald-700",
  },
  good: {
    label: "좋은 선택",
    emoji: "✅",
    color: "text-blue-400",
    bg: "bg-blue-900/30 border-blue-700",
  },
  ok: {
    label: "아쉬운 선택",
    emoji: "⚠️",
    color: "text-amber-400",
    bg: "bg-amber-900/30 border-amber-700",
  },
  mistake: {
    label: "실수",
    emoji: "❌",
    color: "text-red-400",
    bg: "bg-red-900/30 border-red-700",
  },
};

const ACTION_LABELS: Record<string, string> = {
  fold: "폴드",
  call: "콜",
  raise: "오픈 레이즈",
  threebet: "3bet",
  open: "오픈",
};

interface FeedbackPanelProps {
  result: EvaluationResult;
  scenario: Scenario;
  onNext: () => void;
}

export function FeedbackPanel({ result, scenario, onNext }: FeedbackPanelProps) {
  const grade = GRADE_CONFIG[result.grade];
  const rangeData = scenario.type === "rfi"
    ? (rfiRanges.positions as Record<string, Record<string, { open: number; fold: number }>>)[scenario.position] ?? {}
    : {};

  return (
    <div className="flex flex-col gap-6 w-full max-w-lg mx-auto">
      {/* Grade banner */}
      <div className={`rounded-xl border p-4 ${grade.bg}`}>
        <div className="flex items-center gap-3">
          <span className="text-3xl">{grade.emoji}</span>
          <div>
            <p className={`text-lg font-bold ${grade.color}`}>{grade.label}</p>
            <p className="text-slate-400 text-sm">
              내 선택: <span className="text-white font-medium">{ACTION_LABELS[result.chosenAction]}</span>
              {" "}(GTO 빈도: <span className="text-white font-medium">{Math.round(result.chosenFrequency * 100)}%</span>)
            </p>
          </div>
        </div>
      </div>

      {/* GTO breakdown */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
        <h3 className="text-sm font-semibold text-slate-300 mb-3">GTO 최적 전략</h3>
        <div className="flex flex-col gap-2">
          {result.gtoActions.map((action) => {
            const isChosen = action.action === result.chosenAction;
            const pct = Math.round(action.frequency * 100);
            return (
              <div key={action.action} className="flex items-center gap-3">
                <span className={`text-sm w-24 ${isChosen ? "text-yellow-300 font-bold" : "text-slate-400"}`}>
                  {action.label} {isChosen && "← 선택"}
                </span>
                <div className="flex-1 h-4 bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      action.action === "fold" ? "bg-red-600" :
                      action.action === "raise" || action.action === "threebet" ? "bg-emerald-600" :
                      "bg-blue-600"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="text-sm text-white font-mono w-10 text-right">{pct}%</span>
              </div>
            );
          })}
        </div>

        {result.evLoss > 0 && (
          <p className="mt-3 text-xs text-slate-400">
            EV 손실: <span className="text-red-400 font-mono">-{result.evLoss}bb</span>
          </p>
        )}
      </div>

      {/* Explanation */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
        <h3 className="text-sm font-semibold text-slate-300 mb-2">해설</h3>
        <p className="text-slate-300 text-sm leading-relaxed">{result.explanation}</p>
      </div>

      {/* Range grid */}
      {scenario.type === "rfi" && Object.keys(rangeData).length > 0 && (
        <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
          <RangeGrid
            rangeData={rangeData}
            highlightHand={scenario.hand}
            title={`${scenario.position} 오픈 레인지 (노란색 = 현재 핸드)`}
          />
        </div>
      )}

      <Button variant="primary" size="lg" onClick={onNext} className="w-full">
        다음 핸드 →
      </Button>
    </div>
  );
}
