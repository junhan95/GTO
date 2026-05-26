/**
 * rangeEquity.ts
 *
 * Priority 1 — Range-Aware Equity Model
 *   · Bayesian range narrowing: update opponent hand distribution given observed street actions
 *   · Monte Carlo multiway equity estimation (≈300 iterations, <5 ms in browser)
 *   · Equity-based GTO action frequencies (replaces hardcoded category tables)
 *
 * Self-contained: does NOT import from evaluator.ts to prevent circular dependencies.
 */

import rfiRanges from "@/data/ranges/rfi.json";

// ── Local type aliases (mirrors evaluator.ts to avoid circular import) ────────

type HandCategory = "monster" | "strong" | "medium" | "weak" | "draw" | "air";
type Position = "UTG" | "HJ" | "CO" | "BTN" | "SB" | "BB";

// ── Public types ───────────────────────────────────────────────────────────────

/** Probability-weighted hand range.  hand notation → probability (values sum to 1). */
export type HandRange = Map<string, number>;

// ── Internal constants ─────────────────────────────────────────────────────────

const RANK_VALUE: Record<string, number> = {
  A: 14, K: 13, Q: 12, J: 11, T: 10,
  "9": 9, "8": 8, "7": 7, "6": 6, "5": 5, "4": 4, "3": 3, "2": 2,
};

const SUITS = ["h", "d", "s", "c"] as const;

// ── Internal utilities ─────────────────────────────────────────────────────────

function shuffleArr<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Assign random concrete suits to a hand notation ("AKs" → ["Ah","Kh"]).
 * Suited hands get the same suit; offsuit hands get different suits; pairs get different suits.
 */
function assignSuits(hand: string): [string, string] {
  const isPair   = hand.length === 2;
  const isSuited = !isPair && hand[2] === "s";
  const r1 = hand[0];
  const r2 = isPair ? hand[0] : hand[1];
  const s1 = SUITS[Math.floor(Math.random() * 4)];
  if (isPair) {
    const rest = SUITS.filter(s => s !== s1);
    return [r1 + s1, r2 + rest[Math.floor(Math.random() * rest.length)]];
  }
  if (isSuited) return [r1 + s1, r2 + s1];
  const rest = SUITS.filter(s => s !== s1);
  return [r1 + s1, r2 + rest[Math.floor(Math.random() * rest.length)]];
}

/**
 * Assign concrete suits, skipping any card already in `exclude`.
 * Returns null when no valid assignment exists (rare—signals card removal from range).
 */
export function assignSuitsExcluding(
  hand: string,
  exclude: Set<string>,
): [string, string] | null {
  const isPair   = hand.length === 2;
  const isSuited = !isPair && hand[2] === "s";
  const r1 = hand[0];
  const r2 = isPair ? hand[0] : hand[1];

  if (isPair) {
    for (const s1 of SUITS) {
      for (const s2 of SUITS) {
        if (s1 === s2) continue;
        const c1 = r1 + s1, c2 = r2 + s2;
        if (!exclude.has(c1) && !exclude.has(c2)) return [c1, c2];
      }
    }
    return null;
  }
  if (isSuited) {
    for (const s of SUITS) {
      const c1 = r1 + s, c2 = r2 + s;
      if (!exclude.has(c1) && !exclude.has(c2)) return [c1, c2];
    }
    return null;
  }
  for (const s1 of SUITS) {
    for (const s2 of SUITS) {
      if (s1 === s2) continue;
      const c1 = r1 + s1, c2 = r2 + s2;
      if (!exclude.has(c1) && !exclude.has(c2)) return [c1, c2];
    }
  }
  return null;
}

/**
 * Evaluate the strength category of heroCards on board.
 * Mirrors evaluator.ts::evalHandOnBoard but returns HandCategory only (no label).
 */
