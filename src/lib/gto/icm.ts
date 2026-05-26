/**
 * icm.ts
 *
 * Priority 3 — Independent Chip Model (ICM)
 *
 * Malmuth-Harville ICM:
 *   P(player i finishes 1st) = stack_i / Σ stacks
 *   P(player i finishes kth | j₁…j_{k-1} finished above) =
 *     stack_i / (Σ stacks - Σ stacks of j₁…j_{k-1})
 *
 * Used for:
 *   · Tournament AI decision-making (tighter near bubble)
 *   · ICM EV display (how much tournament equity each player holds)
 *   · Bubble factor calculation (how much to over-fold in critical spots)
 */

// ── Public interfaces ──────────────────────────────────────────────────────────

export interface ICMConfig {
  /** Each player's chip stack. Hero is at index 0. */
  stacks: number[];
  /** Prize payout fractions (must sum to 1.0). Index 0 = 1st place. */
  payouts: number[];
}

export interface ICMDecision {
  /** ICM EV if hero calls */
  callEV: number;
  /** ICM EV if hero folds */
  foldEV: number;
  /** True when calling is ICM-profitable */
  shouldCall: boolean;
  /** Difference: callEV − foldEV (positive = call is better) */
  edgeBB: number;
}

// ── Core ICM calculator ────────────────────────────────────────────────────────

/**
 * Malmuth-Harville ICM: compute each player's expected prize equity.
 *
 * Returns an array of ICM EV values (same indices as `stacks`).
 * Values are in units of the payout array — if payouts are fractions of 1,
 * then ICM EV[i] is the fraction of prize pool hero expects to win.
 *
 * Complexity: O(n! × |payouts|) — fast for n ≤ 9.
 */
export function calculateICM({ stacks, payouts }: ICMConfig): number[] {
  const n = stacks.length;
  const icmEV = new Array<number>(n).fill(0);
  const paidPositions = Math.min(payouts.length, n);

  function recurse(
    remaining: number[], // indices of players still to be ranked
    place: number,       // current place being assigned (0 = 1st)
    probability: number, // cumulative probability of reaching this state
  ): void {
    if (place >= paidPositions || remaining.length === 0) return;

    const sumStacks = remaining.reduce((acc, idx) => acc + stacks[idx], 0);
    if (sumStacks === 0) return;

    for (const idx of remaining) {
      const p = (stacks[idx] / sumStacks) * probability;
      icmEV[idx] += p * payouts[place];
      recurse(
        remaining.filter(j => j !== idx),
        place + 1,
        p,
      );
    }
  }

  recurse(
    Array.from({ length: n }, (_, i) => i),
    0,
    1.0,
  );

  return icmEV;
}

// ── Call / fold decision ───────────────────────────────────────────────────────

/**
 * Evaluate whether a call is profitable from an ICM perspective.
 *
 * Standard chip-EV says: call when equity > callAmount / (pot + callAmount).
 * ICM says: account for the non-linear value of chips — winning more chips is
 * worth less than losing chips hurts.  Near the bubble this causes significant
 * over-folding vs chip EV.
 *
 * @param config      Current stack + payout configuration
 * @param heroIdx     Index of hero in stacks array
 * @param callAmount  Chips hero risks by calling
 * @param potWin      Total chips hero wins if they win the pot
 * @param winEquity   Hero's equity in the hand (0–1, from Monte Carlo or estimate)
 */
export function icmCallDecision(
  config: ICMConfig,
  heroIdx: number,
  callAmount: number,
  potWin: number,
  winEquity: number,
): ICMDecision {
  // Fold: hero retains current stack, no change to others
  const foldEV = calculateICM(config)[heroIdx];

  // Call Win: hero gains potWin chips, loser's chips distributed proportionally
  const winStacks = [...config.stacks];
  winStacks[heroIdx] += potWin;
  const winEV = calculateICM({ stacks: winStacks, payouts: config.payouts })[heroIdx];

  // Call Lose: hero loses callAmount chips
  // Simplification: chips go to the first non-hero opponent
  const loseStacks = [...config.stacks];
  loseStacks[heroIdx] = Math.max(0, loseStacks[heroIdx] - callAmount);
  const winnerIdx = heroIdx === 0 ? 1 : 0;
  if (winnerIdx < loseStacks.length) loseStacks[winnerIdx] += callAmount;
  const loseEV = calculateICM({ stacks: loseStacks, payouts: config.payouts })[heroIdx];

  const callEV = winEquity * winEV + (1 - winEquity) * loseEV;
  const edgeBB = callEV - foldEV;

  return { callEV, foldEV, shouldCall: callEV > foldEV, edgeBB };
}

// ── Bubble factor ──────────────────────────────────────────────────────────────

