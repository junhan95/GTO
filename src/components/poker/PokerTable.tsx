"use client";

import { Position, Scenario } from "@/lib/gto/evaluator";
import { HoleCards } from "./HoleCards";

const POSITION_LABELS: Record<Position, string> = {
  UTG: "UTG",
  HJ: "HJ",
  CO: "CO",
  BTN: "BTN",
  SB: "SB",
  BB: "BB",
};

const POSITION_COLORS: Record<Position, string> = {
  UTG: "bg-slate-600 text-slate-100",
  HJ: "bg-slate-600 text-slate-100",
  CO: "bg-blue-800 text-blue-100",
  BTN: "bg-emerald-800 text-emerald-100",
  SB: "bg-amber-800 text-amber-100",
  BB: "bg-red-900 text-red-100",
};

interface PokerTableProps {
  scenario: Scenario;
}

const TABLE_POSITIONS = [
  { key: "UTG", x: 50, y: 10 },
  { key: "HJ", x: 75, y: 18 },
  { key: "CO", x: 88, y: 45 },
  { key: "BTN", x: 80, y: 72 },
  { key: "SB", x: 50, y: 85 },
  { key: "BB", x: 20, y: 72 },
] as const;

export function PokerTable({ scenario }: PokerTableProps) {
  return (
    <div className="flex flex-col items-center gap-6">
      {/* Poker Table SVG */}
      <div className="relative w-80 h-52 md:w-96 md:h-64">
        {/* Table felt */}
        <div className="absolute inset-4 rounded-[50%] bg-emerald-900 border-4 border-amber-800 shadow-2xl">
          <div className="absolute inset-3 rounded-[50%] border border-emerald-700/50" />
          {/* Center label */}
          <div className="absolute inset-0 flex items-center justify-center">
            <span className="text-emerald-700/60 text-xs font-mono tracking-widest">NO LIMIT HOLD'EM</span>
          </div>
        </div>

        {/* Position chips */}
        {TABLE_POSITIONS.map(({ key, x, y }) => {
          const isHero = key === scenario.position;
          const posKey = key as Position;
          return (
            <div
              key={key}
              className="absolute transform -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${x}%`, top: `${y}%` }}
            >
              <div
                className={`px-2 py-1 rounded text-xs font-bold border-2 transition-all ${
                  isHero
                    ? `${POSITION_COLORS[posKey]} border-yellow-400 ring-2 ring-yellow-400/50 scale-110`
                    : "bg-slate-800/80 text-slate-400 border-slate-600"
                }`}
              >
                {POSITION_LABELS[posKey]}
                {isHero && <span className="ml-1 text-yellow-300">★</span>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Hero info */}
      <div className="flex flex-col items-center gap-3">
        <div className="flex items-center gap-3 text-sm text-slate-400">
          <span className="px-2 py-1 bg-slate-800 rounded border border-slate-700">
            포지션: <span className="text-white font-bold">{scenario.position}</span>
          </span>
          <span className="px-2 py-1 bg-slate-800 rounded border border-slate-700">
            스택: <span className="text-white font-bold">{scenario.stackDepth}</span>
          </span>
          <span className="px-2 py-1 bg-slate-800 rounded border border-slate-700">
            {scenario.type === "rfi" ? "폴드 투 유" : "Facing Raise"}
          </span>
        </div>

        {/* Hole cards */}
        <div className="flex flex-col items-center gap-2">
          <span className="text-slate-400 text-sm">나의 핸드</span>
          <HoleCards hand={scenario.hand} />
          <span className="text-lg font-bold text-white font-mono">{scenario.hand}</span>
        </div>
      </div>

      {/* Question */}
      <div className="max-w-sm text-center px-4 py-3 bg-slate-800 rounded-xl border border-slate-700">
        <p className="text-slate-200 text-sm leading-relaxed">{scenario.questionText}</p>
      </div>
    </div>
  );
}