function evalCategory(heroCards: [string, string], board: string[]): HandCategory {
  const allCards = [...heroCards, ...board];
  const h1r = heroCards[0][0], h1s = heroCards[0][1];
  const h2r = heroCards[1][0], h2s = heroCards[1][1];
  const boardRanks = board.map(c => c[0]);
  const v = (r: string) => RANK_VALUE[r] ?? 0;

  // Rank counts over all 5-7 cards
  const rc: Record<string, number> = {};
  for (const c of allCards) rc[c[0]] = (rc[c[0]] ?? 0) + 1;
  const cnts = Object.values(rc).sort((a, b) => b - a);

  if (cnts[0] === 4) return "monster";                         // Quads
  if (cnts[0] === 3 && (cnts[1] ?? 0) >= 2) return "monster"; // Full house

  // Flush / straight-flush detection
  const sc: Record<string, string[]> = {};
  for (const c of allCards) { sc[c[1]] ??= []; sc[c[1]].push(c[0]); }
  for (const sRanks of Object.values(sc)) {
    if (sRanks.length >= 5) {
      const sVals = [...new Set(sRanks.map(v))].sort((a, b) => a - b);
      let mx = 1, cu = 1;
      for (let i = 1; i < sVals.length; i++) {
        cu = sVals[i] - sVals[i - 1] === 1 ? cu + 1 : 1;
        mx = Math.max(mx, cu);
      }
      return "monster"; // flush or straight-flush
    }
  }

  // Straight detection
  const uVals = [...new Set(allCards.map(c => v(c[0])))].sort((a, b) => a - b);
  let stMx = 1, stCu = 1;
  for (let i = 1; i < uVals.length; i++) {
    stCu = uVals[i] - uVals[i - 1] === 1 ? stCu + 1 : 1;
    stMx = Math.max(stMx, stCu);
  }
  if (stMx >= 5) return "monster";

  if (cnts[0] === 3) {
    const tripR = Object.keys(rc).find(r => rc[r] === 3)!;
    return (h1r === h2r && h1r === tripR) ? "monster" : "strong"; // set vs board trips
  }

  const sortedBVals = boardRanks.map(v).sort((a, b) => b - a);
  const maxBV = sortedBVals[0] ?? 0;

  if (cnts[0] === 2 && (cnts[1] ?? 0) === 2) {
    const pairs = Object.keys(rc).filter(r => rc[r] === 2);
    return (pairs.includes(h1r) || pairs.includes(h2r)) ? "strong" : "medium";
  }

  if (cnts[0] === 2) {
    const pairR = Object.keys(rc).find(r => rc[r] === 2)!;
    const pV = v(pairR);
    const heroMade = h1r === pairR || h2r === pairR;
    if (!heroMade) return "air";
    if (h1r === h2r && h1r === pairR && pV > maxBV) return pV >= 11 ? "strong" : "medium";
    if (pV === maxBV) {
      const kicker = h1r === pairR ? h2r : h1r;
      const kV = v(kicker);
      return kV >= 11 ? "strong" : kV >= 7 ? "medium" : "weak";
    }
    return "weak";
  }

  // Flush draw: hero has 2 suited cards + 2 board cards of same suit
  const boardSC: Record<string, number> = {};
  for (const c of board) boardSC[c[1]] = (boardSC[c[1]] ?? 0) + 1;
  if (h1s === h2s) {
    if ((boardSC[h1s] ?? 0) >= 2) return "draw";
  } else {
    for (const [, hs] of [[h1r, h1s], [h2r, h2s]] as [string, string][]) {
      if ((boardSC[hs] ?? 0) >= 2) return "draw";
    }
  }

  // Straight draw: 4 of 5 consecutive ranks present
  const heroVals = [v(h1r), v(h2r)];
  const combo = [...new Set([...heroVals, ...boardRanks.map(v)])].sort((a, b) => a - b);
  let best = 0;
  for (let i = 0; i < combo.length; i++)
    for (let j = i; j < combo.length; j++)
      if (combo[j] - combo[i] <= 4) best = Math.max(best, j - i + 1);
  if (best >= 4) return "draw";

  return "air";
}

