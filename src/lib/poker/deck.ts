export type Rank = 'A' | 'K' | 'Q' | 'J' | 'T' | '9' | '8' | '7' | '6' | '5' | '4' | '3' | '2';
export type Suit = 's' | 'h' | 'd' | 'c';

export interface Card {
  rank: Rank;
  suit: Suit;
}

const RANK_ORDER: Rank[] = ['A', 'K', 'Q', 'J', 'T', '9', '8', '7', '6', '5', '4', '3', '2'];
const SUITS: Suit[] = ['s', 'h', 'd', 'c'];

export const RANK_VALUES: Record<Rank, number> = {
  A: 14, K: 13, Q: 12, J: 11, T: 10,
  '9': 9, '8': 8, '7': 7, '6': 6, '5': 5, '4': 4, '3': 3, '2': 2,
};

export const SUIT_SYMBOLS: Record<Suit, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
export const SUIT_COLORS: Record<Suit, string> = {
  s: 'text-slate-900', h: 'text-red-500', d: 'text-red-500', c: 'text-slate-900',
};

export function createShuffledDeck(): Card[] {
  const deck: Card[] = [];
  for (const rank of RANK_ORDER) {
    for (const suit of SUITS) {
      deck.push({ rank, suit });
    }
  }
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  return deck;
}

export function rankValue(rank: Rank): number {
  return RANK_VALUES[rank];
}

/** Convert two Card objects to GTO hand string, e.g. "AKs", "QTo", "JJ" */
export function cardsToHandString(c1: Card, c2: Card): string {
  const v1 = rankValue(c1.rank), v2 = rankValue(c2.rank);
  const [hi, lo] = v1 >= v2 ? [c1, c2] : [c2, c1];
  if (hi.rank === lo.rank) return `${hi.rank}${lo.rank}`;
  return `${hi.rank}${lo.rank}${hi.suit === lo.suit ? 's' : 'o'}`;
}

export function getPositionLabel(rel: number, n: number): string {
  if (n === 2) return rel === 0 ? 'BTN' : 'BB';
  if (rel === 0) return 'BTN';
  if (rel === 1) return 'SB';
  if (rel === 2) return 'BB';
  if (n >= 4 && rel === n - 1) return 'CO';
  if (n >= 5 && rel === n - 2) return 'HJ';
  if (n >= 7 && rel === n - 3) return 'LJ';
  const ep = rel - 3;
  return ep === 0 ? 'UTG' : `UTG+${ep}`;
}
