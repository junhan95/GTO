"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  createShuffledDeck, cardsToHandString, getPositionLabel,
  SUIT_SYMBOLS, SUIT_COLORS, Card, rankValue,
} from "@/lib/poker/deck";
import { evaluateBestHand, handStrengthNorm, calculateEquity, getBestHandCards } from "@/lib/poker/eval";
import rfiRanges from "@/data/ranges/rfi.json";
import { RangeGrid } from "@/components/poker/RangeGrid";
import {
  calculateICM,
  icmPressure as calcICMPressure,
  PAYOUT_STRUCTURES,
  isPushFoldSituation,
} from "@/lib/gto/icm";
import {
  type ReplayStep,
  type SavedHandRecord,
  HAND_HISTORY_KEY,
  MAX_SAVED_HANDS,
} from "@/lib/replay";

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
type AiDifficulty = "easy" | "medium" | "hard";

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

function getBlindLevel(handNum: number, gameType: "cash" | "tournament") {
  if (gameType === "cash") {
    return { bb: 1, sb: 0.5, level: 1 };
  }
  const idx = Math.min(Math.floor((handNum - 1) / HANDS_PER_LEVEL), BLIND_SCHEDULE.length - 1);
  return { ...BLIND_SCHEDULE[idx], level: idx + 1 };
}

// ─── Setup config ─────────────────────────────────────────────────────────────

interface SetupConfig {
  gameType: "cash" | "tournament";
  numPlayers: number;
  startStack:  number;       // bb: 25 | 50 | 100 | 200
  ante:        number;       // bb: 0 | 0.5 | 1
  openRaise:   number;       // bb: 2 | 2.5 | 3
  difficulty:  AiDifficulty; // easy | medium | hard
  payoutStructure: string;   // key into PAYOUT_STRUCTURES (tournament only)
}

const DEFAULT_CONFIG: SetupConfig = {
  gameType:        "cash",
  numPlayers:      6,
  startStack:      100,
  ante:            0,
  openRaise:       2.5,
  difficulty:      "medium",
  payoutStructure: "winner-take-all",
};

const PAYOUT_STRUCTURE_OPTIONS = [
  { value: "winner-take-all", label: "위너 테이크 올", desc: "1위 100%" },
  { value: "sng-6",           label: "SNG",           desc: "50% / 30% / 20%" },
] as const;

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

const AI_DIFFICULTY_OPTIONS: { value: AiDifficulty; label: string; desc: string }[] = [
  { value: "easy",   label: "쉬움",   desc: "실수 많음 · 블러프 없음" },
  { value: "medium", label: "보통",   desc: "GTO 기반 · 가끔 블러프" },
  { value: "hard",   label: "어려움", desc: "공격적 블러프 포함" },
];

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