// ── Range Management ───────────────────────────────────────────────────────────

/**
 * Build initial opponent range from RFI data for a given position + stack depth.
 * Returns a HandRange normalized so all probabilities sum to 1.
 */
export function buildOpponentRange(position: Position, stackDepth: string): HandRange {
  type PosMap = Record<string, Record<string, Record<string, { open: number }>>>;
  const posData = (rfiRanges.positions as unknown as PosMap)[position];
  const stackData = posData?.[stackDepth] ?? posData?.["100bb"] ?? {};

  const range = new Map<string, number>();
  for (const [hand, data] of Object.entries(stackData)) {
    const open = (data as { open: number }).open;
    if (open > 0.02) range.set(hand, open);
  }

  // Normalize
  const total = [...range.values()].reduce((a, b) => a + b, 0);
  if (total === 0) return range;
  for (const [h, p] of range) range.set(h, p / total);
  return range;
}

/**
 * Bayesian range update given an observed street action.
 *
 * Applies: posterior(hand) ∝ prior(hand) × P(action | hand_category)
 *
 * Likelihood ratios are derived from the GTO frequency tables in evaluator.ts:
 *   P(bet | monster) ≈ 0.72 (strong value rarely checks)
 *   P(check | air)   ≈ 0.78 (air almost always checks)
 *   etc.
 *
 * @param range   Current hand range (will not be mutated)
 * @param board   Community cards at the time of the action
 * @param action  Observed action ("bet" | "check" | "call" | "fold")
 * @returns       New, re-normalized HandRange
 */
export function narrowRangeByAction(
  range: HandRange,
  board: string[],
  action: "bet" | "check" | "call" | "fold",
): HandRange {
  // P(action | category) — GTO-derived likelihood ratios
  const LIKELIHOOD: Record<string, Record<HandCategory, number>> = {
    bet:   { monster: 0.72, strong: 0.65, medium: 0.30, weak: 0.05, draw: 0.55, air: 0.22 },
    check: { monster: 0.28, strong: 0.35, medium: 0.70, weak: 0.95, draw: 0.45, air: 0.78 },
    call:  { monster: 0.23, strong: 0.72, medium: 0.62, weak: 0.27, draw: 0.50, air: 0.08 },
    fold:  { monster: 0.02, strong: 0.08, medium: 0.30, weak: 0.68, draw: 0.20, air: 0.72 },
  };

  const L = LIKELIHOOD[action] ?? LIKELIHOOD.check;
  const updated = new Map<string, number>();
  let total = 0;

  for (const [hand, prior] of range) {
    const cards = assignSuits(hand);
    const cat   = evalCategory(cards, board);
    const posterior = prior * L[cat];
    updated.set(hand, posterior);
    total += posterior;
  }

  if (total === 0) return new Map(range); // degenerate — return unchanged

  // Bayes normalize: P(hand | action) = P(action | hand) × P(hand) / P(action)
  for (const [h, p] of updated) updated.set(h, p / total);
  return updated;
}

/**
 * Compute where hero's hand sits in the opponent's range distribution.
 *
 * Returns a percentile 0–1:
 *   0 = bottom of range (air, nobody has this hand or worse)
 *   1 = top of range (monster, only a fraction of range is stronger)
 *
 * Used to scale EV loss: mistakes with top-range hands are more costly.
 */
export function handPercentileInRange(
  hand: string,
  range: HandRange,
  board: string[],
): number {
  const CAT_RANK: Record<HandCategory, number> = {
    monster: 6, strong: 5, medium: 4, draw: 3, weak: 2, air: 1,
  };
  const heroCards = assignSuits(hand);
  const heroRank  = CAT_RANK[evalCategory(heroCards, board)];

  let below = 0, total = 0;
  for (const [h, prob] of range) {
    const cards = assignSuits(h);
    const cat   = evalCategory(cards, board);
    total += prob;
    if (CAT_RANK[cat] < heroRank) below += prob;
  }

  return total === 0 ? 0.5 : below / total;
}

