"use client";

import { Scenario } from "@/lib/gto/evaluator";

const SUIT_COLORS: Record<string, string> = {
  h: "text-red-400", d: "text-blue-400", s: "text-slate-300", c: "text-emerald-400",
};
const SUIT_SYM: Record<string, string> = { h: "♥", d: "♦", s: "♠", c: "♣" };

function CardBadge({ card }: { card: string }) {
  const rank = card[0];
  const suit = card[1];
  return (
    <span className={`text-[11px] font-bold ${SUIT_COLORS[suit] ?? "text-slate-300"}`}>
      {rank}{SUIT_SYM[suit] ?? suit}
    </span>
  );
}

const STREET_BADGE: Record<string, string> = {
  "프리플랍": "bg-slate-700 text-slate-300",
  "플랍":    "bg-emerald-900/60 text-emerald-300",
  "턴":      "bg-amber-900/60 text-amber-300",
  "리버":    "bg-rose-900/60 text-rose-300",
};

const ACTION_COLOR: Record<string, string> = {
  "폴드":          "text-red-400",
  "콜":            "text-blue-400",
  "오픈 레이즈":   "text-emerald-400",
  "3bet":          "text-purple-400",
  "체크":          "text-slate-400",
  "베팅":          "text-amber-400",
};

function actionColor(desc: string): string {
  for (const [key, color] of Object.entries(ACTION_COLOR)) {
    if (desc.startsWith(key)) return color;
  }
  return "text-slate-300";
}

interface ActionHistoryPanelProps {
  scenario: Scenario;
}

export function ActionHistoryPanel({ scenario }: ActionHistoryPanelProps) {
  const history = scenario.streetHistory;
  const currentStreetLabel =
    scenario.type === "flop"  ? "플랍" :
    scenario.type === "turn"  ? "턴" :
    scenario.type === "river" ? "리버" : "";

  const currentBoard =
    scenario.type === "flop"  ? scenario.board?.slice(0, 3) :
    scenario.type === "turn"  ? scenario.board?.slice(0, 4) :
    scenario.type === "river" ? scenario.board :
    undefined;

  return (
    <div className="flex flex-col gap-4 w-64 max-w-full">
      {/* Header */}
      <div className="flex items-center gap-2 pb-2 border-b border-slate-700/60">
        <span className="text-sm">📋</span>
        <span className="text-sm font-bold text-slate-200">핸드 히스토리</span>
      </div>

      {/* Past streets */}
      {history?.map((log, i) => (
        <div key={i} className="flex flex-col gap-1.5">
          {/* Street label + board */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STREET_BADGE[log.street] ?? "bg-slate-700 text-slate-300"}`}>
              {log.street}
            </span>
            {log.board && log.board.length > 0 && (
              <div className="flex items-center gap-1">
                {log.board.map((c, j) => <CardBadge key={j} card={c} />)}
              </div>
            )}
          </div>

          {/* Actions */}
          <div className="flex flex-col gap-0.5 pl-1">
            {log.actions.map((action, j) => (
              <div
                key={j}
                className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs ${
                  action.isHero
                    ? "bg-yellow-900/25 border border-yellow-700/30"
                    : "bg-slate-800/40"
                }`}
              >
                <span className={`font-bold min-w-[36px] shrink-0 ${
                  action.isHero ? "text-yellow-300" : "text-slate-500"
                }`}>
                  {action.pos}
                </span>
                <span className={`font-medium ${action.isHero ? "text-white" : actionColor(action.desc)}`}>
                  {action.desc}
                </span>
              </div>
            ))}
          </div>
        </div>
      ))}

      {/* Current street divider */}
      {currentStreetLabel && (
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STREET_BADGE[currentStreetLabel] ?? "bg-slate-700 text-slate-300"}`}>
              {currentStreetLabel}
            </span>
            {currentBoard && currentBoard.length > 0 && (
              <div className="flex items-center gap-1">
                {currentBoard.map((c, j) => <CardBadge key={j} card={c} />)}
              </div>
            )}
          </div>
          {/* Opponent bet (if facing) */}
          {scenario.facingAction === "bet" && scenario.bettorPosition && (
            <div className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs border ${
              scenario.opponentBetSize === "bet_allin"
                ? "bg-rose-900/25 border-rose-700/40"
                : "bg-amber-900/20 border-amber-700/30"
            }`}>
              <span className="font-bold min-w-[36px] shrink-0 text-slate-400">
                {scenario.bettorPosition}
              </span>
              <span className={`font-medium ${scenario.opponentBetSize === "bet_allin" ? "text-rose-400" : "text-amber-400"}`}>
                {scenario.opponentBetSize === "bet_allin"
                  ? "올인 (ALL IN)"
                  : `베팅 (${scenario.opponentBetSize === "bet_67" ? "2/3 팟" : "1/2 팟"})`}
              </span>
            </div>
          )}
          {/* Pending action indicator */}
          <div className="flex items-center gap-1.5 px-2 py-1 rounded-lg text-xs bg-yellow-900/15 border border-yellow-700/20">
            <span className="font-bold min-w-[36px] shrink-0 text-yellow-400">
              {scenario.position}
            </span>
            <span className="text-yellow-300/70 italic text-[10px]">결정 대기 중...</span>
          </div>
        </div>
      )}
    </div>
  );
}