function getPostflopHintInfo(heroCards: [Card, Card], community: Card[], activeOpponentsCount: number) {
  const currentHand = evaluateBestHand(heroCards, community);
  const equity = calculateEquity(heroCards, community, activeOpponentsCount, 300);

  // Outs 및 드로우 판별
  const allCards = [...heroCards, ...community];
  
  // 1. 플러시 드로우 판별 (동일 문양 4장)
  const suitsCount: Record<string, number> = {};
  for (const c of allCards) {
    suitsCount[c.suit] = (suitsCount[c.suit] || 0) + 1;
  }
  let hasFlushDraw = false;
  for (const [, count] of Object.entries(suitsCount)) {
    if (count === 4) {
      hasFlushDraw = true;
    }
  }

  // 2. 스트레이트 드로우 판별 (OESD / Gutshot)
  const uniqueVals = Array.from(new Set(allCards.map(c => rankValue(c.rank)))).sort((a, b) => a - b);
  if (uniqueVals.includes(14)) {
    uniqueVals.unshift(1);
  }

  let hasOesd = false;
  let hasGutshot = false;

  const outsForStraight = new Set<number>();
  for (let r = 2; r <= 14; r++) {
    const testVals = Array.from(new Set([...uniqueVals, r === 14 ? 1 : r, r])).sort((a, b) => a - b);
    let isStraight = false;
    for (let i = 0; i <= testVals.length - 5; i++) {
      if (testVals[i + 4] - testVals[i] === 4) {
        isStraight = true;
        break;
      }
    }
    if (isStraight && !uniqueVals.includes(r)) {
      outsForStraight.add(r);
    }
  }

  const straightOutsCount = outsForStraight.size;
  if (straightOutsCount >= 8) {
    hasOesd = true;
  } else if (straightOutsCount >= 4) {
    hasGutshot = true;
  }

  const hints: string[] = [];
  if (currentHand.rank >= 2) {
    hints.push("✨ 매우 강한 핸드(투페어 이상)입니다! 큰 베팅이나 레이즈로 밸류를 획득하기 적합한 시점입니다.");
  } else if (currentHand.rank === 1) {
    const commVals = community.map(c => rankValue(c.rank));
    const maxCommVal = commVals.length > 0 ? Math.max(...commVals) : 0;
    const heroVals = heroCards.map(c => rankValue(c.rank));
    const isPocketPair = heroCards[0].rank === heroCards[1].rank;
    
    if (isPocketPair && heroVals[0] > maxCommVal) {
      hints.push("💪 오버페어(Overpair): 보드의 모든 커뮤니티 카드보다 높은 포켓페어로, 상대의 원페어 라인을 이길 가능성이 매우 높습니다.");
    } else if (!isPocketPair && heroVals.includes(maxCommVal)) {
      hints.push("👍 탑페어(Top Pair): 보드의 가장 높은 카드와 매칭된 페어로, 여전히 상당한 밸류 및 쇼다운 가치를 지니고 있습니다.");
    } else {
      hints.push("👌 미들/언더페어(Middle/Under Pair): 세컨드 페어 이하입니다. 상대의 탑페어 이상에 조심하며 저렴하게 쇼다운을 보거나 폴드를 고민해야 할 수 있습니다.");
    }
  } else {
    hints.push("⚠️ 현재 하이카드(노페어) 상태입니다. 블러프로 상대를 폴드시킬 계획이 없거나 강한 드로우 아웃츠가 없다면 체크/폴드를 권장합니다.");
  }

  const drawOuts: { name: string; count: number; desc: string }[] = [];
  if (hasFlushDraw) {
    drawOuts.push({ name: "플러시 드로우", count: 9, desc: "같은 문양 1장만 더 뜨면 강력한 플러시 완성! (턴 기준 리버 확률 약 20%)" });
  }
  if (hasOesd) {
    drawOuts.push({ name: "양방 스트레이트 드로우 (OESD)", count: 8, desc: "양방향으로 열린 연속 4장입니다. (턴 기준 리버 확률 약 17%)" });
  } else if (hasGutshot) {
    drawOuts.push({ name: "빵꾸 스트레이트 드로우 (Gutshot)", count: 4, desc: "내부의 카드 1장이 빠진 형태입니다. 확률이 낮으니 팟 오즈를 잘 보세요." });
  }

  return {
    currentHandName: currentHand.name,
    equity: equity * 100,
    hints,
    drawOuts,
    totalOuts: (hasFlushDraw ? 9 : 0) + straightOutsCount
  };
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
  _pot: number,
  difficulty: AiDifficulty,
  icmPressureVal = 0,
): { action: "fold" | "call" | "raise"; amount: number } {
  if (!player.holeCards) return { action: "fold", amount: 0 };
  const hand = cardsToHandString(player.holeCards[0], player.holeCards[1]);
  const facingRaise = currentBet > bigBlindBet + 0.01;
  const rh = (x: number) => Math.round(x * 2) / 2;

  // ICM pressure tightens opening range: at full bubble pressure, 30% tighter
  const icmTightness = 1 - icmPressureVal * 0.30;
  const diffFactor = (difficulty === "easy" ? 0.85 : 1.0) * icmTightness;

  // Push-fold: at ≤15bb stack in tournament, shove-or-fold regardless of normal raise logic
  const isPushFold = isPushFoldSituation(player.chips + player.bet, bigBlindBet);

  if (!facingRaise) {
    if (player.position === "BB" && Math.abs(currentBet - bigBlindBet) < 0.01) {
      const openFreq = rfiLookup("BB", hand) * diffFactor;
      if (openFreq > 0.6 && Math.random() < 0.25) {
        const raiseAmt = isPushFold ? player.chips + player.bet : openRaise;
        return { action: "raise", amount: raiseAmt };
      }
      return { action: "call", amount: 0 };
    }
    const openFreq = rfiLookup(player.position, hand) * diffFactor;
    if (Math.random() < openFreq) {
      // Push-fold: shove when ≤15bb (e.g. deep tournament, short stack)
      const raiseAmt = isPushFold ? player.chips + player.bet : openRaise;
      return { action: "raise", amount: raiseAmt };
    }
    return { action: "fold", amount: 0 };
  } else {
    const openFreq = rfiLookup(player.position, hand) * diffFactor;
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
      // Facing open → value 3-bet with top ~5% of position range
      if (openFreq >= 0.95) return makeRaise();
      // Medium/Hard: 3-bet bluff with suited aces and connectors
      if (difficulty !== "easy") {
        const bluffFreq = difficulty === "hard" ? 0.35 : 0.20;
        const bluffHands = new Set(["A2s","A3s","A4s","A5s","76s","65s"]);
        if (bluffHands.has(hand) && Math.random() < bluffFreq) return makeRaise();
      }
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
  difficulty: AiDifficulty,
  icmPressureVal = 0,
): { action: "fold" | "check" | "call" | "raise"; amount: number } {
  if (!player.holeCards) return { action: "fold", amount: 0 };
  const result = evaluateBestHand(player.holeCards, community);
  const strength = handStrengthNorm(result);
  const maxStack = player.chips + player.bet;
  const rh = (x: number) => Math.min(maxStack, Math.max(bigBlind, Math.round(x * 2) / 2));

  // ICM tightening: raise thresholds near bubble to prevent spewing chips
  const icmAdj = icmPressureVal * 0.15;

  const isTurnOrLater = street === "turn" || street === "river";
  const betThreshold  = (isTurnOrLater ? 0.25 : 0.125) + icmAdj;
  const callThreshold = (isTurnOrLater ? 0.25 : 0.125) + icmAdj;

  if (currentBet === 0) {
    if (strength >= 0.625) return { action: "raise", amount: rh(pot) };            // flush+: pot
    if (strength >= 0.375) return { action: "raise", amount: rh(pot * 2 / 3) };   // trips/straight: 2/3 pot
    if (strength >= 0.25)  return { action: "raise", amount: rh(pot / 2) };       // two pair: 1/2 pot
    if (strength >= betThreshold) return { action: "raise", amount: rh(pot / 3) }; // pair+: 1/3 pot
    // Medium/Hard: semi-bluff / air bluff on the flop
    if (difficulty !== "easy" && street === "flop") {
      const bluffFreq = difficulty === "hard" ? 0.30 : 0.18;
      if (Math.random() < bluffFreq) return { action: "raise", amount: rh(pot * 0.5) };
    }
    return { action: "check", amount: 0 };
  } else {
    // Check-raise: medium/hard AI with strong hand occasionally check-raises
    // (currentBet > 0 here means a prior player has bet — not AI check-then-facing-bet)
    if (difficulty !== "easy" && strength >= 0.50) {
      const xrFreq = difficulty === "hard" ? 0.35 : 0.20;
      if (Math.random() < xrFreq) {
        return { action: "raise", amount: rh(pot + currentBet * 2) };
      }
    }
    if (strength >= 0.25) return { action: "call", amount: 0 };                   // two pair+: always call
    if (strength >= callThreshold && Math.random() > 0.4) return { action: "call", amount: 0 }; // pair: 60%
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

// ─── Confetti (fireworks around modal) ───────────────────────────────────────

const FW_COLORS = [
  "#fbbf24","#f59e0b","#a78bfa","#7c3aed","#34d399","#10b981",
  "#f87171","#fb7185","#38bdf8","#0ea5e9","#f472b6","#facc15","#fff",
];

interface FWParticle {
  x: number; y: number; vx: number; vy: number;
  color: string; w: number; h: number;
  life: number; decay: number;
  rotation: number; rotSpeed: number;
}

function Confetti({ active }: { active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!active) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width  = window.innerWidth;
    canvas.height = window.innerHeight;
    const ctx = canvas.getContext("2d")!;

    const cx = window.innerWidth  / 2;
    const cy = window.innerHeight / 2;
    const particles: FWParticle[] = [];

    const burst = (bx: number, by: number, count: number, speed: number) => {
      for (let i = 0; i < count; i++) {
        const angle  = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.6;
        const spd    = speed * (0.5 + Math.random() * 0.9);
        particles.push({
          x: bx, y: by,
          vx: Math.cos(angle) * spd,
          vy: Math.sin(angle) * spd,
          color: FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)],
          w: 5 + Math.random() * 6,
          h: 3 + Math.random() * 3,
          life: 1,
          decay: 0.012 + Math.random() * 0.01,
          rotation: Math.random() * Math.PI * 2,
          rotSpeed: (Math.random() - 0.5) * 0.25,
        });
      }
    };

    // modal approximate bounds (modal ≈ 320×400, centered)
    const mw = 170; const mh = 200;
    // burst positions cycled repeatedly
    const burstSites: [number, number, number, number][] = [
      [cx,           cy - mh - 30, 24, 10],
      [cx - mw - 20, cy - 60,      18,  8],
      [cx + mw + 20, cy - 60,      18,  8],
      [cx - mw,      cy - mh,      20,  9],
      [cx + mw,      cy - mh,      20,  9],
      [cx,           cy - mh - 10, 26, 11],
      [cx - mw + 30, cy + mh - 20, 16,  8],
      [cx + mw - 30, cy + mh - 20, 16,  8],
    ];

    const running = { current: true };
    const timers: ReturnType<typeof setTimeout>[] = [];

    const scheduleCycle = (baseDelay: number) => {
      burstSites.forEach(([bx, by, count, speed], i) => {
        const t = setTimeout(() => {
          if (!running.current) return;
          burst(bx, by, count, speed);
        }, baseDelay + i * 180);
        timers.push(t);
      });
      // schedule next cycle 1.8 s after this one starts
      const next = setTimeout(() => {
        if (running.current) scheduleCycle(0);
      }, baseDelay + 1800);
      timers.push(next);
    };

    scheduleCycle(0);

    let animId: number;
    const animate = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        if (p.life <= 0) continue;
        p.x  += p.vx;
        p.y  += p.vy;
        p.vy += 0.18;
        p.vx *= 0.985;
        p.rotation += p.rotSpeed;
        p.life -= p.decay;

        ctx.save();
        ctx.globalAlpha = Math.max(0, Math.min(1, p.life * 2));
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        ctx.restore();
      }
      if (running.current) animId = requestAnimationFrame(animate);
    };
    animId = requestAnimationFrame(animate);

    return () => {
      running.current = false;
      cancelAnimationFrame(animId);
      timers.forEach(clearTimeout);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    };
  }, [active]);

  if (!active) return null;
  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none"
      style={{ zIndex: 60 }}
    />
  );
}