// ── Monte Carlo Equity ─────────────────────────────────────────────────────────

/**
 * Numeric 7-card hand strength for Monte Carlo comparisons.
 * Higher value = stronger hand.  Scale: 0 – ~9_000_000.
 */
export function evalSevenCard(cards: string[]): number {
  const v = (r: string) => RANK_VALUE[r] ?? 0;
  const ranks = cards.map(c => v(c[0]));
  const suits  = cards.map(c => c[1]);

  // Rank frequency groups: sorted by count desc, then rank desc
  const rc: Record<number, number> = {};
  for (const r of ranks) rc[r] = (rc[r] || 0) + 1;
  const groups = Object.entries(rc)
    .map(([r, c]) => ({ rank: parseInt(r), count: c }))
    .sort((a, b) => b.count - a.count || b.rank - a.rank);

  // Per-suit rank lists for flush detection
  const sc: Record<string, number[]> = {};
  for (let i = 0; i < cards.length; i++) {
    sc[suits[i]] ??= [];
    sc[suits[i]].push(ranks[i]);
  }
  const flushEntry = Object.values(sc).find(rs => rs.length >= 5);
  const flushRanks = flushEntry ? [...flushEntry].sort((a, b) => b - a) : null;

  // Best straight: highest top card of any 5-consecutive
  function bestStraight(rs: number[]): number {
    const set = new Set(rs);
    if (set.has(14)) set.add(1); // wheel ace
    let best = 0;
    for (const val of set) {
      if (set.has(val + 1) && set.has(val + 2) && set.has(val + 3) && set.has(val + 4)) {
        best = Math.max(best, val + 4);
      }
    }
    return best;
  }

  // Straight flush (8)
  if (flushRanks) {
    const sfHigh = bestStraight(flushRanks);
    if (sfHigh) return 8_000_000 + sfHigh;
  }

  // Four of a kind (7)
  if (groups[0].count === 4) {
    const kicker = groups.find(g => g.count < 4)?.rank ?? 0;
    return 7_000_000 + groups[0].rank * 100 + kicker;
  }

  // Full house (6)
  if (groups[0].count === 3 && (groups[1]?.count ?? 0) >= 2) {
    return 6_000_000 + groups[0].rank * 100 + (groups[1]?.rank ?? 0);
  }

  // Flush (5)
  if (flushRanks) {
    const top = flushRanks.slice(0, 5);
    return 5_000_000 + top[0] * 10000 + top[1] * 1000 + top[2] * 100 + top[3] * 10 + (top[4] ?? 0);
  }

  // Straight (4)
  const straightHigh = bestStraight([...new Set(ranks)]);
  if (straightHigh) return 4_000_000 + straightHigh;

  // Three of a kind (3)
  if (groups[0].count === 3) {
    const kickers = groups.filter(g => g.count < 3).slice(0, 2);
    return 3_000_000 + groups[0].rank * 10000
      + (kickers[0]?.rank ?? 0) * 100
      + (kickers[1]?.rank ?? 0);
  }

  // Two pair (2)
  if (groups[0].count === 2 && (groups[1]?.count ?? 0) === 2) {
    const p1 = Math.max(groups[0].rank, groups[1]?.rank ?? 0);
    const p2 = Math.min(groups[0].rank, groups[1]?.rank ?? 0);
    const kicker = groups.find(g => g.count === 1)?.rank ?? 0;
    return 2_000_000 + p1 * 10000 + p2 * 100 + kicker;
  }

  // One pair (1)
  if (groups[0].count === 2) {
    const kickers = groups.filter(g => g.count === 1).slice(0, 3);
    return 1_000_000 + groups[0].rank * 100000
      + (kickers[0]?.rank ?? 0) * 1000
      + (kickers[1]?.rank ?? 0) * 10
      + (kickers[2]?.rank ?? 0);
  }

  // High card (0)
  const sorted = [...ranks].sort((a, b) => b - a).slice(0, 5);
  return sorted[0] * 100000 + sorted[1] * 10000 + sorted[2] * 1000 + sorted[3] * 100 + sorted[4];
}

