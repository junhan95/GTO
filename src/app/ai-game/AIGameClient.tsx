"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import {
  createShuffledDeck, cardsToHandString, getPositionLabel,
  SUIT_SYMBOLS, SUIT_COLORS, Card,
} from "@/lib/poker/deck";
import { evaluateBestHand, handStrengthNorm } from "@/lib/poker/eval";
import rfiRanges from "@/data/ranges/rfi.json";
import { RangeGrid } from "@/components/poker/RangeGrid";

// ─── Types ───────────────────────────────────────────────────────────────────

interface Player {
  id: number;
  isHero: boolean;
  chips: number;
  bet: number;       // total chips committed this street
  holeCards: [Card, Card] | null;
  folded: boolean;
  isAllIn: boolean;
  position: string;
  lastAction: string;
}

type Street = "preflop" | "flop" | "turn" | "river" | "showdown";
type Phase = "setup" | "playing" | "hand_result";

interface GameState {
  phase: Phase;
  numPlayers: number;
  config: SetupConfig;
  players: Player[];
  deck: Card[];
  community: Card[];
  pot: number;
  street: Street;
  currentBet: number;   // highest bet placed this street
  actingQueue: number[]; // player IDs waiting to act (ordered)
  dealerIdx: number;
  handNum: number;
  bigBlind: number;
  smallBlind: number;
  blindLevel: number;
  log: string[];
  handResult: { winnerId: number; amount: number; handName: string }[] | null;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const INITIAL_BIG_BLIND  = 1;
const INITIAL_SMALL_BLIND = 0.5;

const GTO_POSITIONS = new Set(["UTG", "HJ", "CO", "BTN", "SB", "BB"]);

// ─── Blind schedule ──────────────────────────────────────────────────────────

const HANDS_PER_LEVEL = 10;

const BLIND_SCHEDULE = [
  { bb: 1,   sb: 0.5  },  // Level 1
  { bb: 2,   sb: 1    },  // Level 2
  { bb: 4,   sb: 2    },  // Level 3
  { bb: 6,   sb: 3    },  // Level 4
  { bb: 10,  sb: 5    },  // Level 5
  { bb: 15,  sb: 7.5  },  // Level 6
  { bb: 25,  sb: 12.5 },  // Level 7
  { bb: 40,  sb: 20   },  // Level 8
  { bb: 60,  sb: 30   },  // Level 9+
] as const;

function getBlindLevel(handNum: number) {
  const idx = Math.min(Math.floor((handNum - 1) / HANDS_PER_LEVEL), BLIND_SCHEDULE.length - 1);
  return { ...BLIND_SCHEDULE[idx], level: idx + 1 };
}

// ─── Setup config ─────────────────────────────────────────────────────────────

interface SetupConfig {
  numPlayers: number;
  startStack:  number;   // bb: 25 | 50 | 100 | 200
  ante:        number;   // bb: 0 | 0.5 | 1
  openRaise:   number;   // bb: 2 | 2.5 | 3
}

const DEFAULT_CONFIG: SetupConfig = {
  numPlayers: 6,
  startStack:  100,
  ante:        0,
  openRaise:   2.5,
};

const STACK_OPTIONS  = [25, 50, 100, 200] as const;
const ANTE_OPTIONS   = [
  { value: 0,   label: "없음" },
  { value: 0.5, label: "0.5bb" },
  { value: 1,   label: "1bb (BB앤티)" },
] as const;
const RAISE_OPTIONS  = [
  { value: 2,   label: "2bb (미니멈)" },
  { value: 2.5, label: "2.5bb (표준)" },
  { value: 3,   label: "3bb (라지)" },
] as const;

const AI_NAMES = ["Alex", "Sam", "Jordan", "Casey", "Morgan", "Riley", "Taylor", "Drew"];

// ─── Helpers ─────────────────────────────────────────────────────────────────

function buildPlayers(n: number, dealerIdx: number, startStack: number): Player[] {
  return Array.from({ length: n }, (_, id) => {
    const rel = (id - dealerIdx + n) % n;
    return {
      id,
      isHero: id === 0,
      chips: startStack,
      bet: 0,
      holeCards: null,
      folded: false,
      isAllIn: false,
      position: getPositionLabel(rel, n),
      lastAction: "",
    };
  });
}

function rfiLookup(position: string, hand: string): number {
  const pos = GTO_POSITIONS.has(position) ? position : "UTG";
  const posData = (rfiRanges.positions as Record<string, Record<string, Record<string, { open: number }>>>)[pos];
  const data = (posData?.["100bb"] ?? posData?.["50bb"])?.[hand];
  return data?.open ?? 0;
}

function aiPreflopDecide(
  player: Player,
  currentBet: number,
  bigBlindBet: number,
  openRaise: number,
  pot: number,
): { action: "fold" | "call" | "raise"; amount: number } {
  if (!player.holeCards) return { action: "fold", amount: 0 };
  const hand = cardsToHandString(player.holeCards[0], player.holeCards[1]);
  const facingRaise = currentBet > bigBlindBet + 0.01;
  const rh = (x: number) => Math.round(x * 2) / 2;

  if (!facingRaise) {
    if (player.position === "BB" && Math.abs(currentBet - bigBlindBet) < 0.01) {
      const openFreq = rfiLookup("BB", hand);
      if (openFreq > 0.6 && Math.random() < 0.25) return { action: "raise", amount: openRaise };
      return { action: "call", amount: 0 };
    }
    const openFreq = rfiLookup(player.position, hand);
    if (Math.random() < openFreq) return { action: "raise", amount: openRaise };
    return { action: "fold", amount: 0 };
  } else {
    const openFreq = rfiLookup(player.position, hand);
    // betLevel approximates how many raises deep we are:
    //   ~1 = facing open, ~3 = facing 3-bet, ~7 = facing 4-bet, ~16 = facing 5-bet+
    const betLevel = currentBet / openRaise;
    const maxStack = player.chips + player.bet;

    const makeRaise = () => {
      const raw = Math.max(3 * openRaise, currentBet * 2.3);
      const raiseAmt = raw > maxStack * 0.8 ? maxStack : rh(Math.min(raw, maxStack));
      return { action: "raise" as const, amount: raiseAmt };
    };

    if (betLevel < 2.5) {
      // Facing open → can 3-bet with wide range (top ~5% of position range)
      if (openFreq >= 0.95) return makeRaise();
      if (openFreq >= 0.55) return { action: "call", amount: 0 };
      return { action: "fold", amount: 0 };
    } else if (betLevel < 6) {
      // Facing 3-bet → 4-bet with ABSOLUTE premiums only (UTG openFreq as hand-strength proxy)
      // Prevents positionally-wide hands (66 BTN=1.0 but UTG=0.6) from 4-betting
      const absStrength = rfiLookup("UTG", hand);
      if (absStrength >= 0.95) return makeRaise(); // TT+, AKs/o, AQs/o, AJs, KQs/o, …
      if (openFreq >= 0.65) return { action: "call", amount: 0 };
      return { action: "fold", amount: 0 };
    } else if (betLevel < 14) {
      // Facing 4-bet → use hand string directly instead of openFreq proxy
      // openFreq is positionally relative (BB AJs=1.0, BB AJo=0.9) and causes wrong 5-bet shoves
      const isPair = hand.length === 2 && hand[0] === hand[1];
      const pr = isPair ? hand[0] : "";
      // 5-bet value: AA/KK (>75% equity vs any 4-bet range)
      // 5-bet bluff: A2s-A5s (AA/AK blocker + nut flush draw potential)
      if (pr === "A" || pr === "K") return { action: "raise", amount: maxStack };
      if (/^A[2-5]s$/.test(hand))   return { action: "raise", amount: maxStack };
      // Call: QQ, JJ, TT, AKs/o, AQs/o — reasonable equity, don't over-fold
      const call4bSet = new Set(["QQ","JJ","TT","AKs","AKo","AQs","AQo"]);
      if (call4bSet.has(hand)) return { action: "call", amount: 0 };
      // AJs/AJo and below: fold OOP, too dominated by BTN's 4-bet range
      return { action: "fold", amount: 0 };
    } else {
      // Facing 5-bet+: shove with AA/KK; call with QQ/AKs/AKo (pot odds ~26% required, equity ~45-55%)
      const isPair = hand.length === 2 && hand[0] === hand[1];
      const pr = isPair ? hand[0] : "";
      if (pr === "A" || pr === "K") return { action: "raise", amount: maxStack };
      const call5bSet = new Set(["QQ","AKs","AKo"]);
      if (call5bSet.has(hand)) return { action: "call", amount: 0 };
      return { action: "fold", amount: 0 };
    }
  }
}

function aiPostflopDecide(
  player: Player,
  community: Card[],
  currentBet: number,
  pot: number,
  street: Street,
  bigBlind: number,
): { action: "fold" | "check" | "call" | "raise"; amount: number } {
  if (!player.holeCards) return { action: "fold", amount: 0 };
  const result = evaluateBestHand(player.holeCards, community);
  const strength = handStrengthNorm(result);
  const rh = (x: number) => Math.max(bigBlind, Math.round(x * 2) / 2);

  // Tighten thresholds on later streets to prevent triple-barrels with underpairs/air
  // handStrengthNorm: pair=0.125, two-pair=0.25, trips=0.375, straight=0.5, flush=0.625, fh=0.75
  // Flop: pair is enough to c-bet or call
  // Turn: require two pair+ to continue betting; fold pair to a bet
  // River: same as turn — two pair+ to bet or call
  const isTurnOrLater = street === "turn" || street === "river";
  const betThreshold  = isTurnOrLater ? 0.25 : 0.125;  // turn/river: two pair+; flop: pair+
  const callThreshold = isTurnOrLater ? 0.25 : 0.125;

  if (currentBet === 0) {
    if (strength >= 0.625) return { action: "raise", amount: rh(pot) };           // flush+: pot
    if (strength >= 0.375) return { action: "raise", amount: rh(pot * 2 / 3) };   // trips/straight: 2/3 pot
    if (strength >= 0.25)  return { action: "raise", amount: rh(pot / 2) };       // two pair: 1/2 pot
    if (strength >= betThreshold) return { action: "raise", amount: rh(pot / 3) }; // pair (flop only): 1/3 pot
    return { action: "check", amount: 0 };
  } else {
    if (strength >= 0.25) return { action: "call", amount: 0 };                   // two pair+: always call
    if (strength >= callThreshold && Math.random() > 0.4) return { action: "call", amount: 0 }; // pair (flop): 60%
    return { action: "fold", amount: 0 };
  }
}

function buildPreflopQueue(players: Player[], dealerIdx: number): number[] {
  const n = players.length;
  const firstIdx = n === 2 ? dealerIdx : (dealerIdx + 3) % n;
  const queue: number[] = [];
  for (let i = 0; i < n; i++) {
    const id = (firstIdx + i) % n;
    if (!players[id].folded) queue.push(id);
  }
  return queue;
}

function buildPostflopQueue(players: Player[], dealerIdx: number): number[] {
  const n = players.length;
  const firstIdx = n === 2 ? (dealerIdx + 1) % n : (dealerIdx + 1) % n;
  const queue: number[] = [];
  for (let i = 0; i < n; i++) {
    const id = (firstIdx + i) % n;
    if (!players[id].folded && !players[id].isAllIn) queue.push(id);
  }
  return queue;
}

function activePlayers(players: Player[]) {
  return players.filter(p => !p.folded);
}

function fmtCard(c: Card): string {
  return `${c.rank}${SUIT_SYMBOLS[c.suit]}`;
}

function runoutState(prev: GameState): GameState {
  const deck = [...prev.deck];
  let community = [...prev.community];
  const players = prev.players.map(p => ({ ...p }));
  const newLog = [...prev.log];

  newLog.push("(전원 올인 — 자동 런아웃)");

  if (community.length === 3) {
    community.push(deck.shift()!);
    newLog.push(`---턴---`);
    newLog.push(fmtCard(community[3]));
  }
  if (community.length === 4) {
    community.push(deck.shift()!);
    newLog.push(`---리버---`);
    newLog.push(fmtCard(community[4]));
  }

  const active = players.filter(p => !p.folded);
  const results = active.map(p => ({
    player: p,
    result: evaluateBestHand(p.holeCards!, community),
  }));
  results.sort((a, b) => b.result.score - a.result.score);
  const topScore = results[0].result.score;
  const winners = results.filter(r => r.result.score === topScore);
  const share = prev.pot / winners.length;
  winners.forEach(w => { players[w.player.id].chips += share; });
  players.forEach(p => { if (!p.folded) p.lastAction = "showdown"; });

  const resultEntries = winners.map(w => ({
    winnerId: w.player.id,
    amount: share,
    handName: w.result.name,
  }));
  const wNames = winners.map(w =>
    w.player.isHero ? `${w.player.position} (나)` : w.player.position
  ).join(", ");
  if (winners.length === 1) {
    newLog.push(`쇼다운 → ${wNames} 승리 (${share.toFixed(1)}bb)`);
  } else {
    newLog.push(`쇼다운 → 팟 스플릿 — ${wNames} (${share.toFixed(1)}bb씩)`);
  }

  return {
    ...prev,
    players,
    pot: 0,
    deck,
    community,
    street: "showdown",
    currentBet: 0,
    actingQueue: [],
    log: newLog,
    phase: "hand_result",
    handResult: resultEntries,
  };
}

// ─── Chip bet display ────────────────────────────────────────────────────────

// TDA/EPT denominations mapped to bb thresholds (perspective side-view stack)
const CHIP_DENOMS = [
  { value: 100, fill: "#9ca3af", side: "#6b7280" }, // Grey
  { value: 25,  fill: "#f97316", side: "#c2410c" }, // Orange
  { value: 10,  fill: "#2563eb", side: "#1d4ed8" }, // Blue
  { value: 5,   fill: "#ef4444", side: "#dc2626" }, // Red
  { value: 2,   fill: "#a855f7", side: "#9333ea" }, // Purple
  { value: 1,   fill: "#374151", side: "#1f2937" }, // Black
  { value: 0.5, fill: "#22c55e", side: "#16a34a" }, // Green
] as const;

function decomposeChips(amount: number) {
  let rem = Math.round(amount * 2) / 2;
  const chips: (typeof CHIP_DENOMS)[number][] = [];
  for (const d of CHIP_DENOMS) {
    while (rem >= d.value - 0.001 && chips.length < 8) {
      chips.push(d);
      rem = Math.round((rem - d.value) * 10) / 10;
    }
  }
  return chips;
}

function PokerChipStack({ amount }: { amount: number }) {
  const chips = decomposeChips(amount);
  const n = Math.max(chips.length, 1);

  const CX = 21;
  const RX = 19;
  const RY = 5;
  const STEP = 9;
  const SIDE = 8;
  const W = 42;
  const PAD = 2;

  // SVG height: top pad + top RY + (n-1) steps + side band + bottom pad
  const H = PAD + RY + (n - 1) * STEP + SIDE + PAD;
  // Bottom chip ellipse center Y (chip 0 = bottom)
  const cy0 = PAD + RY + (n - 1) * STEP;

  return (
    <div style={{ animation: "chipIn 0.28s cubic-bezier(0.34, 1.56, 0.64, 1) both" }}>
      <div className="flex flex-col items-center gap-0.5">
        <svg width={W} height={H} style={{ filter: "drop-shadow(0 3px 5px rgba(0,0,0,0.7))", overflow: "visible" }}>
          {/* Draw bottom chip first, top chip last so upper chips render on top */}
          {chips.map((chip, i) => {
            const cy = cy0 - i * STEP;
            return (
              <g key={i}>
                {/* Cylindrical side band */}
                <rect x={CX - RX} y={cy} width={RX * 2} height={SIDE} fill={chip.side} />
                {/* Left/right depth shadow */}
                <rect x={CX - RX}     y={cy} width={2} height={SIDE} fill="rgba(0,0,0,0.38)" />
                <rect x={CX + RX - 2} y={cy} width={2} height={SIDE} fill="rgba(0,0,0,0.38)" />
                {/* Top rim highlight */}
                <rect x={CX - RX + 2} y={cy} width={RX * 2 - 4} height={1.5} fill="rgba(255,255,255,0.22)" />
                {/* Top ellipse face */}
                <ellipse cx={CX} cy={cy} rx={RX} ry={RY} fill={chip.fill} />
                {/* Edge marks (6 spokes at 60° intervals) */}
                {Array.from({ length: 6 }, (_, j) => {
                  const a = (j * 60 * Math.PI) / 180;
                  return (
                    <line
                      key={j}
                      x1={CX + RX * 0.72 * Math.cos(a)} y1={cy + RY * 0.72 * Math.sin(a)}
                      x2={CX + RX * Math.cos(a)}         y2={cy + RY * Math.sin(a)}
                      stroke="rgba(255,255,255,0.65)" strokeWidth="2.5" strokeLinecap="round"
                    />
                  );
                })}
                {/* Ellipse outline */}
                <ellipse cx={CX} cy={cy} rx={RX} ry={RY} fill="none" stroke="rgba(255,255,255,0.28)" strokeWidth="1" />
              </g>
            );
          })}
        </svg>
        <span className="text-[8px] font-bold text-slate-300 leading-none tabular-nums">
          {amount % 1 === 0 ? amount.toFixed(0) : amount.toFixed(1)}bb
        </span>
      </div>
    </div>
  );
}

function chipPositionList(n: number) {
  return Array.from({ length: n }, (_, i) => {
    const angle = ((-90 + (i * 360) / n) * Math.PI) / 180;
    // ~55% of seat radii (62, 56) → chips appear just inside the felt oval
    return { x: 50 + 34 * Math.cos(angle), y: 50 + 30 * Math.sin(angle) };
  });
}

// ─── Card display ─────────────────────────────────────────────────────────────

function CardFace({ card, small }: { card: Card; small?: boolean }) {
  const sym = SUIT_SYMBOLS[card.suit];
  const col = SUIT_COLORS[card.suit];
  const sz = small ? "w-10 h-16 text-xs" : "w-14 h-20 text-base";
  return (
    <div className={`${sz} rounded-lg bg-white border border-slate-300 shadow flex flex-col p-1 select-none overflow-hidden`}>
      <div className={`font-black leading-none ${col} flex gap-0.5 items-center`}>
        <span className="text-slate-900">{card.rank}</span>
        <span className={`text-xs ${col}`}>{sym}</span>
      </div>
      <div className={`flex-1 flex items-center justify-center ${col} ${small ? "text-base" : "text-2xl"}`}>{sym}</div>
      <div className={`font-black leading-none rotate-180 ${col} flex gap-0.5 items-center`}>
        <span className="text-slate-900">{card.rank}</span>
        <span className={`text-xs ${col}`}>{sym}</span>
      </div>
    </div>
  );
}

function CardBack({ small }: { small?: boolean }) {
  const sz = small ? "w-10 h-16" : "w-14 h-20";
  return (
    <div className={`${sz} rounded-lg bg-gradient-to-br from-blue-800 to-blue-950 border-2 border-blue-700 shadow flex items-center justify-center`}>
      <div className="w-2/3 h-3/4 rounded border border-blue-600 flex items-center justify-center">
        <span className="text-blue-500 text-xs font-bold">★</span>
      </div>
    </div>
  );
}

// ─── Seat display ─────────────────────────────────────────────────────────────

function SeatBadge({ player, isActive, pot, showCards, isWinner }: { player: Player; isActive: boolean; pot: number; showCards?: boolean; isWinner?: boolean }) {
  const actionColor =
    player.lastAction === "raise" || player.lastAction === "3bet" ? "text-emerald-400"
    : player.lastAction === "fold" ? "text-red-400"
    : player.lastAction === "call" || player.lastAction === "check" ? "text-blue-400"
    : "text-slate-400";

  return (
    <div className={`flex flex-col items-center gap-1 transition-all ${player.folded ? "opacity-40" : ""}`}>
      {/* Cards */}
      <div className="flex gap-0.5">
        {player.holeCards ? (
          player.isHero || showCards || (player.folded === false && player.lastAction === "showdown") ? (
            <>
              <CardFace card={player.holeCards[0]} small />
              <CardFace card={player.holeCards[1]} small />
            </>
          ) : (
            <>
              <CardBack small />
              <CardBack small />
            </>
          )
        ) : (
          <div className="w-[88px] h-16 opacity-0" />
        )}
      </div>
      {/* Name badge */}
      <div
        className={`px-2 py-0.5 rounded-lg text-xs font-bold border-2 transition-all ${
          isWinner
            ? "bg-amber-900/40 border-amber-400 text-amber-200"
            : isActive
            ? "bg-yellow-500/20 border-yellow-400 text-yellow-300 ring-1 ring-yellow-400/40"
            : player.isHero
            ? "bg-emerald-900/40 border-emerald-500 text-emerald-300"
            : "bg-slate-800 border-slate-600 text-slate-300"
        }`}
        style={isWinner ? { animation: "winnerPulse 1.1s ease-in-out infinite" } : undefined}
      >
        {player.isHero ? "나" : AI_NAMES[player.id - 1]}
        {player.isHero && <span className="ml-1">★</span>}
      </div>
      {/* Position + chips */}
      <div className="flex flex-col items-center gap-0.5">
        <span className="text-xs font-black text-slate-200 tracking-widest">{player.position}</span>
        <span className="text-[11px] font-bold text-white">{player.chips.toFixed(1)}bb</span>
        {player.bet > 0 && (
          <span className="text-[10px] text-amber-400 font-bold">bet: {player.bet.toFixed(1)}</span>
        )}
        {player.lastAction && (
          <span className={`text-[10px] font-bold ${actionColor}`}>{player.lastAction}</span>
        )}
      </div>
    </div>
  );
}

// ─── Main client ─────────────────────────────────────────────────────────────

export function AIGameClient() {
  const [config, setConfig] = useState<SetupConfig>(DEFAULT_CONFIG);

  const [state, setState] = useState<GameState>({
    phase: "setup",
    numPlayers: 6,
    config: DEFAULT_CONFIG,
    players: [],
    deck: [],
    community: [],
    pot: 0,
    street: "preflop",
    currentBet: 0,
    actingQueue: [],
    dealerIdx: 0,
    handNum: 0,
    bigBlind: INITIAL_BIG_BLIND,
    smallBlind: INITIAL_SMALL_BLIND,
    blindLevel: 1,
    log: [],
    handResult: null,
  });

  const [blindUpNotif, setBlindUpNotif] = useState<string | null>(null);

  const stateRef = useRef(state);
  stateRef.current = state;

  const logRef = useRef<HTMLDivElement>(null);

  const [handAnalysis, setHandAnalysis] = useState<{ status: "idle" | "loading" | "done"; text: string }>({ status: "idle", text: "" });
  const handAnalysisAbortRef = useRef<AbortController | null>(null);
  const analysisScrollRef = useRef<HTMLDivElement>(null);

  const [showRaisePanel, setShowRaisePanel] = useState(false);
  const [gameOver, setGameOver] = useState<"win" | "loss" | null>(null);
  const [showRangeModal, setShowRangeModal] = useState(false);

  // ── Game initialization ───────────────────────────────────────────────────

  const startHand = useCallback((
    cfg: SetupConfig,
    players: Player[],
    dealerIdx: number,
    handNum: number,
  ) => {
    const n = cfg.numPlayers;
    const deck = createShuffledDeck();
    const { bb: bigBlind, sb: smallBlind, level: blindLevel } = getBlindLevel(handNum);

    const newPlayers = players.map(p => ({
      ...p,
      bet: 0,
      folded: false,
      isAllIn: false,
      lastAction: "",
      holeCards: [deck.shift()!, deck.shift()!] as [Card, Card],
      position: getPositionLabel((p.id - dealerIdx + n) % n, n),
    }));

    const sbIdx = n === 2 ? dealerIdx : (dealerIdx + 1) % n;
    const bbIdx = n === 2 ? (dealerIdx + 1) % n : (dealerIdx + 2) % n;

    const sbPost = Math.min(smallBlind, newPlayers[sbIdx].chips);
    newPlayers[sbIdx].chips = Math.max(0, newPlayers[sbIdx].chips - sbPost);
    newPlayers[sbIdx].bet = sbPost;
    newPlayers[sbIdx].lastAction = "SB";
    if (newPlayers[sbIdx].chips <= 0) newPlayers[sbIdx].isAllIn = true;

    const bbPost = Math.min(bigBlind, newPlayers[bbIdx].chips);
    newPlayers[bbIdx].chips = Math.max(0, newPlayers[bbIdx].chips - bbPost);
    newPlayers[bbIdx].bet = bbPost;
    newPlayers[bbIdx].lastAction = "BB";
    if (newPlayers[bbIdx].chips <= 0) newPlayers[bbIdx].isAllIn = true;

    let pot = sbPost + bbPost;
    const dealerPos = newPlayers[dealerIdx].position;
    const dealerSuffix = newPlayers[dealerIdx].isHero ? " (나)" : "";
    const initLog = [`핸드 #${handNum} 시작 — 딜러: ${dealerPos}${dealerSuffix}`];

    // Blind up notification
    const isBlindUp = handNum > 1 && (handNum - 1) % HANDS_PER_LEVEL === 0;
    if (isBlindUp) {
      initLog.push(`---BLIND UP Lv.${blindLevel}: ${smallBlind}/${bigBlind}---`);
      setBlindUpNotif(`BLIND UP!  Lv.${blindLevel}  SB ${smallBlind} / BB ${bigBlind}`);
      setTimeout(() => setBlindUpNotif(null), 3500);
    }

    // BB Ante (scales with current BB)
    if (cfg.ante > 0) {
      const anteAmt = Math.min(cfg.ante * bigBlind, newPlayers[bbIdx].chips);
      newPlayers[bbIdx].chips = Math.max(0, newPlayers[bbIdx].chips - anteAmt);
      if (newPlayers[bbIdx].chips <= 0) newPlayers[bbIdx].isAllIn = true;
      pot += anteAmt;
      initLog.push(`BB 앤티: ${anteAmt.toFixed(1)}`);
    }

    initLog.push("---프리플랍---");

    const queue = buildPreflopQueue(newPlayers, dealerIdx);

    setState(prev => ({
      ...prev,
      phase: "playing",
      numPlayers: n,
      config: cfg,
      players: newPlayers,
      deck,
      community: [],
      pot,
      street: "preflop",
      currentBet: bigBlind,
      actingQueue: queue,
      dealerIdx,
      handNum,
      bigBlind,
      smallBlind,
      blindLevel,
      log: initLog,
      handResult: null,
    }));
  }, []);

  const startGame = useCallback((cfg: SetupConfig) => {
    const initialPlayers = buildPlayers(cfg.numPlayers, 0, cfg.startStack);
    startHand(cfg, initialPlayers, 0, 1);
  }, [startHand]);

  // ── Action application ────────────────────────────────────────────────────

  const applyAction = useCallback((
    actorId: number,
    action: "fold" | "check" | "call" | "raise",
    raiseAmount?: number,
  ) => {
    setState(prev => {
      if (prev.actingQueue[0] !== actorId) return prev;

      const players = prev.players.map(p => ({ ...p }));
      const actor = players[actorId];
      const newLog = [...prev.log];
      let newPot = prev.pot;
      let newBet = prev.currentBet;
      let newQueue = [...prev.actingQueue.slice(1)];

      const actorLabel = actor.isHero ? `${actor.position} (나)` : actor.position;

      if (action === "fold") {
        actor.folded = true;
        actor.lastAction = "fold";
        newLog.push(`${actorLabel}: 폴드`);
        // Remove from queue just in case
        newQueue = newQueue.filter(id => id !== actorId);

      } else if (action === "check") {
        actor.lastAction = "check";
        newLog.push(`${actorLabel}: 체크`);

      } else if (action === "call") {
        const toCall = Math.min(newBet - actor.bet, actor.chips);
        actor.chips -= toCall;
        actor.bet += toCall;
        newPot += toCall;
        if (actor.chips <= 0) actor.isAllIn = true;
        const callAllin = actor.isAllIn ? " (올인)" : "";
        actor.lastAction = toCall === 0 ? "check" : `call ${newBet.toFixed(1)}${callAllin}`;
        newLog.push(`${actorLabel}: ${actor.lastAction}`);

      } else if (action === "raise") {
        const rawAmount = raiseAmount ?? newBet * 2;
        const maxPossible = actor.chips + actor.bet;
        // Clamp: totalRaise >= newBet prevents negative extra (bad AI amount degrades to call)
        const totalRaise = Math.min(Math.max(rawAmount, newBet), maxPossible);
        const extra = totalRaise - actor.bet; // always >= 0
        actor.chips -= extra;
        newPot += extra;
        actor.bet = totalRaise;
        if (actor.chips <= 0) actor.isAllIn = true;
        const raiseAllin = actor.isAllIn ? " (올인)" : "";

        if (totalRaise > newBet) {
          // Genuine raise: escalate bet and rebuild queue
          newBet = totalRaise;
          actor.lastAction = `raise ${totalRaise.toFixed(1)}${raiseAllin}`;
          newLog.push(`${actorLabel}: ${actor.lastAction}`);
          const n = players.length;
          newQueue = [];
          for (let i = 1; i <= n; i++) {
            const id = (actorId + i) % n;
            if (!players[id].folded && !players[id].isAllIn && id !== actorId) newQueue.push(id);
          }
        } else {
          // Desired raise was ≤ current bet — treated as call
          actor.lastAction = `call ${newBet.toFixed(1)}${raiseAllin}`;
          newLog.push(`${actorLabel}: ${actor.lastAction}`);
        }
      }

      // Check if hand is over (only 1 active)
      const stillActive = players.filter(p => !p.folded);
      if (stillActive.length === 1) {
        // Everyone else folded — winner
        const winner = stillActive[0];
        winner.chips += newPot;
        const wName = winner.isHero ? `${winner.position} (나)` : winner.position;
        newLog.push(`${wName} 승리 (${newPot.toFixed(1)}bb)`);
        return {
          ...prev, players, pot: 0, currentBet: newBet, actingQueue: [],
          log: newLog,
          phase: "hand_result",
          handResult: [{ winnerId: winner.id, amount: newPot, handName: "상대 폴드" }],
        };
      }

      // Check if this street is done (queue empty)
      if (newQueue.length === 0) {
        // Advance street
        const deck = [...prev.deck];
        let newCommunity = [...prev.community];
        let nextStreet: Street = prev.street;

        if (prev.street === "preflop") {
          nextStreet = "flop";
          newCommunity = [deck.shift()!, deck.shift()!, deck.shift()!];
        } else if (prev.street === "flop") {
          nextStreet = "turn";
          newCommunity = [...newCommunity, deck.shift()!];
        } else if (prev.street === "turn") {
          nextStreet = "river";
          newCommunity = [...newCommunity, deck.shift()!];
        } else if (prev.street === "river") {
          nextStreet = "showdown";
        }

        if (nextStreet === "showdown") {
          // Evaluate hands
          const active = players.filter(p => !p.folded);
          const results = active.map(p => ({
            player: p,
            result: evaluateBestHand(p.holeCards!, newCommunity),
          }));
          results.sort((a, b) => b.result.score - a.result.score);
          const topScore = results[0].result.score;
          const winners = results.filter(r => r.result.score === topScore);
          const share = newPot / winners.length;
          winners.forEach(w => { players[w.player.id].chips += share; });

          // Reveal all cards
          players.forEach(p => { if (!p.folded) p.lastAction = "showdown"; });

          const resultEntries = winners.map(w => ({
            winnerId: w.player.id,
            amount: share,
            handName: w.result.name,
          }));
          const wNames = winners.map(w => w.player.isHero ? `${w.player.position} (나)` : w.player.position).join(", ");
          if (winners.length === 1) {
            newLog.push(`쇼다운 → ${wNames} 승리 (${share.toFixed(1)}bb)`);
          } else {
            newLog.push(`쇼다운 → 팟 스플릿 — ${wNames} (${share.toFixed(1)}bb씩)`);
          }

          return {
            ...prev, players, pot: 0, deck, community: newCommunity,
            street: "showdown", currentBet: 0, actingQueue: [],
            log: newLog, phase: "hand_result", handResult: resultEntries,
          };
        }

        // Reset bets for new street
        players.forEach(p => { p.bet = 0; p.lastAction = p.lastAction === "fold" ? "fold" : ""; });
        const postQueue = buildPostflopQueue(players, prev.dealerIdx);
        const streetKo: Record<string, string> = { flop: "플랍", turn: "턴", river: "리버", showdown: "쇼다운" };
        newLog.push(`---${streetKo[nextStreet] ?? nextStreet}---`);

        // Log community cards dealt this street
        if (nextStreet === "flop") {
          newLog.push(newCommunity.map(fmtCard).join("  "));
        } else if (nextStreet === "turn") {
          newLog.push(fmtCard(newCommunity[3]));
        } else if (nextStreet === "river") {
          newLog.push(fmtCard(newCommunity[4]));
        }

        // All remaining players are all-in (or only 1 can-act player vs all-in opponents) — run out immediately
        if (postQueue.length === 0 || (postQueue.length === 1 && players.some(p => !p.folded && p.isAllIn))) {
          return runoutState({
            ...prev, players, pot: newPot, deck, community: newCommunity,
            street: nextStreet, currentBet: 0, actingQueue: [], log: newLog, handResult: null,
          });
        }

        return {
          ...prev, players, pot: newPot, deck, community: newCommunity,
          street: nextStreet, currentBet: 0, actingQueue: postQueue, log: newLog,
        };
      }

      return {
        ...prev, players, pot: newPot, currentBet: newBet, actingQueue: newQueue, log: newLog,
      };
    });
  }, []);

  // ── AI auto-act ───────────────────────────────────────────────────────────

  useEffect(() => {
    if (state.phase !== "playing" || state.actingQueue.length === 0) return;
    const actorId = state.actingQueue[0];
    const actor = state.players[actorId];
    if (!actor || actor.isHero || actor.folded) return;

    const timer = setTimeout(() => {
      const s = stateRef.current;

      let decision: { action: "fold" | "check" | "call" | "raise"; amount: number };
      if (s.street === "preflop") {
        // Pass dynamic bigBlind (not constant) and actual openRaise in chips (multiplier × BB)
        const pd = aiPreflopDecide(actor, s.currentBet, s.bigBlind, s.config.openRaise * s.bigBlind, s.pot);
        decision = { action: pd.action === "raise" ? "raise" : pd.action, amount: pd.amount };
      } else {
        decision = aiPostflopDecide(actor, s.community, s.currentBet, s.pot, s.street, s.bigBlind);
      }

      if (decision.action === "raise") {
        applyAction(actorId, "raise", decision.amount);
      } else if (decision.action === "call") {
        applyAction(actorId, "call");
      } else if (decision.action === "check") {
        applyAction(actorId, "check");
      } else {
        applyAction(actorId, "fold");
      }
    }, 650);

    return () => clearTimeout(timer);
  }, [state.actingQueue, state.phase, state.players, state.street, applyAction]);

  // ── All-in runout safety net ──────────────────────────────────────────────
  // Catches any edge case where actingQueue is empty but all active players
  // are all-in and the game is still in "playing" phase.
  useEffect(() => {
    if (state.phase !== "playing" || state.actingQueue.length !== 0) return;
    const active = state.players.filter(p => !p.folded);
    if (active.length < 2 || !active.every(p => p.isAllIn)) return;
    const timer = setTimeout(() => {
      setState(runoutState);
    }, 800);
    return () => clearTimeout(timer);
  }, [state.phase, state.actingQueue.length, state.street, state.players]);

  // Reset raise panel on each new hero turn
  useEffect(() => {
    setShowRaisePanel(false);
  }, [state.actingQueue]);

  // ── Log auto-scroll to bottom ────────────────────────────────────────────
  useEffect(() => {
    if (logRef.current) {
      logRef.current.scrollTop = logRef.current.scrollHeight;
    }
  }, [state.log]);

  // ── Analysis scroll to bottom ─────────────────────────────────────────────
  useEffect(() => {
    if (analysisScrollRef.current) {
      analysisScrollRef.current.scrollTop = analysisScrollRef.current.scrollHeight;
    }
  }, [handAnalysis.text]);

  // ── Hand analysis fetch ───────────────────────────────────────────────────
  const fetchHandAnalysis = useCallback(async () => {
    const s = stateRef.current;
    const heroPlayer = s.players[heroId];
    if (!heroPlayer || !heroPlayer.holeCards) return;

    handAnalysisAbortRef.current?.abort();
    const abort = new AbortController();
    handAnalysisAbortRef.current = abort;

    setHandAnalysis({ status: "loading", text: "" });

    const heroCards = heroPlayer.holeCards.map(c => `${c.rank}${SUIT_SYMBOLS[c.suit]}`);
    const community = s.community.map(c => `${c.rank}${SUIT_SYMBOLS[c.suit]}`);
    const heroResult = s.handResult?.find(r => r.winnerId === heroId);
    const heroWon = !!heroResult;
    const handName = s.handResult?.[0]?.handName ?? "";
    const totalPot = s.handResult?.reduce((sum, r) => sum + r.amount, 0) ?? 0;

    try {
      const res = await fetch("/api/analyze-game", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          heroCards,
          heroPosition: heroPlayer.position,
          community,
          log: s.log,
          heroWon,
          handName,
          totalPot,
          startStack: s.config.startStack,
        }),
        signal: abort.signal,
      });

      if (!res.body) return;
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let acc = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        acc += decoder.decode(value, { stream: true });
        setHandAnalysis({ status: "loading", text: acc });
      }
      setHandAnalysis({ status: "done", text: acc });
    } catch (err) {
      if ((err as Error).name !== "AbortError") {
        setHandAnalysis({ status: "done", text: "분석 중 오류가 발생했습니다." });
      }
    }
  }, []);

  // ── Hero actions ──────────────────────────────────────────────────────────

  const heroId = 0;
  const isHeroTurn = state.phase === "playing" && state.actingQueue[0] === heroId;
  const hero = state.players[heroId];
  const callAmount = hero ? Math.min(state.currentBet - hero.bet, hero.chips) : 0;

  // Pot-based bet sizing for hero
  const heroBet0 = hero?.bet ?? 0;
  const heroChips0 = hero?.chips ?? 0;
  const heroMaxRaise = heroChips0 + heroBet0;
  const heroCallAmt = Math.min(Math.max(0, state.currentBet - heroBet0), heroChips0);
  const heroPotAfterCall = state.pot + heroCallAmt;
  const rh = (x: number) => Math.round(x * 2) / 2;
  const minRaise = state.currentBet + state.bigBlind;
  const cr = (x: number) => Math.min(Math.max(x, minRaise), heroMaxRaise);
  const heroBetSizes = [
    { label: "1/3",  amount: cr(rh(heroBet0 + heroCallAmt + heroPotAfterCall / 3)) },
    { label: "1/2",  amount: cr(rh(heroBet0 + heroCallAmt + heroPotAfterCall / 2)) },
    { label: "2/3",  amount: cr(rh(heroBet0 + heroCallAmt + heroPotAfterCall * 2 / 3)) },
    { label: "팟",   amount: cr(rh(heroBet0 + heroCallAmt + heroPotAfterCall)) },
    { label: "올인", amount: heroMaxRaise },
  ];

  const handleNextHand = useCallback(() => {
    handAnalysisAbortRef.current?.abort();
    setHandAnalysis({ status: "idle", text: "" });
    const { config: cfg, players, dealerIdx, handNum } = stateRef.current;
    const alive = players.filter(p => p.chips > 0.05);
    const heroAlive = alive.some(p => p.isHero);

    if (!heroAlive) {
      setGameOver("loss");
      return;
    }
    if (alive.length === 1) {
      setGameOver("win");
      return;
    }
    if (alive.length < 2) {
      setState(prev => ({ ...prev, phase: "setup" }));
      return;
    }
    const newDealer = (dealerIdx + 1) % alive.length;
    const refreshed = alive.map((p, i) => ({ ...p, id: i }));
    startHand({ ...cfg, numPlayers: refreshed.length }, refreshed, newDealer, handNum + 1);
  }, [startHand]);

  // ── Oval seat layout ─────────────────────────────────────────────────────

  function seatPositions(n: number) {
    return Array.from({ length: n }, (_, i) => {
      const angle = ((-90 + (i * 360) / n) * Math.PI) / 180;
      // rx=62, ry=56 places seats clearly outside the felt oval (felt ≈ rx45%, ry43%)
      return { x: 50 + 62 * Math.cos(angle), y: 50 + 56 * Math.sin(angle) };
    });
  }

  // ── Setup screen ─────────────────────────────────────────────────────────

  if (state.phase === "setup") {
    const cfg = config;
    function optBtn(active: boolean) {
      return `py-2 rounded-xl text-sm font-bold border transition-all active:scale-95 ${
        active ? "bg-emerald-600 border-emerald-500 text-white shadow-sm shadow-emerald-900/50"
               : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
      }`;
    }

    return (
      <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
        <header className="border-b border-slate-800 px-6 py-4 bg-slate-900/40">
          <div className="max-w-3xl mx-auto flex items-center gap-3">
            <Link href="/level" className="text-slate-400 hover:text-white text-sm transition-colors">← 메뉴</Link>
            <span className="text-slate-700">|</span>
            <span className="font-bold text-white">AI 가상게임</span>
          </div>
        </header>

        <div className="flex-1 flex flex-col items-center justify-center px-6 py-10">
          <div className="max-w-sm w-full flex flex-col gap-6">
            {/* Title */}
            <div className="text-center flex flex-col gap-2">
              <span className="text-5xl">🤖</span>
              <h1 className="text-3xl font-black text-white">AI 가상게임</h1>
              <p className="text-slate-400 text-sm">GTO 기반 AI와 실전 텍사스 홀덤을 플레이하세요.</p>
            </div>

            {/* Settings card */}
            <div className="flex flex-col gap-5 p-5 bg-slate-900 border border-slate-700 rounded-2xl">

              {/* 플레이어 수 */}
              <div className="flex flex-col gap-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">플레이어 수</span>
                  <span className="text-emerald-400 text-xs font-bold">{cfg.numPlayers}인 테이블</span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {[2, 3, 4, 5, 6, 7, 8, 9].map(n => (
                    <button key={n} onClick={() => setConfig(c => ({ ...c, numPlayers: n }))} className={optBtn(cfg.numPlayers === n)}>
                      {n === 2 ? "HU" : `${n}인`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-800" />

              {/* 시작 스택 */}
              <div className="flex flex-col gap-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">시작 스택</span>
                  <span className="text-amber-400 text-xs font-bold">{cfg.startStack}bb</span>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {STACK_OPTIONS.map(s => (
                    <button key={s} onClick={() => setConfig(c => ({ ...c, startStack: s }))} className={optBtn(cfg.startStack === s)}>
                      {s}bb
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-800" />

              {/* BB 앤티 */}
              <div className="flex flex-col gap-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">BB 앤티</span>
                  <span className="text-violet-400 text-xs font-bold">
                    {cfg.ante === 0 ? "없음" : `${cfg.ante}bb`}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {ANTE_OPTIONS.map(opt => (
                    <button key={opt.value} onClick={() => setConfig(c => ({ ...c, ante: opt.value }))} className={optBtn(cfg.ante === opt.value)}>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="border-t border-slate-800" />

              {/* 오픈 레이즈 */}
              <div className="flex flex-col gap-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">오픈 레이즈 사이즈</span>
                  <span className="text-blue-400 text-xs font-bold">{cfg.openRaise}bb</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {RAISE_OPTIONS.map(opt => (
                    <button key={opt.value} onClick={() => setConfig(c => ({ ...c, openRaise: opt.value }))} className={optBtn(cfg.openRaise === opt.value)}>
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Summary */}
              <div className="rounded-xl bg-slate-800/60 border border-slate-700/50 px-4 py-3 flex flex-wrap gap-x-4 gap-y-1">
                {[
                  { label: "플레이어", val: `${cfg.numPlayers}인` },
                  { label: "스택",     val: `${cfg.startStack}bb` },
                  { label: "블라인드", val: "0.5bb / 1bb" },
                  { label: "앤티",     val: cfg.ante === 0 ? "없음" : `${cfg.ante}bb (BB)` },
                  { label: "오픈",     val: `${cfg.openRaise}bb` },
                ].map(({ label, val }) => (
                  <span key={label} className="text-xs text-slate-500">
                    {label}: <span className="text-slate-200 font-bold">{val}</span>
                  </span>
                ))}
              </div>
            </div>

            <button
              onClick={() => startGame(cfg)}
              className="w-full py-4 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-lg rounded-xl transition-all active:scale-95 shadow-lg shadow-emerald-900/40"
            >
              게임 시작 →
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Game screen ───────────────────────────────────────────────────────────

  const positions = seatPositions(state.players.length);
  const chipPositions = chipPositionList(state.players.length);
  const actorId = state.actingQueue[0];
  const winnerIds = new Set((state.handResult ?? []).map(r => r.winnerId));

  // Show total winnings as pot when hand is over (pot is zeroed after distribution)
  const displayPot = state.phase === "hand_result" && state.handResult
    ? state.handResult.reduce((sum, r) => sum + r.amount, 0)
    : state.pot;

  const streetLabel: Record<Street, string> = {
    preflop: "프리플랍", flop: "플랍", turn: "턴", river: "리버", showdown: "쇼다운",
  };

  const handleRestartGame = () => {
    setGameOver(null);
    handAnalysisAbortRef.current?.abort();
    setHandAnalysis({ status: "idle", text: "" });
    setState(prev => ({ ...prev, phase: "setup" }));
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col overflow-x-hidden">

      {/* ── Game Over Overlay ──────────────────────────────────────────────── */}
      {gameOver && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-6 bg-slate-900 border border-slate-700 rounded-2xl px-8 py-8 max-w-xs w-full mx-4 shadow-2xl text-center">
            {gameOver === "win" ? (
              <>
                <span className="text-6xl">🏆</span>
                <div className="flex flex-col gap-2">
                  <p className="text-2xl font-black text-amber-300">게임 승리!</p>
                  <p className="text-sm text-slate-300">게임에서 승리하였습니다.</p>
                  <p className="text-sm text-slate-400 mt-1">다시하시겠습니까?</p>
                </div>
              </>
            ) : (
              <>
                <span className="text-6xl">💸</span>
                <div className="flex flex-col gap-2">
                  <p className="text-2xl font-black text-red-400">게임 오버</p>
                  <p className="text-sm text-slate-300">스택을 모두 잃었습니다.</p>
                  <p className="text-sm text-slate-400 mt-1">다시하시겠습니까?</p>
                </div>
              </>
            )}
            <div className="flex gap-3 w-full">
              <button
                onClick={handleRestartGame}
                className="flex-1 py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-black rounded-xl text-sm transition-all active:scale-95"
              >다시 시작</button>
              <button
                onClick={() => setGameOver(null)}
                className="px-5 py-3 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 font-bold rounded-xl text-sm transition-all active:scale-95"
              >닫기</button>
            </div>
          </div>
        </div>
      )}

      {/* BLIND UP toast */}
      {blindUpNotif && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 px-5 py-2.5 bg-amber-500 text-slate-950 font-black text-sm rounded-full shadow-xl shadow-amber-900/50 whitespace-nowrap"
          style={{ animation: "chipIn 0.3s cubic-bezier(0.34,1.56,0.64,1) both" }}>
          {blindUpNotif}
        </div>
      )}

      {/* Header */}
      <header className="border-b border-slate-800 px-4 py-3 bg-slate-900/60 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link href="/level" className="text-slate-500 hover:text-white text-sm transition-colors">← 메뉴</Link>
            <span className="text-slate-700">|</span>
            <span className="text-sm font-bold text-white">AI 가상게임</span>
            <span className="text-xs text-slate-500">핸드 #{state.handNum}</span>
            <span className="text-xs font-bold px-1.5 py-0.5 rounded bg-amber-900/40 border border-amber-700 text-amber-400">
              Lv.{state.blindLevel}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500">
              블라인드 <span className="text-slate-300 font-bold">{state.smallBlind}/{state.bigBlind}</span>
            </span>
            <span className={`text-xs font-bold px-2 py-1 rounded-full border ${
              state.street === "showdown" ? "bg-amber-900/40 text-amber-300 border-amber-700"
              : "bg-slate-800 text-slate-300 border-slate-700"
            }`}>{streetLabel[state.street]}</span>
            <span className="text-xs text-slate-400">팟: <span className="text-white font-bold">{displayPot.toFixed(1)}</span></span>
            {hero && <span className="text-xs text-slate-400">내 스택: <span className="text-emerald-400 font-bold">{hero.chips.toFixed(1)}</span></span>}
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col lg:flex-row max-w-5xl mx-auto w-full px-4 pt-12 pb-8 gap-6">
        {/* Table */}
        <div className="flex-1 flex flex-col items-center gap-10">
          {/* Oval table — mt/mb account for seat badges overflowing outside container */}
          <div className="relative w-80 h-56 md:w-[440px] md:h-72 mt-20 mb-24 overflow-visible">
            {/* Felt */}
            <div className="absolute inset-4 rounded-[50%] bg-emerald-900 border-4 border-amber-800 shadow-2xl">
              <div className="absolute inset-3 rounded-[50%] border border-emerald-700/50" />
              {/* Pot + community */}
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
                <span className="text-amber-300 text-sm font-black tracking-widest drop-shadow-sm">POT: {displayPot.toFixed(1)}bb</span>
                {state.community.length > 0 && (
                  <div className="flex gap-1">
                    {state.community.map((c, i) => (
                      <CardFace key={i} card={c} small />
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Seats */}
            {state.players.map((player, i) => {
              const { x, y } = positions[i];
              const isActive = actorId === player.id && state.phase === "playing";
              return (
                <div
                  key={player.id}
                  className="absolute transform -translate-x-1/2 -translate-y-1/2"
                  style={{ left: `${x}%`, top: `${y}%` }}
                >
                  <SeatBadge player={player} isActive={isActive} pot={state.pot} showCards={state.phase === "hand_result" && !player.folded} isWinner={state.phase === "hand_result" && winnerIds.has(player.id)} />
                </div>
              );
            })}

            {/* Bet chips */}
            {state.players.map((player, i) => {
              if (player.bet <= 0 || player.folded) return null;
              const { x, y } = chipPositions[i];
              return (
                <div
                  key={`chip-${player.id}-${player.bet}`}
                  className="absolute transform -translate-x-1/2 -translate-y-1/2 z-10"
                  style={{ left: `${x}%`, top: `${y}%` }}
                >
                  <PokerChipStack amount={player.bet} />
                </div>
              );
            })}
          </div>

          {/* Hero cards (large) */}
          {hero && !hero.folded && hero.holeCards && (
            <div className="flex flex-col items-center gap-2">
              <span className="text-xs text-slate-400">나의 핸드 ({hero.position})</span>
              <div className="relative inline-flex gap-3">
                <CardFace card={hero.holeCards[0]} />
                <CardFace card={hero.holeCards[1]} />
                {state.street === "preflop" && (
                  <button
                    onMouseDown={() => {
                      setShowRangeModal(true);
                      const close = () => { setShowRangeModal(false); window.removeEventListener("mouseup", close); };
                      window.addEventListener("mouseup", close);
                    }}
                    onTouchStart={() => setShowRangeModal(true)}
                    onTouchEnd={() => setShowRangeModal(false)}
                    onTouchCancel={() => setShowRangeModal(false)}
                    title="프리플랍 핸드 레인지 보기"
                    className="absolute -top-2 -right-10 w-5 h-5 rounded-full border border-slate-500 bg-slate-800/90 hover:bg-slate-700 hover:border-slate-400 text-slate-300 hover:text-white font-black text-[11px] flex items-center justify-center shadow select-none"
                  >?</button>
                )}
              </div>
            </div>
          )}

          {/* Preflop range modal */}
          {showRangeModal && hero?.holeCards && (() => {
            const heroPos = GTO_POSITIONS.has(hero.position) ? hero.position : "UTG";
            const posRaw = (rfiRanges.positions as Record<string, Record<string, Record<string, { open: number }>>>)[heroPos];
            const rangeData = posRaw?.["100bb"] ?? posRaw?.["50bb"] ?? {};
            const heroHand = cardsToHandString(hero.holeCards[0], hero.holeCards[1]);
            return (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 pointer-events-none">
                <div className="bg-slate-900 border border-slate-700 rounded-2xl p-5 w-full max-w-sm shadow-2xl flex flex-col gap-4">
                  <div className="flex flex-col gap-0.5">
                    <p className="text-sm font-black text-white">{heroPos} 프리플랍 레인지</p>
                    <p className="text-xs text-slate-400">
                      내 핸드: <span className="text-amber-300 font-bold">{heroHand}</span>
                      <span className="ml-2 text-slate-500">· RFI {Math.round(rfiLookup(heroPos, heroHand) * 100)}%</span>
                    </p>
                  </div>
                  <RangeGrid rangeData={rangeData} highlightHand={heroHand} />
                </div>
              </div>
            );
          })()}

          {/* Action buttons / result */}
          {state.phase === "playing" && isHeroTurn && !hero?.folded && (
            <div className="flex flex-col items-center gap-2 w-full max-w-xs">
              <p className="text-xs text-slate-400 font-semibold">액션을 선택하세요</p>

              {/* Fold / Check-Call / Raise row */}
              <div className="grid grid-cols-3 gap-2 w-full">
                <button
                  onClick={() => applyAction(heroId, "fold")}
                  className="py-3 bg-red-900/40 hover:bg-red-900/60 border border-red-800 text-red-300 font-bold rounded-xl text-sm transition-all active:scale-95"
                >폴드</button>

                {state.currentBet === 0 || (hero && hero.bet >= state.currentBet) ? (
                  <button
                    onClick={() => applyAction(heroId, "check")}
                    className="py-3 bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 font-bold rounded-xl text-sm transition-all active:scale-95"
                  >체크</button>
                ) : (
                  <button
                    onClick={() => applyAction(heroId, "call")}
                    className="py-3 bg-blue-900/50 hover:bg-blue-900/70 border border-blue-700 text-blue-300 font-bold rounded-xl text-sm transition-all active:scale-95"
                  >콜 {callAmount.toFixed(1)}bb</button>
                )}

                <button
                  onClick={() => setShowRaisePanel(v => !v)}
                  className={`py-3 border font-bold rounded-xl text-sm transition-all active:scale-95 ${
                    showRaisePanel
                      ? "bg-emerald-700/50 border-emerald-500 text-emerald-200"
                      : "bg-emerald-900/40 hover:bg-emerald-900/70 border-emerald-800 text-emerald-300"
                  }`}
                >레이즈</button>
              </div>

              {/* Pot-fraction sizes (visible only after Raise is clicked) */}
              {showRaisePanel && (
                <div className="grid grid-cols-5 gap-1 w-full">
                  {heroBetSizes.map(({ label, amount }) => (
                    <button
                      key={label}
                      onClick={() => {
                        applyAction(heroId, "raise", amount);
                        setShowRaisePanel(false);
                      }}
                      className="py-2 flex flex-col items-center bg-emerald-900/40 hover:bg-emerald-900/70 border border-emerald-800 text-emerald-300 font-bold rounded-lg transition-all active:scale-95"
                    >
                      <span className="text-[11px]">{label}</span>
                      <span className="text-[9px] font-normal text-emerald-500">{amount.toFixed(1)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {state.phase === "playing" && !isHeroTurn && (
            <div className="text-xs text-slate-500 animate-pulse">AI 생각 중...</div>
          )}

          {state.phase === "hand_result" && (
            <div className="flex flex-col items-center gap-3 w-full max-w-sm">
              {(() => {
                const results = state.handResult ?? [];
                const isSplit = results.length > 1;

                if (isSplit) {
                  const heroWon = results.some(r => state.players.find(p => p.id === r.winnerId)?.isHero);
                  const names = results.map(r => {
                    const w = state.players.find(p => p.id === r.winnerId);
                    return w?.isHero ? "나" : AI_NAMES[(r.winnerId - 1)];
                  }).join(" & ");
                  return (
                    <div className={`w-full text-center px-4 py-3 rounded-xl border ${
                      heroWon
                        ? "bg-amber-900/25 border-amber-500 text-amber-300"
                        : "bg-slate-800 border-slate-600 text-slate-300"
                    }`}>
                      <p className="font-black text-base">팟 스플릿</p>
                      <p className="text-sm opacity-90">{names} — 각 {results[0]?.amount.toFixed(1)}bb</p>
                      <p className="text-xs opacity-60 mt-0.5">{results[0]?.handName}</p>
                    </div>
                  );
                }

                return results.map((r, i) => {
                  const winner = state.players.find(p => p.id === r.winnerId);
                  const wName = winner?.isHero ? "내가" : `${AI_NAMES[(r.winnerId - 1)]}이`;
                  return (
                    <div key={i} className={`w-full text-center px-4 py-3 rounded-xl border ${
                      winner?.isHero ? "bg-emerald-900/30 border-emerald-600 text-emerald-300" : "bg-slate-800 border-slate-600 text-slate-300"
                    }`}>
                      <p className="font-black text-base">{wName} 승리!</p>
                      <p className="text-sm opacity-80">{r.handName} — {r.amount.toFixed(1)}bb</p>
                    </div>
                  );
                });
              })()}
              <button
                onClick={handleNextHand}
                className="w-full py-3 bg-emerald-600 hover:bg-emerald-500 text-white font-bold rounded-xl text-sm transition-all active:scale-95"
              >다음 핸드 →</button>
              <button
                onClick={fetchHandAnalysis}
                disabled={handAnalysis.status === "loading"}
                className={`w-full py-2 border font-medium rounded-xl text-xs transition-all active:scale-95 ${
                  handAnalysis.status === "loading"
                    ? "bg-slate-800 border-slate-700 text-slate-500 cursor-not-allowed"
                    : handAnalysis.status === "done"
                    ? "bg-violet-900/30 border-violet-700 text-violet-300 hover:bg-violet-900/50"
                    : "bg-slate-800 border-slate-600 text-slate-300 hover:bg-slate-700"
                }`}
              >
                {handAnalysis.status === "loading" ? "분석 중..." : handAnalysis.status === "done" ? "🔍 재분석" : "🔍 핸드 분석"}
              </button>

              {/* Analysis panel */}
              {handAnalysis.status !== "idle" && (
                <div className="w-full rounded-xl border border-violet-800/50 bg-slate-900 overflow-hidden">
                  <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800 bg-violet-900/20">
                    <span className="text-xs">🤖</span>
                    <span className="text-xs font-bold text-violet-300">GPT-4o mini 핸드 분석</span>
                    {handAnalysis.status === "loading" && (
                      <span className="ml-auto text-[10px] text-slate-500 animate-pulse">분석 중...</span>
                    )}
                  </div>
                  <div
                    ref={analysisScrollRef}
                    className="max-h-[480px] overflow-y-auto px-3 py-3"
                  >
                    {handAnalysis.status === "loading" && handAnalysis.text === "" ? (
                      <p className="text-xs text-slate-500 animate-pulse">분석 생성 중...</p>
                    ) : (
                      <div className="space-y-1.5">
                        {handAnalysis.text.split("\n").map((line, i) => {
                          if (!line.trim()) return <div key={i} className="h-2" />;
                          // Section header: [1], [2], etc. inside bold
                          const isSection = /^\*\*\[/.test(line.trim());
                          const parts = line.split(/(\*\*[^*]+\*\*)/g);
                          return (
                            <p key={i} className={`text-xs leading-relaxed ${isSection ? "mt-3 text-violet-200" : "text-slate-300"}`}>
                              {parts.map((part, j) =>
                                part.startsWith("**") && part.endsWith("**")
                                  ? <span key={j} className={`font-bold ${isSection ? "text-violet-300" : "text-white"}`}>{part.slice(2, -2)}</span>
                                  : part
                              )}
                            </p>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Action log */}
        <div className="w-full lg:w-60 shrink-0 flex flex-col gap-2 lg:sticky lg:top-16 lg:self-start">
          <p className="text-xs font-bold text-slate-300 uppercase tracking-widest">액션 로그</p>
          <div ref={logRef} className="flex flex-col gap-1 overflow-y-auto pr-1" style={{ maxHeight: "calc(100vh - 120px)" }}>
            {state.log.map((entry, i) => {
              // Street divider: ---프리플랍---, ---플랍---, etc.
              const streetMatch = entry.match(/^---(.+)---$/);
              if (streetMatch) {
                const label = streetMatch[1];
                // BLIND UP divider
                if (label.startsWith("BLIND UP")) {
                  return (
                    <div key={i} className="flex items-center gap-2 mt-3 mb-1 border-t-2 border-amber-500 pt-1.5">
                      <span className="text-xs font-black tracking-widest text-amber-400">{label}</span>
                    </div>
                  );
                }
                const STREET_COLORS: Record<string, string> = {
                  프리플랍: "text-slate-200 border-slate-500",
                  플랍:     "text-emerald-400 border-emerald-700",
                  턴:       "text-blue-400 border-blue-700",
                  리버:     "text-violet-400 border-violet-700",
                  쇼다운:   "text-amber-400 border-amber-700",
                };
                const col = STREET_COLORS[label] ?? "text-slate-300 border-slate-600";
                return (
                  <div key={i} className={`flex items-center gap-2 mt-2 mb-0.5 border-t-2 pt-1.5 ${col}`}>
                    <span className="text-xs font-black tracking-widest">{label}</span>
                  </div>
                );
              }
              // Hand start
              if (entry.startsWith("핸드 #")) {
                return <p key={i} className="text-[11px] text-slate-500 font-mono mt-1 mb-0.5">{entry}</p>;
              }
              // Split pot
              if (entry.includes("팟 스플릿")) {
                return <p key={i} className="text-xs font-bold text-amber-400">{entry}</p>;
              }
              // Win/showdown result
              if (entry.includes("승리")) {
                return <p key={i} className="text-xs font-bold text-emerald-400">{entry}</p>;
              }
              // Hero action
              if (entry.includes("(나)")) {
                return <p key={i} className="text-xs font-bold text-white">{entry}</p>;
              }
              // All-in runout indicator
              if (entry.includes("전원 올인")) {
                return <p key={i} className="text-[11px] text-amber-500 italic my-0.5">{entry}</p>;
              }
              // Showdown result line
              if (entry.includes("쇼다운 →")) {
                return <p key={i} className="text-[11px] text-slate-400 italic">{entry}</p>;
              }
              // Ante / blind metadata
              if (entry.includes("앤티")) {
                return <p key={i} className="text-[11px] text-slate-500 italic">{entry}</p>;
              }
              // Community cards (suit symbols, no colon) — colored per suit
              if (!entry.includes(":") && /[♠♥♦♣]/.test(entry)) {
                const tokens = entry.split(/\s+/).filter(Boolean);
                return (
                  <div key={i} className="flex gap-2.5 py-1">
                    {tokens.map((token, j) => {
                      const color = /[♥♦]/.test(token) ? "text-red-400" : "text-slate-100";
                      return (
                        <span key={j} className={`text-[20px] font-bold font-mono leading-tight ${color}`}>{token}</span>
                      );
                    })}
                  </div>
                );
              }
              // Regular AI action
              return <p key={i} className="text-xs text-slate-300">{entry}</p>;
            })}
          </div>
        </div>
      </main>
    </div>
  );
}
