"use client";

import { Position, Scenario } from "@/lib/gto/evaluator";
import { HoleCards } from "./HoleCards";

const SUIT_COLORS: Record<string, string> = {
  h: "text-red-500", d: "text-blue-400", s: "text-slate-700", c: "text-green-600",
};
const SUIT_SYM: Record<string, string> = { h: "♥", d: "♦", s: "♠", c: "♣" };

function MiniCard({ card }: { card: string }) {
  const rank = card[0];
  const suit = card[1];
  return (
    <div className="w-7 h-10 rounded bg-white border border-slate-300 shadow flex flex-col items-center justify-between px-0.5 py-0.5 select-none">
      <span className={`text-[10px] font-black leading-none text-slate-900`}>{rank}</span>
      <span className={`text-base leading-none ${SUIT_COLORS[suit] ?? "text-slate-700"}`}>{SUIT_SYM[suit] ?? suit}</span>
      <span className={`text-[10px] font-black leading-none text-slate-900 rotate-180`}>{rank}</span>
    </div>
  );
}

// Seat label definitions per table size (clockwise from UTG area at top).
// Non-standard positions (LJ, EP2, EP3) are opponents only — hero never sits there.
const SEAT_CONFIGS: Record<number, { label: string; position?: Position }[]> = {
  2: [
    { label: "BTN", position: "BTN" },
    { label: "BB", position: "BB" },
  ],
  3: [
    { label: "BTN", position: "BTN" },
    { label: "SB", position: "SB" },
    { label: "BB", position: "BB" },
  ],
  4: [
    { label: "CO", position: "CO" },
    { label: "BTN", position: "BTN" },
    { label: "SB", position: "SB" },
    { label: "BB", position: "BB" },
  ],
  5: [
    { label: "HJ", position: "HJ" },
    { label: "CO", position: "CO" },
    { label: "BTN", position: "BTN" },
    { label: "SB", position: "SB" },
    { label: "BB", position: "BB" },
  ],
  6: [
    { label: "UTG", position: "UTG" },
    { label: "HJ", position: "HJ" },
    { label: "CO", position: "CO" },
    { label: "BTN", position: "BTN" },
    { label: "SB", position: "SB" },
    { label: "BB", position: "BB" },
  ],
  7: [
    { label: "UTG", position: "UTG" },
    { label: "LJ" },
    { label: "HJ", position: "HJ" },
    { label: "CO", position: "CO" },
    { label: "BTN", position: "BTN" },
    { label: "SB", position: "SB" },
    { label: "BB", position: "BB" },
  ],
  8: [
    { label: "UTG", position: "UTG" },
    { label: "EP2" },
    { label: "LJ" },
    { label: "HJ", position: "HJ" },
    { label: "CO", position: "CO" },
    { label: "BTN", position: "BTN" },
    { label: "SB", position: "SB" },
    { label: "BB", position: "BB" },
  ],
  9: [
    { label: "UTG", position: "UTG" },
    { label: "EP3" },
    { label: "EP2" },
    { label: "LJ" },
    { label: "HJ", position: "HJ" },
    { label: "CO", position: "CO" },
    { label: "BTN", position: "BTN" },
    { label: "SB", position: "SB" },
    { label: "BB", position: "BB" },
  ],
};

const POSITION_COLORS: Record<Position, string> = {
  UTG: "bg-slate-600 text-slate-100",
  HJ: "bg-slate-600 text-slate-100",
  CO: "bg-blue-800 text-blue-100",
  BTN: "bg-emerald-800 text-emerald-100",
  SB: "bg-amber-800 text-amber-100",
  BB: "bg-red-900 text-red-100",
};

// Compute N seat positions evenly distributed on an ellipse (clockwise from top).
function computeSeatPositions(n: number): { x: number; y: number }[] {
  const cx = 50, cy = 50, rx = 44, ry = 40;
  return Array.from({ length: n }, (_, i) => {
    const angleDeg = -90 + (i * 360) / n;
    const angleRad = (angleDeg * Math.PI) / 180;
    return {
      x: cx + rx * Math.cos(angleRad),
      y: cy + ry * Math.sin(angleRad),
    };
  });
}