// ─── Card display ─────────────────────────────────────────────────────────────

/** Wrapper style that lifts a card up with a gold glow — applied to a parent div, not CardFace itself */
function cardLiftStyle(active: boolean): React.CSSProperties {
  return {
    transition: "transform 0.42s cubic-bezier(0.22,1,0.36,1), filter 0.42s ease-out",
    ...(active ? {
      transform: "translateY(-10px) scale(1.06)",
      filter: "drop-shadow(0 0 7px rgba(251,191,36,0.85)) drop-shadow(0 5px 14px rgba(251,191,36,0.45))",
      position: "relative" as const,
      zIndex: 10,
    } : {}),
  };
}

function CardFace({ card, small, highlight, revealAnim, revealDelay = 0 }: {
  card: Card; small?: boolean; highlight?: boolean; revealAnim?: boolean; revealDelay?: number;
}) {
  const sym = SUIT_SYMBOLS[card.suit];
  const col = SUIT_COLORS[card.suit];
  const sz = small ? "w-10 h-16 text-xs" : "w-14 h-20 text-base";

  const style: React.CSSProperties = revealAnim
    ? { animation: `cardReveal 0.55s cubic-bezier(0.22,1,0.36,1) ${revealDelay}ms both` }
    : {};

  return (
    <div
      className={`${sz} rounded-lg bg-white shadow flex flex-col p-1 select-none overflow-hidden ${
        highlight ? "border-2 border-amber-400" : "border border-slate-300"
      }`}
      style={style}
    >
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

function getPositionColorClass(pos: string): string {
  const cleanPos = pos.toUpperCase().trim();
  if (cleanPos.startsWith("UTG") || cleanPos === "LJ") {
    return "text-orange-400 drop-shadow-[0_1px_2px_rgba(251,146,60,0.3)]"; // Early Position
  }
  if (cleanPos === "HJ" || cleanPos.startsWith("MP")) {
    return "text-amber-300 drop-shadow-[0_1px_2px_rgba(252,211,77,0.3)]"; // Middle Position
  }
  if (cleanPos === "CO" || cleanPos === "BTN") {
    return "text-emerald-400 drop-shadow-[0_1px_2px_rgba(52,211,153,0.3)]"; // Late Position
  }
  if (cleanPos === "SB" || cleanPos === "BB") {
    return "text-sky-400 drop-shadow-[0_1px_2px_rgba(56,189,248,0.3)]"; // Blinds
  }
  return "text-slate-200";
}

// ─── Seat display ─────────────────────────────────────────────────────────────

function SeatBadge({ player, isActive, showCards, isWinner, street, isPeeking, bestHandKeys, winHighlight }: {
  player: Player; isActive: boolean; pot?: number; showCards?: boolean; isWinner?: boolean;
  street?: Street; isPeeking?: boolean; bestHandKeys?: Set<string>; winHighlight?: boolean;
}) {
  const actionColor =
    player.lastAction === "raise" || player.lastAction === "3bet" ? "text-emerald-400"
    : player.lastAction === "fold" ? "text-red-400"
    : player.lastAction === "call" || player.lastAction === "check" ? "text-blue-400"
    : "text-slate-400";

  // Hero cards visible: preflop always, postflop only when peeking, showdown always
  const heroCanSee = player.isHero && (street === "preflop" || isPeeking);

  return (
    <div className={`flex flex-col items-center gap-1 transition-all ${player.folded ? "opacity-40" : ""}`}>
      {/* Cards */}
      <div className="flex gap-0.5">
        {player.holeCards ? (
          heroCanSee || showCards || (player.folded === false && player.lastAction === "showdown") ? (
            <>
              {[player.holeCards[0], player.holeCards[1]].map((hc, ci) => {
                const hl = !!(winHighlight && bestHandKeys?.has(`${hc.rank}${hc.suit}`));
                return (
                  <div key={ci} style={cardLiftStyle(hl)}>
                    <CardFace card={hc} small highlight={hl} />
                  </div>
                );
              })}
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
        <span className={`text-xs font-black tracking-widest ${getPositionColorClass(player.position)}`}>{player.position}</span>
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
  const router = useRouter();
  const [config, setConfig] = useState<SetupConfig>(DEFAULT_CONFIG);
  const [showExitConfirm, setShowExitConfirm] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [rebuyUsed, setRebuyUsed] = useState(false);
  const [heroRevealActive, setHeroRevealActive]   = useState(false);
  const [winHighlightActive, setWinHighlightActive] = useState(false);
  const [bestHandCardKeys, setBestHandCardKeys]   = useState<Set<string>>(new Set());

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
  const [heroFinish, setHeroFinish] = useState<number | null>(null); // 1 = 1st, 2 = 2nd, …
  const [showRangeModal, setShowRangeModal] = useState(false);
  const [showPostflopModal, setShowPostflopModal] = useState(false);
  const [showPeekCards, setShowPeekCards] = useState(false);
  const [showIcmModal, setShowIcmModal] = useState(false);

  // ── Replay capture ────────────────────────────────────────────────────────
  const handReplayStepsRef = useRef<ReplayStep[]>([]);
  const lastSavedLogIdxRef = useRef(0);
  const handSavedRef       = useRef(false);
  const lastHandNumRef     = useRef(-1);

  useEffect(() => {
    if (state.phase === "setup") {
      handReplayStepsRef.current = [];
      lastSavedLogIdxRef.current = 0;
      handSavedRef.current = false;
      lastHandNumRef.current = -1;
      return;
    }

    // New hand — reset tracking
    if (state.handNum !== lastHandNumRef.current) {
      lastHandNumRef.current = state.handNum;
      handReplayStepsRef.current = [];
      lastSavedLogIdxRef.current = 0;
      handSavedRef.current = false;
    }

    if (state.phase !== "playing" && state.phase !== "hand_result") return;

    // Append snapshot for every new log entry batch
    if (state.log.length > lastSavedLogIdxRef.current) {
      const newLogLines = state.log.slice(lastSavedLogIdxRef.current);
      lastSavedLogIdxRef.current = state.log.length;
      const step: ReplayStep = {
        street: state.street,
        community: state.community.map(c => ({ rank: c.rank, suit: c.suit })),
        pot: state.pot,
        currentBet: state.currentBet,
        players: state.players.map(p => ({
          id: p.id,
          isHero: p.isHero,
          position: p.position,
          chips: p.chips,
          bet: p.bet,
          folded: p.folded,
          isAllIn: p.isAllIn,
          lastAction: p.lastAction,
          holeCards: p.holeCards
            ? (p.holeCards.map(c => ({ rank: c.rank, suit: c.suit })) as [{ rank: string; suit: string }, { rank: string; suit: string }])
            : null,
        })),
        newLogLines,
      };
      handReplayStepsRef.current = [...handReplayStepsRef.current, step];
    }

    // Save completed hand to localStorage
    if (state.phase === "hand_result" && state.handResult && !handSavedRef.current) {
      handSavedRef.current = true;
      if (handReplayStepsRef.current.length >= 2) {
        const record: SavedHandRecord = {
          id: `hand_${Date.now()}_${state.handNum}`,
          handNum: state.handNum,
          timestamp: new Date().toISOString(),
          gameType: state.config.gameType,
          bigBlind: state.bigBlind,
          numPlayers: state.players.length,
          steps: handReplayStepsRef.current,
          result: state.handResult,
        };
        try {
          const prev: SavedHandRecord[] = JSON.parse(
            localStorage.getItem(HAND_HISTORY_KEY) ?? "[]"
          );
          localStorage.setItem(
            HAND_HISTORY_KEY,
            JSON.stringify([record, ...prev].slice(0, MAX_SAVED_HANDS))
          );
        } catch { /* localStorage unavailable */ }
      }
    }
  }, [state.log, state.phase, state.handNum, state.handResult]);

  // ── Game initialization ───────────────────────────────────────────────────

  const startHand = useCallback((
    cfg: SetupConfig,
    players: Player[],
    dealerIdx: number,
    handNum: number,
  ) => {
    const n = cfg.numPlayers;
    const deck = createShuffledDeck();
    const { bb: bigBlind, sb: smallBlind, level: blindLevel } = getBlindLevel(handNum, cfg.gameType);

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
    const heroPlayer = newPlayers.find(p => p.isHero);
    const heroPos = heroPlayer?.position ?? "";
    const isHeroIP = heroPos !== "SB" && heroPos !== "BB";
    const ipLabel = isHeroIP ? "IP" : "OOP";
    const initLog = [`핸드 #${handNum} 시작 — 포지션: ${heroPos} (${ipLabel})`];

    // Blind up notification
    const isBlindUp = cfg.gameType === "tournament" && handNum > 1 && (handNum - 1) % HANDS_PER_LEVEL === 0;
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

    // Compute ICM pressure once per AI decision (tournament mode only)
    const isTournament = state.config.gameType === "tournament";
    const icmPressureVal = isTournament
      ? calcICMPressure({
          stacks: state.players.map(p => Math.max(0, p.chips)),
          payouts: PAYOUT_STRUCTURES[state.config.payoutStructure] ?? PAYOUT_STRUCTURES["sng-6"],
        })
      : 0;

    const timer = setTimeout(() => {
      const s = stateRef.current;

      let decision: { action: "fold" | "check" | "call" | "raise"; amount: number };
      if (s.street === "preflop") {
        const pd = aiPreflopDecide(
          actor, s.currentBet, s.bigBlind, s.config.openRaise * s.bigBlind,
          s.pot, s.config.difficulty, icmPressureVal,
        );
        decision = { action: pd.action === "raise" ? "raise" : pd.action, amount: pd.amount };
      } else {
        decision = aiPostflopDecide(
          actor, s.community, s.currentBet, s.pot,
          s.street, s.bigBlind, s.config.difficulty, icmPressureVal,
        );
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

  // ── Showdown animations ───────────────────────────────────────────────────
  useEffect(() => {
    if (state.phase !== "hand_result") {
      setHeroRevealActive(false);
      setWinHighlightActive(false);
      setBestHandCardKeys(new Set());
      return;
    }
    setHeroRevealActive(true);
    const results = state.handResult ?? [];
    if (results.length > 0 && state.community.length >= 3) {
      const winnerPlayer = state.players.find(p => p.id === results[0].winnerId);
      if (winnerPlayer?.holeCards) {
        const bestCards = getBestHandCards(winnerPlayer.holeCards, state.community);
        setBestHandCardKeys(new Set(bestCards.map(c => `${c.rank}${c.suit}`)));
      }
    }
    const t = setTimeout(() => setWinHighlightActive(true), 650);
    return () => clearTimeout(t);
  }, [state.phase, state.handNum]); // eslint-disable-line react-hooks/exhaustive-deps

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
    const totalPlayers = cfg.numPlayers;

    if (!heroAlive) {
      // finish position = alive.length + 1 (e.g. last bust out of 6 = 2nd)
      const finish = alive.length + 1;
      setHeroFinish(finish);
      setGameOver("loss");
      return;
    }
    if (alive.length === 1) {
      setHeroFinish(1);
      setGameOver("win");
      return;
    }
    if (alive.length < 2) {
      setState(prev => ({ ...prev, phase: "setup" }));
      return;
    }
    const newDealer = (dealerIdx + 1) % alive.length;
    const refreshed = alive.map((p, i) => ({ ...p, id: i, numPlayers: alive.length }));
    startHand({ ...cfg, numPlayers: refreshed.length }, refreshed, newDealer, handNum + 1);
    void totalPlayers; // suppress unused warning
  }, [startHand]);

  const handleRebuy = useCallback(() => {
    setRebuyUsed(true);
    setGameOver(null);
    handAnalysisAbortRef.current?.abort();
    setHandAnalysis({ status: "idle", text: "" });
    const { config: cfg, players, dealerIdx, handNum } = stateRef.current;
    const rebought  = players.map(p => p.isHero ? { ...p, chips: cfg.startStack } : p);
    const alive     = rebought.filter(p => p.chips > 0.05);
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

              {/* 게임 유형 */}
              <div className="flex flex-col gap-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">게임 모드</span>
                  <span className="text-emerald-400 text-xs font-bold">
                    {cfg.gameType === "cash" ? "캐쉬게임 (블라인드 고정)" : "토너먼트 (자동 블라인드 업)"}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button onClick={() => setConfig(c => ({ ...c, gameType: "cash" }))} className={optBtn(cfg.gameType === "cash")}>
                    💵 캐쉬게임
                  </button>
                  <button onClick={() => setConfig(c => ({ ...c, gameType: "tournament" }))} className={optBtn(cfg.gameType === "tournament")}>
                    🏆 토너먼트
                  </button>
                </div>
              </div>

              <div className="border-t border-slate-800" />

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

              <div className="border-t border-slate-800" />

              {/* AI 난이도 */}
              <div className="flex flex-col gap-2">
                <div className="flex justify-between items-center">
                  <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">AI 난이도</span>
                  <span className="text-rose-400 text-xs font-bold">
                    {AI_DIFFICULTY_OPTIONS.find(o => o.value === cfg.difficulty)?.label}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {AI_DIFFICULTY_OPTIONS.map(opt => (
                    <button key={opt.value} onClick={() => setConfig(c => ({ ...c, difficulty: opt.value }))} className={optBtn(cfg.difficulty === opt.value)}>
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-slate-500 text-center">
                  {AI_DIFFICULTY_OPTIONS.find(o => o.value === cfg.difficulty)?.desc}
                </p>
              </div>

              {/* 상금 구조 (토너먼트 전용) */}
              {cfg.gameType === "tournament" && (
                <>
                  <div className="border-t border-slate-800" />
                  <div className="flex flex-col gap-2">
                    <div className="flex justify-between items-center">
                      <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">상금 구조</span>
                      <span className="text-purple-400 text-xs font-bold">
                        {PAYOUT_STRUCTURE_OPTIONS.find(o => o.value === cfg.payoutStructure)?.desc ?? ""}
                      </span>
                    </div>
                    <div className="flex flex-col gap-1.5">
                      {PAYOUT_STRUCTURE_OPTIONS.map(opt => (
                        <button
                          key={opt.value}
                          onClick={() => setConfig(c => ({ ...c, payoutStructure: opt.value }))}
                          className={`text-left px-3 py-2 rounded-lg border text-xs font-semibold transition-colors ${
                            cfg.payoutStructure === opt.value
                              ? "bg-purple-900/50 border-purple-500 text-purple-200"
                              : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                          }`}
                        >
                          <span className="font-bold">{opt.label}</span>
                          <span className="ml-2 text-slate-400">{opt.desc}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {/* Summary */}
              <div className="rounded-xl bg-slate-800/60 border border-slate-700/50 px-4 py-3 flex flex-wrap gap-x-4 gap-y-1">
                {[
                  { label: "모드",     val: cfg.gameType === "cash" ? "캐쉬게임" : "토너먼트" },
                  { label: "플레이어", val: `${cfg.numPlayers}인` },
                  { label: "스택",     val: `${cfg.startStack}bb` },
                  { label: "블라인드", val: cfg.gameType === "cash" ? "0.5bb / 1bb (고정)" : "0.5bb / 1bb (Lv.1)" },
                  { label: "앤티",     val: cfg.ante === 0 ? "없음" : `${cfg.ante}bb (BB)` },
                  { label: "오픈",     val: `${cfg.openRaise}bb` },
                  { label: "AI",       val: AI_DIFFICULTY_OPTIONS.find(o => o.value === cfg.difficulty)?.label ?? "" },
                  ...(cfg.gameType === "tournament"
                    ? [{ label: "상금", val: PAYOUT_STRUCTURE_OPTIONS.find(o => o.value === cfg.payoutStructure)?.label ?? "" }]
                    : []),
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
    setHeroFinish(null);
    setRebuyUsed(false);
    handAnalysisAbortRef.current?.abort();
    setHandAnalysis({ status: "idle", text: "" });
    setState(prev => ({ ...prev, phase: "setup" }));
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col overflow-x-hidden">

      {/* ── Confetti ──────────────────────────────────────────────────────── */}
      <Confetti active={gameOver === "win"} />

      {/* ── Game Over Overlay ──────────────────────────────────────────────── */}
      {gameOver && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm">
          <div className="flex flex-col items-center gap-6 bg-slate-900 border border-slate-700 rounded-2xl px-8 py-8 max-w-xs w-full mx-4 shadow-2xl text-center">
            {gameOver === "win" ? (
              <>
                <span className="text-6xl">🏆</span>
                <div className="flex flex-col gap-2">
                  <p className="text-2xl font-black text-amber-300">우승!</p>
                  <p className="text-sm font-bold text-amber-400">🥇 1위</p>
                  <p className="text-sm text-slate-300">토너먼트에서 우승하였습니다!</p>
                  <p className="text-sm text-slate-400 mt-1">다시하시겠습니까?</p>
                </div>
              </>
            ) : heroFinish === 2 ? (
              <>
                <span className="text-6xl">🥈</span>
                <div className="flex flex-col gap-2">
                  <p className="text-2xl font-black text-slate-300">준우승</p>
                  <p className="text-sm font-bold text-slate-400">2위 입상</p>
                  <p className="text-sm text-slate-300">아쉽지만 훌륭한 성적입니다.</p>
                  <p className="text-sm text-slate-400 mt-1">다시하시겠습니까?</p>
                </div>
              </>
            ) : heroFinish === 3 ? (
              <>
                <span className="text-6xl">🥉</span>
                <div className="flex flex-col gap-2">
                  <p className="text-2xl font-black text-amber-600">3위 입상</p>
                  <p className="text-sm font-bold text-amber-700/80">3위</p>
                  <p className="text-sm text-slate-300">상금권 내에 입상하였습니다.</p>
                  <p className="text-sm text-slate-400 mt-1">다시하시겠습니까?</p>
                </div>
              </>
            ) : (
              <>
                <span className="text-6xl">💸</span>
                <div className="flex flex-col gap-2">
                  <p className="text-2xl font-black text-red-400">탈락</p>
                  {heroFinish && <p className="text-sm font-bold text-red-400/80">{heroFinish}위 탈락</p>}
                  <p className="text-sm text-slate-300">스택을 모두 잃었습니다.</p>
                  <p className="text-sm text-slate-400 mt-1">다시하시겠습니까?</p>
                </div>
              </>
            )}
            <div className="flex flex-col gap-2 w-full">
              {/* 리바인 버튼 — loss 상태, 미사용, 첫 블라인드 레벨(핸드 10 이하) 조건 */}
              {gameOver === "loss" && !rebuyUsed && state.blindLevel === 1 && (
                <button
                  onClick={handleRebuy}
                  className="w-full py-3 bg-amber-600 hover:bg-amber-500 text-white font-black rounded-xl text-sm transition-all active:scale-95 flex items-center justify-center gap-2"
                >
                  <span>♻</span>
                  <span>리바인 (1회)</span>
                  <span className="text-xs font-bold opacity-70">→ {state.config.startStack}bb 복구</span>
                </button>
              )}
              {gameOver === "loss" && rebuyUsed && (
                <div className="w-full py-2 text-center text-xs text-slate-500 border border-slate-800 rounded-xl">
                  리바인 기회를 모두 사용했습니다.
                </div>
              )}
              {gameOver === "loss" && !rebuyUsed && state.blindLevel > 1 && (
                <div className="w-full py-2 text-center text-xs text-slate-500 border border-slate-800 rounded-xl">
                  블라인드 업 이후 리바인 불가
                </div>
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
        </div>
      )}

      {/* BLIND UP toast */}
      {blindUpNotif && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-40 px-5 py-2.5 bg-amber-500 text-slate-950 font-black text-sm rounded-full shadow-xl shadow-amber-900/50 whitespace-nowrap"
          style={{ animation: "chipIn 0.3s cubic-bezier(0.34,1.56,0.64,1) both" }}>
          {blindUpNotif}
        </div>
      )}

      {/* Exit confirmation modal */}
      {showExitConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-7 flex flex-col gap-5 shadow-2xl w-72">
            <div className="flex flex-col gap-1.5 text-center">
              <span className="text-2xl">🃏</span>
              <h2 className="text-base font-black text-white">게임을 종료하시겠습니까?</h2>
              <p className="text-xs text-slate-400">현재 핸드 진행 상황이 저장되지 않을 수 있습니다.</p>
            </div>
            <div className="flex flex-col gap-2">
              <button
                onClick={() => setShowExitConfirm(false)}
                className="w-full py-2.5 rounded-xl font-black text-sm bg-emerald-700 hover:bg-emerald-600 text-white transition-all active:scale-95"
              >
                계속하기
              </button>
              <button
                onClick={() => router.push("/level")}
                className="w-full py-2.5 rounded-xl font-black text-sm bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 transition-all active:scale-95"
              >
                나가기
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Settings modal */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
          <div className="bg-slate-900 border border-slate-700 rounded-2xl p-6 flex flex-col gap-5 shadow-2xl w-80 max-h-[92vh] overflow-y-auto">
            {/* Title */}
            <div className="flex items-center justify-between">
              <h2 className="text-base font-black text-white">게임 설정</h2>
              <button onClick={() => setShowSettings(false)} className="text-slate-500 hover:text-white text-lg leading-none transition-colors">✕</button>
            </div>

            {/* Current game status */}
            <div className="grid grid-cols-2 gap-1.5 bg-slate-800/50 border border-slate-700/60 rounded-xl px-4 py-3">
              {[
                { label: "게임 타입",  value: state.config.gameType === "cash" ? "캐쉬 게임" : "토너먼트" },
                { label: "플레이어",   value: `${state.players.length}인` },
                { label: "현재 핸드",  value: `#${state.handNum}` },
                { label: "블라인드 Lv", value: `Lv.${state.blindLevel}` },
                { label: "블라인드",   value: `${state.smallBlind}/${state.bigBlind}bb` },
                { label: "내 스택",    value: hero ? `${hero.chips.toFixed(1)}bb` : "-" },
              ].map(({ label, value }) => (
                <div key={label} className="flex flex-col gap-0.5">
                  <span className="text-[9px] font-bold text-slate-500 uppercase tracking-wider">{label}</span>
                  <span className="text-xs font-bold text-slate-200">{value}</span>
                </div>
              ))}
            </div>

            {/* AI 난이도 */}
            <div className="flex flex-col gap-2">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">AI 난이도</p>
              <div className="grid grid-cols-3 gap-1.5">
                {(["easy", "medium", "hard"] as const).map(d => (
                  <button
                    key={d}
                    onClick={() => setState(s => ({ ...s, config: { ...s.config, difficulty: d } }))}
                    className={`py-2 rounded-xl text-xs font-black border transition-all ${
                      state.config.difficulty === d
                        ? d === "easy" ? "bg-emerald-700 border-emerald-500 text-white"
                          : d === "medium" ? "bg-amber-700 border-amber-500 text-white"
                          : "bg-rose-700 border-rose-500 text-white"
                        : "bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700"
                    }`}
                  >
                    {d === "easy" ? "쉬움" : d === "medium" ? "보통" : "어려움"}
                  </button>
                ))}
              </div>
            </div>

            {/* 오픈 레이즈 */}
            <div className="flex flex-col gap-2">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">오픈 레이즈 크기</p>
              <div className="grid grid-cols-3 gap-1.5">
                {([2, 2.5, 3] as const).map(r => (
                  <button
                    key={r}
                    onClick={() => setState(s => ({ ...s, config: { ...s.config, openRaise: r } }))}
                    className={`py-2 rounded-xl text-xs font-black border transition-all ${
                      state.config.openRaise === r
                        ? "bg-blue-700 border-blue-500 text-white"
                        : "bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700"
                    }`}
                  >
                    {r}bb
                  </button>
                ))}
              </div>
            </div>

            {/* 앤티 */}
            <div className="flex flex-col gap-2">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">앤티</p>
              <div className="grid grid-cols-3 gap-1.5">
                {([0, 0.5, 1] as const).map(a => (
                  <button
                    key={a}
                    onClick={() => setState(s => ({ ...s, config: { ...s.config, ante: a } }))}
                    className={`py-2 rounded-xl text-xs font-black border transition-all ${
                      state.config.ante === a
                        ? "bg-violet-700 border-violet-500 text-white"
                        : "bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700"
                    }`}
                  >
                    {a === 0 ? "없음" : `${a}bb`}
                  </button>
                ))}
              </div>
            </div>

            {/* 게임 타입 */}
            <div className="flex flex-col gap-2">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">게임 타입</p>
              <div className="grid grid-cols-2 gap-1.5">
                {(["cash", "tournament"] as const).map(t => (
                  <button
                    key={t}
                    onClick={() => setState(s => ({ ...s, config: { ...s.config, gameType: t } }))}
                    className={`py-2 rounded-xl text-xs font-black border transition-all ${
                      state.config.gameType === t
                        ? "bg-cyan-700 border-cyan-500 text-white"
                        : "bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700"
                    }`}
                  >
                    {t === "cash" ? "캐쉬 게임" : "토너먼트"}
                  </button>
                ))}
              </div>
            </div>

            {/* 플레이어 수 */}
            <div className="flex flex-col gap-2">
              <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">플레이어 수</p>
              <div className="grid grid-cols-4 gap-1.5">
                {([2, 4, 6, 9] as const).map(n => (
                  <button
                    key={n}
                    onClick={() => setState(s => ({ ...s, config: { ...s.config, numPlayers: n } }))}
                    className={`py-2 rounded-xl text-xs font-black border transition-all ${
                      state.config.numPlayers === n
                        ? "bg-indigo-700 border-indigo-500 text-white"
                        : "bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700"
                    }`}
                  >
                    {n}인
                  </button>
                ))}
              </div>
            </div>

            <p className="text-[10px] text-slate-600 text-center">↑ 모든 항목은 다음 핸드부터 적용됩니다.</p>

            <button
              onClick={() => {
                setShowSettings(false);
                const s = stateRef.current;
                if (s.config.numPlayers !== s.players.length) {
                  const heroChips = s.players.find(p => p.isHero)?.chips ?? s.config.startStack;
                  const newPlayers = buildPlayers(s.config.numPlayers, 0, s.config.startStack)
                    .map(p => p.isHero ? { ...p, chips: heroChips } : p);
                  startHand(s.config, newPlayers, 0, s.handNum + 1);
                }
              }}
              className="w-full py-2.5 rounded-xl font-black text-sm bg-emerald-700 hover:bg-emerald-600 text-white transition-all active:scale-95"
            >
              적용하기
            </button>
          </div>
        </div>
      )}

      {/* Header */}
      <header className="border-b border-slate-800 px-4 py-3 bg-slate-900/60 sticky top-0 z-20">
        <div className="max-w-4xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button onClick={() => setShowExitConfirm(true)} className="text-slate-500 hover:text-white text-sm transition-colors">← 메뉴</button>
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
            {/* ICM 아이콘 버튼 — 토너먼트 모드 전용. 클릭 시 ICM 상세 모달 오픈 */}
            {state.config.gameType === "tournament" && (() => {
              const payouts  = PAYOUT_STRUCTURES[state.config.payoutStructure] ?? PAYOUT_STRUCTURES["sng-6"];
              const stacks   = state.players.map(p => Math.max(0, p.chips));
              const pressure = calcICMPressure({ stacks, payouts });
              return (
                <button
                  onClick={() => setShowIcmModal(true)}
                  title="ICM 상황 분석 보기"
                  className={`flex items-center gap-1 px-2 py-0.5 rounded-full border text-[11px] font-bold transition-colors ${
                    pressure >= 0.5
                      ? "bg-rose-900/40 border-rose-700 text-rose-300 hover:bg-rose-900/70"
                      : pressure >= 0.25
                      ? "bg-amber-900/40 border-amber-700 text-amber-300 hover:bg-amber-900/70"
                      : "bg-purple-900/30 border-purple-700/60 text-purple-400 hover:bg-purple-900/50"
                  }`}
                >
                  <span>Σ</span>
                  <span>ICM</span>
                  {pressure >= 0.25 && (
                    <span className="font-black">{pressure >= 0.5 ? "!" : "↑"}</span>
                  )}
                </button>
              );
            })()}
            {/* Settings gear button */}
            <button
              onClick={() => setShowSettings(true)}
              title="설정"
              className="ml-1 w-7 h-7 flex items-center justify-center rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 hover:border-slate-500 text-slate-400 hover:text-white transition-all"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 15.5A3.5 3.5 0 0 1 8.5 12 3.5 3.5 0 0 1 12 8.5a3.5 3.5 0 0 1 3.5 3.5 3.5 3.5 0 0 1-3.5 3.5m7.43-2.92c.04-.34.07-.68.07-1.08s-.03-.74-.07-1.08l2.32-1.84c.21-.16.27-.46.13-.7l-2.2-3.84c-.14-.23-.42-.32-.66-.23l-2.74 1.1c-.57-.44-1.19-.8-1.86-1.08L14.85 2.1c-.05-.26-.29-.46-.57-.46h-4.4c-.28 0-.52.2-.57.46l-.42 2.73c-.67.28-1.29.64-1.86 1.08L4.29 4.81c-.24-.09-.52 0-.66.23L1.43 8.88c-.14.24-.08.54.13.7l2.32 1.84c-.04.34-.07.69-.07 1.08s.03.74.07 1.08L1.56 15.42c-.21.16-.27.46-.13.7l2.2 3.84c.14.23.42.32.66.23l2.74-1.1c.57.44 1.19.8 1.86 1.08l.42 2.73c.05.26.29.46.57.46h4.4c.28 0 .52-.2.57-.46l.42-2.73c.67-.28 1.29-.64 1.86-1.08l2.74 1.1c.24.09.52 0 .66-.23l2.2-3.84c.14-.24.08-.54-.13-.7l-2.32-1.84z"/>
              </svg>
            </button>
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
              {/* Pot label — upper portion of felt */}
              <div className="absolute top-[16%] inset-x-0 flex flex-col items-center gap-0.5 pointer-events-none">
                <span className="text-amber-300 text-sm font-black tracking-widest drop-shadow-sm">
                  POT: {displayPot.toFixed(1)}bb
                </span>
                {state.config.ante > 0 && state.phase !== "hand_result" && (
                  <span className="flex items-center gap-1 text-[10px] font-bold text-slate-300/80">
                    <span className="inline-block w-2.5 h-2.5 rounded-full bg-violet-500 border border-violet-300/60 shadow shadow-violet-900" />
                    ANTE {(state.config.ante * state.bigBlind).toFixed(1)}bb
                  </span>
                )}
              </div>
              {/* Community cards — centered */}
              {state.community.length > 0 && (
                <div className="absolute inset-0 flex items-center justify-center">
                  <div className="flex gap-1 items-end">
                    {state.community.map((c, i) => {
                      const k = `${c.rank}${c.suit}`;
                      const hl = winHighlightActive && bestHandCardKeys.has(k);
                      return (
                        <div key={i} style={cardLiftStyle(hl)}>
                          <CardFace card={c} small highlight={hl} />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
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
                  <SeatBadge
                    player={player} isActive={isActive} pot={state.pot}
                    showCards={state.phase === "hand_result" && !player.folded}
                    isWinner={state.phase === "hand_result" && winnerIds.has(player.id)}
                    street={state.street} isPeeking={showPeekCards}
                    bestHandKeys={bestHandCardKeys} winHighlight={winHighlightActive}
                  />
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
              <span className="text-xs text-slate-400">
                나의 핸드 ({hero.position})
                {state.street !== "preflop" && state.street !== "showdown" && !showPeekCards && (
                  <span className="ml-1 text-slate-500">— 클릭하여 확인</span>
                )}
              </span>
              <div
                className="relative inline-flex gap-3 select-none"
                onMouseDown={() => {
                  if (state.street !== "preflop" && state.street !== "showdown") {
                    setShowPeekCards(true);
                    const close = () => { setShowPeekCards(false); window.removeEventListener("mouseup", close); };
                    window.addEventListener("mouseup", close);
                  }
                }}
                onTouchStart={() => {
                  if (state.street !== "preflop" && state.street !== "showdown") setShowPeekCards(true);
                }}
                onTouchEnd={() => setShowPeekCards(false)}
                onTouchCancel={() => setShowPeekCards(false)}
                style={state.street !== "preflop" && state.street !== "showdown" && !showPeekCards ? { cursor: "pointer" } : undefined}
              >
                {state.street === "preflop" || state.street === "showdown" || showPeekCards ? (
                  <>
                    {[hero.holeCards[0], hero.holeCards[1]].map((hc, ci) => {
                      const hl = winHighlightActive && bestHandCardKeys.has(`${hc.rank}${hc.suit}`);
                      return (
                        <div key={ci} style={cardLiftStyle(hl)}>
                          <CardFace
                            card={hc}
                            revealAnim={heroRevealActive && state.street === "showdown"}
                            revealDelay={ci * 90}
                            highlight={hl}
                          />
                        </div>
                      );
                    })}
                  </>
                ) : (
                  <>
                    <CardBack />
                    <CardBack />
                  </>
                )}
                {state.street === "preflop" && (
                  <button
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setShowRangeModal(true);
                      const close = () => { setShowRangeModal(false); window.removeEventListener("mouseup", close); };
                      window.addEventListener("mouseup", close);
                    }}
                    onTouchStart={(e) => { e.stopPropagation(); setShowRangeModal(true); }}
                    onTouchEnd={() => setShowRangeModal(false)}
                    onTouchCancel={() => setShowRangeModal(false)}
                    title="프리플랍 핸드 레인지 보기"
                    className="absolute -top-2 -right-10 w-5 h-5 rounded-full border border-slate-500 bg-slate-800/90 hover:bg-slate-700 hover:border-slate-400 text-slate-300 hover:text-white font-black text-[11px] flex items-center justify-center shadow select-none"
                  >?</button>
                )}
                {state.street !== "preflop" && state.street !== "showdown" && (
                  <button
                    onMouseDown={(e) => {
                      e.stopPropagation();
                      setShowPostflopModal(true);
                      const close = () => { setShowPostflopModal(false); window.removeEventListener("mouseup", close); };
                      window.addEventListener("mouseup", close);
                    }}
                    onTouchStart={(e) => { e.stopPropagation(); setShowPostflopModal(true); }}
                    onTouchEnd={() => setShowPostflopModal(false)}
                    onTouchCancel={() => setShowPostflopModal(false)}
                    title="포스트플랍 핸드 분석 보기"
                    className="absolute -top-2 -right-10 w-5 h-5 rounded-full border border-violet-500 bg-violet-950/90 hover:bg-violet-900 hover:border-violet-400 text-violet-300 hover:text-white font-black text-[11px] flex items-center justify-center shadow select-none animate-pulse"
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

          {/* Postflop GTO Analysis Modal */}
          {showPostflopModal && hero?.holeCards && (() => {
            const activeOpponents = state.players.filter(p => !p.folded && !p.isHero).length;
            const hintInfo = getPostflopHintInfo(hero.holeCards, state.community, activeOpponents);
            return (
              <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 pointer-events-none animate-fadeIn">
                <div className="bg-slate-900 border border-violet-850 rounded-2xl p-5 w-full max-w-sm shadow-2xl flex flex-col gap-4">
                  <div className="flex flex-col gap-0.5 border-b border-slate-800 pb-3">
                    <p className="text-sm font-black text-violet-300">💡 포스트플랍 GTO 분석 힌트</p>
                    <p className="text-xs text-slate-400">
                      내 현재 포지션: <span className="text-white font-bold">{hero.position}</span>
                    </p>
                  </div>
                  
                  {/* 에퀴티 카드 */}
                  <div className="bg-violet-950/40 border border-violet-850 rounded-xl p-3 flex flex-col gap-1 items-center justify-center">
                    <span className="text-xs text-violet-400 font-bold">상대 에퀴티 (몬테카를로)</span>
                    <span className="text-3xl font-black text-white tracking-tight">{hintInfo.equity.toFixed(1)}%</span>
                    <span className="text-[10px] text-slate-500 text-center leading-normal">상대의 랜덤 범위 대비 예상 승률 (활성 상대 {activeOpponents}명)</span>
                  </div>

                  {/* 핸드 파워 */}
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-slate-400 font-bold">현재 메이드 조합</span>
                    <p className="text-sm font-bold text-amber-300">{hintInfo.currentHandName}</p>
                  </div>

                  {/* 아웃츠 및 드로우 */}
                  <div className="flex flex-col gap-1">
                    <span className="text-xs text-slate-400 font-bold">드로우 및 아웃츠</span>
                    {hintInfo.drawOuts.length > 0 ? (
                      <div className="flex flex-col gap-1.5 mt-1">
                        {hintInfo.drawOuts.map((draw, idx) => (
                          <div key={idx} className="bg-slate-800/40 border border-slate-700/30 rounded-lg p-2 flex flex-col gap-0.5">
                            <div className="flex justify-between text-xs">
                              <span className="font-bold text-emerald-400">{draw.name}</span>
                              <span className="font-black text-emerald-300">{draw.count} 아웃츠</span>
                            </div>
                            <span className="text-[10px] text-slate-400">{draw.desc}</span>
                          </div>
                        ))}
                        <p className="text-[10px] text-emerald-500/80 font-bold mt-0.5">※ 총 아웃츠 합계: {hintInfo.totalOuts}개</p>
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500 italic mt-0.5">현재 진행 중인 유효한 메이저 드로우가 없습니다.</p>
                    )}
                  </div>

                  {/* 플레이 팁 */}
                  <div className="flex flex-col gap-1.5 border-t border-slate-800 pt-3">
                    <span className="text-xs text-slate-400 font-bold">GTO 추천 가이드</span>
                    {hintInfo.hints.map((hint, idx) => (
                      <p key={idx} className="text-xs text-slate-300 leading-relaxed">{hint}</p>
                    ))}
                  </div>
                </div>
              </div>
            );
          })()}

          {/* ICM 상세 모달 — 토너먼트 모드 전용 */}
          {showIcmModal && state.config.gameType === "tournament" && (() => {
            const payouts  = PAYOUT_STRUCTURES[state.config.payoutStructure] ?? PAYOUT_STRUCTURES["sng-6"];
            const stacks   = state.players.map(p => Math.max(0, p.chips));
            const icmEvs   = calculateICM({ stacks, payouts });
            const pressure = calcICMPressure({ stacks, payouts });
            const pressLabel = pressure >= 0.5 ? "버블 위기" : pressure >= 0.25 ? "ICM 압박" : "안정";
            const pressColor = pressure >= 0.5
              ? "text-rose-400 border-rose-700 bg-rose-900/30"
              : pressure >= 0.25
              ? "text-amber-400 border-amber-700 bg-amber-900/30"
              : "text-emerald-400 border-emerald-800 bg-emerald-900/20";
            const pressDesc = pressure >= 0.5
              ? "버블 상황입니다. 한 명만 탈락하면 모두 상금권 진입. 올인 콜을 극도로 자제하세요."
              : pressure >= 0.25
              ? "ICM 압박이 있습니다. 칩EV보다 상금EV를 우선해 마지널 스팟을 폴드하세요."
              : "스택이 안정적입니다. 칩EV에 가깝게 플레이해도 됩니다.";
            // 지급 구조 요약 (최대 3자리)
            const payoutSummary = payouts.slice(0, 3).map((p, i) => `${i + 1}위 ${(p * 100).toFixed(0)}%`).join(" / ");
            return (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4"
                onClick={() => setShowIcmModal(false)}
              >
                <div
                  className="bg-slate-900 border border-slate-700 rounded-2xl p-5 w-full max-w-sm shadow-2xl flex flex-col gap-4"
                  onClick={e => e.stopPropagation()}
                >
                  {/* 헤더 */}
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col gap-0.5">
                      <p className="text-sm font-black text-white">Σ ICM 상황 분석</p>
                      <p className="text-xs text-slate-500">상금 구조: {payoutSummary}</p>
                    </div>
                    <button
                      onClick={() => setShowIcmModal(false)}
                      className="text-slate-500 hover:text-white text-lg font-bold w-7 h-7 flex items-center justify-center rounded-lg hover:bg-slate-800"
                    >✕</button>
                  </div>

                  {/* 압박 레벨 */}
                  <div className={`flex items-center justify-between px-3 py-2 rounded-xl border ${pressColor}`}>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs font-black">{pressLabel}</span>
                      <span className="text-[10px] text-slate-400 leading-relaxed">{pressDesc}</span>
                    </div>
                    <span className="text-2xl font-black shrink-0">{(pressure * 100).toFixed(0)}%</span>
                  </div>

                  {/* 플레이어별 ICM EV */}
                  <div className="flex flex-col gap-1.5">
                    <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">플레이어별 상금 지분</span>
                    <div className="flex flex-col gap-1">
                      {state.players.map((player, idx) => {
                        const ev      = (icmEvs[idx] ?? 0) * 100;
                        const chipPct = stacks.reduce((a, b) => a + b, 0) > 0
                          ? (stacks[idx] / stacks.reduce((a, b) => a + b, 0)) * 100
                          : 0;
                        const diff    = ev - chipPct; // ICM EV vs 칩 비율 차이
                        return (
                          <div
                            key={player.id}
                            className={`flex items-center gap-2 px-3 py-2 rounded-lg ${
                              player.isHero
                                ? "bg-emerald-900/30 border border-emerald-800"
                                : "bg-slate-800/50"
                            }`}
                          >
                            <span className={`text-xs font-black w-14 shrink-0 ${player.isHero ? "text-emerald-300" : "text-slate-300"}`}>
                              {player.isHero ? "나" : `${player.position}`}
                            </span>
                            <div className="flex-1 h-1.5 bg-slate-700 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${player.isHero ? "bg-emerald-500" : "bg-slate-500"}`}
                                style={{ width: `${Math.min(100, ev)}%` }}
                              />
                            </div>
                            <span className={`text-xs font-bold w-12 text-right shrink-0 ${player.isHero ? "text-emerald-300" : "text-slate-300"}`}>
                              {ev.toFixed(1)}%
                            </span>
                            <span className={`text-[10px] font-bold w-12 text-right shrink-0 ${
                              diff > 0.5 ? "text-emerald-500" : diff < -0.5 ? "text-rose-500" : "text-slate-500"
                            }`}>
                              {diff >= 0 ? "+" : ""}{diff.toFixed(1)}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                    <p className="text-[10px] text-slate-600 text-right">±: 칩 비율 대비 ICM EV 차이</p>
                  </div>

                  {/* ICM 콜 가이드 */}
                  <div className="flex flex-col gap-1 border-t border-slate-800 pt-3">
                    <span className="text-xs font-bold text-slate-400">올인 콜 기준 (ICM 조정)</span>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { label: "칩EV 기준", val: "33%", note: "상금 무관" },
                        { label: "ICM 기준", val: `${Math.max(33, Math.round(33 + pressure * 20))}%+`, note: "압박 보정" },
                      ].map(item => (
                        <div key={item.label} className="bg-slate-800/60 rounded-lg px-3 py-2 flex flex-col gap-0.5">
                          <span className="text-[10px] text-slate-500">{item.label}</span>
                          <span className="text-sm font-black text-white">{item.val}</span>
                          <span className="text-[10px] text-slate-500">{item.note}</span>
                        </div>
                      ))}
                    </div>
                    <p className="text-[10px] text-slate-500 leading-relaxed mt-1">
                      ICM 압박이 클수록 올인 콜에 더 높은 에쿼티가 필요합니다. 버블에서는 칩을 잃는 것이 상금을 잃는 것보다 훨씬 큰 손실입니다.
                    </p>
                  </div>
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
                className={`w-full py-3 font-bold rounded-xl text-sm transition-all active:scale-95 text-white ${
                  handAnalysis.status === "loading"
                    ? "bg-slate-800 text-slate-500 cursor-not-allowed border border-slate-700"
                    : "bg-gradient-to-r from-violet-600 via-indigo-600 to-fuchsia-600 hover:from-violet-500 hover:via-indigo-500 hover:to-fuchsia-500 shadow-lg shadow-indigo-500/30"
                }`}
              >
                {handAnalysis.status === "loading" ? "🤖 AI 분석 중..." : handAnalysis.status === "done" ? "🔍 AI 핸드 재분석" : "🔍 AI 핸드 분석"}
              </button>

              {/* Analysis panel */}
              {handAnalysis.status !== "idle" && (
                <div className="w-full rounded-xl border border-violet-800/50 bg-slate-900 overflow-hidden">
                  <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-800 bg-violet-900/20">
                    <span className="text-xs">🤖</span>
                    <span className="text-xs font-bold text-violet-300">AI 핸드 분석</span>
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
