import { Card, rankValue, Rank, Suit } from './deck';

export enum HandRank {
  HIGH_CARD = 0,
  PAIR = 1,
  TWO_PAIR = 2,
  TRIPS = 3,
  STRAIGHT = 4,
  FLUSH = 5,
  FULL_HOUSE = 6,
  QUADS = 7,
  STRAIGHT_FLUSH = 8,
}

export const HAND_RANK_NAMES: Record<number, string> = {
  [HandRank.HIGH_CARD]: '하이카드',
  [HandRank.PAIR]: '원페어',
  [HandRank.TWO_PAIR]: '투페어',
  [HandRank.TRIPS]: '트리플',
  [HandRank.STRAIGHT]: '스트레이트',
  [HandRank.FLUSH]: '플러시',
  [HandRank.FULL_HOUSE]: '풀하우스',
  [HandRank.QUADS]: '포카드',
  [HandRank.STRAIGHT_FLUSH]: '스트레이트 플러시',
};

export interface HandResult {
  rank: HandRank;
  score: number;
  name: string;
}

function getCombinations(arr: Card[], k: number): Card[][] {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [first, ...rest] = arr;
  return [
    ...getCombinations(rest, k - 1).map(c => [first, ...c]),
    ...getCombinations(rest, k),
  ];
}

function rankValToStr(val: number): string {
  const map: Record<number, string> = { 14: 'A', 13: 'K', 12: 'Q', 11: 'J', 10: 'T' };
  return map[val] ?? String(val);
}

function evaluate5(cards: Card[]): HandResult {
  const vals = cards.map(c => rankValue(c.rank)).sort((a, b) => b - a);
  const suits = cards.map(c => c.suit);
  const isFlush = new Set(suits).size === 1;

  let straightHigh = 0;
  if (new Set(vals).size === 5 && vals[0] - vals[4] === 4) {
    straightHigh = vals[0];
  } else if (vals[0] === 14 && vals[1] === 5 && vals[2] === 4 && vals[3] === 3 && vals[4] === 2) {
    straightHigh = 5;
  }
  const isStraight = straightHigh > 0;

  const freq = new Map<number, number>();
  for (const v of vals) freq.set(v, (freq.get(v) || 0) + 1);
  const groups = [...freq.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const counts = groups.map(g => g[1]);
  const gv = groups.map(g => g[0]);

  let rank: HandRank;
  let primary: number[];

  if (isFlush && isStraight) {
    rank = HandRank.STRAIGHT_FLUSH; primary = [straightHigh];
  } else if (counts[0] === 4) {
    rank = HandRank.QUADS; primary = gv;
  } else if (counts[0] === 3 && counts[1] === 2) {
    rank = HandRank.FULL_HOUSE; primary = gv;
  } else if (isFlush) {
    rank = HandRank.FLUSH; primary = vals;
  } else if (isStraight) {
    rank = HandRank.STRAIGHT; primary = [straightHigh];
  } else if (counts[0] === 3) {
    rank = HandRank.TRIPS; primary = gv;
  } else if (counts[0] === 2 && counts[1] === 2) {
    rank = HandRank.TWO_PAIR; primary = gv;
  } else if (counts[0] === 2) {
    rank = HandRank.PAIR; primary = gv;
  } else {
    rank = HandRank.HIGH_CARD; primary = vals;
  }

  const score = rank * 1_000_000_000 +
    (primary[0] ?? 0) * 1_000_000 +
    (primary[1] ?? 0) * 10_000 +
    (primary[2] ?? 0) * 100 +
    (primary[3] ?? 0) * 10 +
    (primary[4] ?? 0);

  const baseName = HAND_RANK_NAMES[rank];
  let name = baseName;
  if (rank === HandRank.TWO_PAIR && gv.length >= 3) {
    name = `${baseName} (${rankValToStr(gv[2])} 하이 키커)`;
  } else if (rank === HandRank.PAIR && gv.length >= 2) {
    name = `${baseName} (${rankValToStr(gv[1])} 하이 키커)`;
  }

  return { rank, score, name };
}

export function evaluateBestHand(holeCards: [Card, Card], community: Card[]): HandResult {
  const all = [...holeCards, ...community];
  const size = Math.min(all.length, 7);
  const combos = getCombinations(all.slice(0, size), Math.min(size, 5));
  let best: HandResult = { rank: HandRank.HIGH_CARD, score: -1, name: '' };
  for (const combo of combos) {
    const r = evaluate5(combo);
    if (r.score > best.score) best = r;
  }
  return best;
}

/** Returns the 5 cards that make up the player's best hand */
export function getBestHandCards(holeCards: [Card, Card], community: Card[]): Card[] {
  const all = [...holeCards, ...community];
  const size = Math.min(all.length, 7);
  const combos = getCombinations(all.slice(0, size), Math.min(size, 5));
  let bestScore = -1;
  let bestCards: Card[] = [];
  for (const combo of combos) {
    const r = evaluate5(combo);
    if (r.score > bestScore) { bestScore = r.score; bestCards = combo; }
  }
  return bestCards;
}

/** Returns 0–1 normalized hand strength based on rank category */
export function handStrengthNorm(result: HandResult): number {
  return result.rank / HandRank.STRAIGHT_FLUSH;
}

/** Calculate Monte Carlo equity of Hero hand against random hands of active opponents on a given board */
export function calculateEquity(
  heroCards: [Card, Card],
  community: Card[],
  numActiveOpponents: number,
  iterations: number = 300
): number {
  if (numActiveOpponents <= 0) return 1.0;
  
  const used = new Set(
    [...heroCards, ...community].map(c => `${c.rank}${c.suit}`)
  );
  
  const RANK_ORDER: Rank[] = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];
  const SUITS: Suit[] = ['s', 'h', 'd', 'c'];
  const baseDeck: Card[] = [];
  for (const r of RANK_ORDER) {
    for (const s of SUITS) {
      if (!used.has(`${r}${s}`)) {
        baseDeck.push({ rank: r, suit: s });
      }
    }
  }

  let wins = 0;
  let splits = 0;

  for (let iter = 0; iter < iterations; iter++) {
    const tempDeck = [...baseDeck];
    // Shuffle tempDeck
    for (let i = tempDeck.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const temp = tempDeck[i];
      tempDeck[i] = tempDeck[j];
      tempDeck[j] = temp;
    }

    let deckIdx = 0;
    // Deal opponent cards
    const oppCards: [Card, Card][] = [];
    for (let o = 0; o < numActiveOpponents; o++) {
      oppCards.push([tempDeck[deckIdx++], tempDeck[deckIdx++]]);
    }

    // Complete community cards to 5
    const tempComm = [...community];
    while (tempComm.length < 5) {
      tempComm.push(tempDeck[deckIdx++]);
    }

    // Evaluate
    const heroScore = evaluateBestHand(heroCards, tempComm).score;
    let maxOppScore = -1;
    for (const opp of oppCards) {
      const oppScore = evaluateBestHand(opp, tempComm).score;
      if (oppScore > maxOppScore) {
        maxOppScore = oppScore;
      }
    }

    if (heroScore > maxOppScore) {
      wins++;
    } else if (heroScore === maxOppScore) {
      splits++;
    }
  }

  return (wins + splits / 2) / iterations;
}