interface PokerTableProps {
  scenario: Scenario;
}

export function PokerTable({ scenario }: PokerTableProps) {
  const tableSize = scenario.tableSize ?? 6;
  const clampedSize = Math.min(Math.max(tableSize, 2), 9);
  const seats = SEAT_CONFIGS[clampedSize];
  const seatPositions = computeSeatPositions(seats.length);

  return (
    <div className="flex flex-col items-center gap-6">
      {/* Poker Table */}
      <div className="relative w-80 h-52 md:w-96 md:h-64">
        {/* Felt */}
        <div className="absolute inset-4 rounded-[50%] bg-emerald-900 border-4 border-amber-800 shadow-2xl">
          <div className="absolute inset-3 rounded-[50%] border border-emerald-700/50" />
          <div className="absolute inset-0 flex items-center justify-center">
            {scenario.board && scenario.board.length > 0 ? (
              <div className="flex items-center gap-1">
                {/* Flop */}
                {scenario.board.slice(0, 3).map((c, i) => <MiniCard key={i} card={c} />)}
                {/* Turn */}
                {scenario.board[3] && (
                  <>
                    <span className="text-emerald-700/60 text-xs mx-0.5">·</span>
                    <MiniCard card={scenario.board[3]} />
                  </>
                )}
                {/* River */}
                {scenario.board[4] && (
                  <>
                    <span className="text-emerald-700/60 text-xs mx-0.5">·</span>
                    <MiniCard card={scenario.board[4]} />
                  </>
                )}
              </div>
            ) : (
              <span className="text-emerald-700/60 text-xs font-mono tracking-widest">NO LIMIT HOLD'EM</span>
            )}
          </div>
        </div>

        {/* Bet chip — shown near the bettor's seat when facingAction === "bet" */}
        {(() => {
          if (!scenario.facingAction || !scenario.bettorPosition || !scenario.opponentBetSize) return null;
          const bettorIdx = seats.findIndex(s => s.position === scenario.bettorPosition);
          if (bettorIdx === -1) return null;
          const { x, y } = seatPositions[bettorIdx];
          const chipX = x + (50 - x) * 0.38;
          const chipY = y + (50 - y) * 0.38;
          const isAllin = scenario.opponentBetSize === "bet_allin";
          const BET_FRACTIONS: Record<string, number> = { bet_33: 0.33, bet_50: 0.50, bet_67: 0.67 };
          const fraction = BET_FRACTIONS[scenario.opponentBetSize] ?? 0.50;
          const betBB = isAllin
            ? scenario.effectiveStack ?? null
            : scenario.potSize
            ? Math.round(scenario.potSize * fraction * 10) / 10
            : null;
          return (
            <div
              className="absolute transform -translate-x-1/2 -translate-y-1/2 z-20 pointer-events-none"
              style={{ left: `${chipX}%`, top: `${chipY}%` }}
            >
              <div className="flex flex-col items-center gap-0.5">
                {/* Chip stack visual */}
                <div className="relative flex flex-col items-center">
                  <div className={`w-7 h-1.5 rounded-full border translate-y-1 ${isAllin ? "bg-rose-800 border-rose-700" : "bg-amber-700 border-amber-600"}`} />
                  <div className={`w-7 h-1.5 rounded-full border translate-y-0.5 ${isAllin ? "bg-rose-700 border-rose-600" : "bg-amber-600 border-amber-500"}`} />
                  <div className={`w-7 h-3.5 rounded-full border-2 shadow-md flex items-center justify-center ${isAllin ? "bg-rose-500 border-rose-300 shadow-rose-900/60" : "bg-amber-500 border-amber-300 shadow-amber-900/60"}`}>
                    <span className={`text-[6px] font-black leading-none tracking-tight ${isAllin ? "text-rose-100" : "text-amber-100"}`}>
                      {isAllin ? "ALL" : "BET"}
                    </span>
                  </div>
                  {isAllin && (
                    <div className="text-[5px] font-black text-rose-200 leading-none -mt-0.5">IN</div>
                  )}
                </div>
                {/* Amount badge */}
                {betBB !== null && (
                  <div className={`px-1.5 py-0.5 rounded-full bg-slate-900/90 border shadow-sm ${isAllin ? "border-rose-500/60" : "border-amber-500/60"}`}>
                    <span className={`text-[9px] font-black leading-none whitespace-nowrap ${isAllin ? "text-rose-300" : "text-amber-300"}`}>
                      {betBB}bb
                    </span>
                  </div>
                )}
                {/* Bettor label */}
                <span className={`text-[8px] font-bold leading-none ${isAllin ? "text-rose-400/80" : "text-amber-400/80"}`}>
                  {scenario.bettorPosition}
                </span>
              </div>
            </div>
          );
        })()}

        {/* Seats */}
        {seats.map((seat, i) => {
          const isHero = seat.position !== undefined && seat.position === scenario.position;
          const isStandard = seat.position !== undefined;
          const { x, y } = seatPositions[i];

          const activeSeats = scenario.activeSeatPositions;
          const isActive = !activeSeats || !isStandard || activeSeats.includes(seat.position as Position);
          const isFolded = activeSeats && isStandard && !activeSeats.includes(seat.position as Position);

          return (
            <div
              key={`${seat.label}-${i}`}
              className="absolute transform -translate-x-1/2 -translate-y-1/2"
              style={{ left: `${x}%`, top: `${y}%` }}
            >
              <div
                className={`px-2 py-1 rounded text-xs font-bold border-2 transition-all ${
                  isHero
                    ? `${POSITION_COLORS[seat.position as Position]} border-yellow-400 ring-2 ring-yellow-400/50 scale-110`
                    : isFolded
                    ? "bg-slate-900/40 text-slate-700 border-slate-800/50 opacity-40 line-through"
                    : isStandard
                    ? "bg-slate-800/80 text-slate-400 border-slate-600"
                    : "bg-slate-900/70 text-slate-600 border-slate-700/50 italic"
                }`}
              >
                {seat.label}
                {isHero && <span className="ml-1 text-yellow-300">★</span>}
                {isFolded && <span className="ml-1 text-slate-700 text-[9px]">F</span>}
              </div>
            </div>
          );
        })}
      </div>

      {/* Hero info */}
      <div className="flex flex-col items-center gap-3">
        <div className="flex items-center gap-3 text-sm text-slate-400 flex-wrap justify-center">
          <span className="px-2 py-1 bg-slate-800 rounded border border-slate-700">
            포지션: <span className="text-white font-bold">{scenario.position}</span>
          </span>
          <span className="px-2 py-1 bg-slate-800 rounded border border-slate-700">
            스택: <span className="text-white font-bold">{scenario.stackDepth}</span>
          </span>
          <span className="px-2 py-1 bg-slate-800 rounded border border-slate-700">
            {scenario.type === "rfi" ? "폴드 투 유"
              : scenario.type === "3bet" ? "Facing Raise"
              : scenario.type === "flop"
                ? (scenario.opponentBetSize === "bet_allin" ? "올인 대응 · 플랍" : scenario.facingAction === "bet" ? "베팅 대응 · 플랍" : "C-bet · 플랍")
              : scenario.type === "turn"
                ? (scenario.opponentBetSize === "bet_allin" ? "올인 대응 · 턴" : scenario.facingAction === "bet" ? "베팅 대응 · 턴" : "C-bet · 턴")
              : scenario.type === "river"
                ? (scenario.opponentBetSize === "bet_allin" ? "올인 대응 · 리버" : scenario.facingAction === "bet" ? "베팅 대응 · 리버" : "C-bet · 리버")
              : "Facing Raise"}
          </span>
          <span className="px-2 py-1 bg-slate-800 rounded border border-slate-700">
            <span className="text-slate-400">{clampedSize}인 테이블</span>
          </span>
        </div>

        {/* Hole cards */}
        <div className="flex flex-col items-center gap-2">
          <span className="text-slate-400 text-sm">나의 핸드</span>
          <HoleCards hand={scenario.hand} cards={scenario.heroCards} />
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