/**
 * ICM pressure factor (0–1).  Higher = should play tighter than chip EV suggests.
 *
 * Considers:
 *   · Whether we are on the bubble (players remaining = paid spots + 1)
 *   · Hero's stack relative to average (shortstacks feel more pressure)
 *   · Payout jump size at the next paid spot
 *
 * Practical interpretation:
 *   0.00–0.20  Normal — play chip EV
 *   0.20–0.50  Elevated — fold some marginal spots
 *   0.50–0.80  Bubble — over-fold significantly
 *   0.80–1.00  Critical — extreme ICM pressure (very short, on bubble)
 */
export function icmPressure(config: ICMConfig): number {
  const { stacks, payouts } = config;
  const n = stacks.length;
  if (n <= 1) return 0;

  const paidSpots    = payouts.filter(p => p > 0).length;
  const isBubble     = n === paidSpots + 1;          // 딱 버블 (4인 SNG-6)
  const isNearBubble = n === paidSpots + 2;          // 버블 1단계 전 (5인 SNG-6)

  const totalChips = stacks.reduce((a, b) => a + b, 0);
  const avgStack   = totalChips / n;
  const heroStack  = stacks[0];
  const stackRatio = heroStack / Math.max(1, avgStack); // 1.0 = average, <1 = shortstack

  // Payout jump: prize gained by making it into the money vs missing out
  // payouts[paidSpots-1] = last paid spot (min-cash), payouts[paidSpots] = first out (0 for SNG/MTT)
  const jumpSize = paidSpots > 0
    ? (payouts[paidSpots - 1] ?? 0) - (payouts[paidSpots] ?? 0)
    : 0;

  let pressure = 0;
  if (isBubble)     pressure += 0.50 + jumpSize * 0.30;
  else if (isNearBubble) pressure += 0.25 + jumpSize * 0.15;
  else              pressure += 0.08;

  // Short stacks feel more ICM pressure; chip leaders feel less
  // stackRatio < 1 → stackAdj > 0; stackRatio > 1 → stackAdj < 0
  const stackAdj = (1 / Math.max(0.3, stackRatio) - 1) * 0.20;
  pressure += stackAdj;

  return Math.max(0, Math.min(1, pressure));
}

// ── Standard configurations ───────────────────────────────────────────────────

/**
 * Standard tournament payout structures (fraction of total prize pool).
 * All values sum to 1.0.
 */
export const PAYOUT_STRUCTURES: Record<string, number[]> = {
  "winner-take-all": [1.00],
  "2-players":       [0.65, 0.35],
  "3-players":       [0.50, 0.30, 0.20],
  "sng-6":           [0.50, 0.30, 0.20],           // 6-player SNG, top 3 paid
  "sng-9":           [0.50, 0.30, 0.20],           // 9-player SNG, top 3 paid
  "mtt":             [0.30, 0.20, 0.14, 0.10, 0.08, 0.07, 0.05, 0.04, 0.02],
};

/**
 * Tournament blind structure.
 * Each level: sb / bb / ante (all in chips), and how many hands until next level.
 * Assumes 10,000 chip starting stack.
 */
export const BLIND_STRUCTURE: Array<{
  level: number;
  sb: number;
  bb: number;
  ante: number;
  handsPerLevel: number;
}> = [
  { level: 1,  sb:    50, bb:    100, ante:    0, handsPerLevel: 8 },
  { level: 2,  sb:   100, bb:    200, ante:   25, handsPerLevel: 8 },
  { level: 3,  sb:   150, bb:    300, ante:   50, handsPerLevel: 8 },
  { level: 4,  sb:   200, bb:    400, ante:   50, handsPerLevel: 8 },
  { level: 5,  sb:   300, bb:    600, ante:   75, handsPerLevel: 8 },
  { level: 6,  sb:   400, bb:    800, ante:  100, handsPerLevel: 6 },
  { level: 7,  sb:   600, bb:  1_200, ante:  200, handsPerLevel: 6 },
  { level: 8,  sb:   800, bb:  1_600, ante:  200, handsPerLevel: 6 },
  { level: 9,  sb: 1_000, bb:  2_000, ante:  300, handsPerLevel: 6 },
  { level: 10, sb: 1_500, bb:  3_000, ante:  500, handsPerLevel: 6 },
  { level: 11, sb: 2_000, bb:  4_000, ante:  500, handsPerLevel: 6 },
  { level: 12, sb: 3_000, bb:  6_000, ante: 1_000, handsPerLevel: 6 },
];

/**
 * Helper: compute a player's stack in big blind units.
 */
export function stackInBB(chips: number, bigBlind: number): number {
  return bigBlind > 0 ? Math.round(chips / bigBlind) : 0;
}

/**
 * Helper: should an AI player push-or-fold based on stack depth?
 * At ≤15bb effective, shove-or-fold is GTO-optimal.
 */
export function isPushFoldSituation(chips: number, bigBlind: number): boolean {
  return stackInBB(chips, bigBlind) <= 15;
}