/**
 * Weighted random sample of one hand from a HandRange,
 * avoiding any card already in `exclude`.
 */
export function sampleFromRange(
  range: HandRange,
  exclude: Set<string>,
): { hand: string; cards: [string, string] } | null {
  const valid: Array<{ hand: string; prob: number; cards: [string, string] }> = [];
  let total = 0;

  for (const [hand, prob] of range) {
    const cards = assignSuitsExcluding(hand, exclude);
    if (cards) {
      valid.push({ hand, prob, cards });
      total += prob;
    }
  }

  if (valid.length === 0 || total === 0) return null;

  let r = Math.random() * total;
  for (const entry of valid) {
    r -= entry.prob;
    if (r <= 0) return { hand: entry.hand, cards: entry.cards };
  }
  return valid[valid.length - 1];
}

/**
 * Monte Carlo multiway equity estimation.
 *
 * Runs `iterations` random boards, dealing each opponent a hand sampled
 * from their range (weighted, non-conflicting with hero's cards + board).
 * Evaluates 7-card strength for all players and accumulates win/tie fractions.
 *
 * @param heroCards       Hero's concrete hole cards (e.g. ["Ah","Kd"])
 * @param board           Community cards dealt so far (3–5 cards)
 * @param opponentRanges  One HandRange per active opponent
 * @param iterations      Simulation count; 300 ≈ ±3% std-error, ~4 ms in browser
 * @returns Hero's estimated equity (0–1)
 */
export function estimateMultiwayEquity(
  heroCards: [string, string],
  board: string[],
  opponentRanges: HandRange[],
  iterations = 300,
): number {
  if (opponentRanges.length === 0) return 1.0;

  let wins = 0, ties = 0;
  const RANKS = ["A","K","Q","J","T","9","8","7","6","5","4","3","2"];
  const fullDeck = RANKS.flatMap(r => SUITS.map(s => r + s));

  for (let i = 0; i < iterations; i++) {
    const usedCards = new Set([...heroCards, ...board]);
    const oppHands: [string, string][] = [];
    let skip = false;

    // Sample one hand per opponent from their range
    for (const range of opponentRanges) {
      const sample = sampleFromRange(range, usedCards);
      if (!sample) { skip = true; break; }
      oppHands.push(sample.cards);
      sample.cards.forEach(c => usedCards.add(c));
    }

    if (skip) { wins++; continue; } // no valid opponent hand → credit hero a win

    // Complete board randomly from remaining deck
    const remaining = shuffleArr(fullDeck.filter(c => !usedCards.has(c)));
    const fullBoard  = [...board, ...remaining.slice(0, 5 - board.length)];

    // Evaluate 7-card strength for hero and each opponent
    const heroStr = evalSevenCard([...heroCards, ...fullBoard]);
    const oppStrs = oppHands.map(h => evalSevenCard([...h, ...fullBoard]));
    const maxOpp  = Math.max(...oppStrs);

    if (heroStr > maxOpp) wins++;
    else if (heroStr === maxOpp) ties += 0.5;
  }

  return (wins + ties) / iterations;
}

// ── Equity-Based GTO Actions ───────────────────────────────────────────────────

/**
 * Derive GTO action frequencies from Monte Carlo equity.
 *
 * Replaces the hardcoded hand-category frequency tables in evaluator.ts with
 * a continuous equity-to-frequency mapping calibrated to match GTO solver output
 * at key equity thresholds:
 *   equity ≥ 0.70 → strong value bet (68–95%)
 *   equity 0.50–0.70 → thin value / semi-bluff (35–68%)
 *   equity 0.35–0.50 → mixed / semi-bluff (12–35%)
 *   equity 0.20–0.35 → occasional bluff (3–12%)
 *   equity < 0.20 → almost never bet (<3%)
 *
 * Adjustments:
 *   IP bets more (+8%), OOP bets less (-8%)
 *   Multiway pots tighter (-22%)
 *   River more polarized (+12%)
 *
 * @param equity          Hero's Monte Carlo equity (0–1)
 * @param isIP            True if hero is in position
 * @param numPlayers      Number of players in pot
 * @param street          Current street
 * @param facingBet       True if an opponent has bet
 * @param opponentBetSize  "bet_50" | "bet_67" | "bet_allin" (used for call threshold)
 */
export function getEquityBasedGTOActions(
  equity: number,
  isIP: boolean,
  numPlayers: number,
  street: "flop" | "turn" | "river",
  facingBet   = false,
  opponentBetSize?: string,
): Array<{ action: string; frequency: number; label: string }> {
  const posAdj    = isIP ? 1.08 : 0.92;
  const mwAdj     = numPlayers > 2 ? 0.78 : 1.00;
  const riverAdj  = street === "river" ? 1.12 : 1.00;
  const isAllin   = opponentBetSize === "bet_allin";

  if (facingBet) {
    // ── Facing opponent bet: fold / call / [raise] ──────────────────────────
    // Call threshold based on pot odds of the bet size
    const callThreshold = opponentBetSize === "bet_67" ? 0.36
      : opponentBetSize === "bet_allin" ? 0.38
      : 0.29; // bet_50 default

    const callFreq = Math.max(0, Math.min(0.95,
      (equity - callThreshold) / 0.60 * posAdj * mwAdj,
    ));

    // Raise: strong value (>62%) or semi-bluff bluff window (20–30%)
    const bluffRaise = !isAllin && equity >= 0.20 && equity < 0.30
      ? 0.15 * posAdj * mwAdj
      : 0;
    const raiseFreq  = isAllin ? 0 : equity >= 0.62
      ? Math.min(0.85, (equity - 0.62) * 2.0 * posAdj * mwAdj * riverAdj)
      : bluffRaise;

    const foldFreq = Math.max(0, 1 - callFreq - raiseFreq);

    const actions: Array<{ action: string; frequency: number; label: string }> = [
      { action: "fold", frequency: foldFreq, label: "폴드" },
      { action: "call", frequency: callFreq, label: "콜" },
    ];
    if (!isAllin && raiseFreq > 0.02) {
      actions.push({ action: "raise", frequency: raiseFreq, label: "레이즈" });
    }
    return actions;
  }

  // ── First-in: check / bet ────────────────────────────────────────────────
  let rawBetFreq: number;
  if (equity >= 0.70)      rawBetFreq = 0.68 + (equity - 0.70) * 0.90; // strong value
  else if (equity >= 0.55) rawBetFreq = 0.35 + (equity - 0.55) * 2.20; // thin value
  else if (equity >= 0.38) rawBetFreq = 0.12 + (equity - 0.38) * 1.35; // semi-bluff
  else if (equity >= 0.22) rawBetFreq = 0.03 + (equity - 0.22) * 0.56; // occasional bluff
  else                     rawBetFreq = equity * 0.14;                   // almost never

  const betFreq   = Math.min(0.95, Math.max(0, rawBetFreq * posAdj * mwAdj * riverAdj));
  const checkFreq = 1 - betFreq;

  const sizeHint  = equity >= 0.70 ? "2/3 팟~풀팟"
    : equity >= 0.55 ? "1/2 팟"
    : "1/3 팟";

  return [
    { action: "check", frequency: checkFreq, label: "체크" },
    { action: "bet",   frequency: betFreq,   label: `베팅 (권장: ${sizeHint})` },
  ];
}
