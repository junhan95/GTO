"use client";

import { useMemo } from "react";

interface HoleCardsProps {
  hand: string;
  hidden?: boolean;
  cards?: [string, string]; // actual cards e.g. ["Kh","Jd"] — overrides random suit assignment
}

const SUITS = ["s", "h", "d", "c"] as const;
type Suit = (typeof SUITS)[number];

const suitSymbols: Record<Suit, { symbol: string; color: string }> = {
  s: { symbol: "♠", color: "text-slate-700" },
  h: { symbol: "♥", color: "text-red-500" },
  d: { symbol: "♦", color: "text-blue-500" },
  c: { symbol: "♣", color: "text-green-600" },
};

function randomSuit(): Suit {
  return SUITS[Math.floor(Math.random() * 4)];
}

function randomTwoDifferentSuits(): [Suit, Suit] {
  const s1 = Math.floor(Math.random() * 4);
  const s2 = (s1 + 1 + Math.floor(Math.random() * 3)) % 4;
  return [SUITS[s1], SUITS[s2]];
}

function parseHand(hand: string): { rank: string; suit: Suit }[] {
  if (hand.length === 2 && hand[0] === hand[1]) {
    const [s1, s2] = randomTwoDifferentSuits();
    return [
      { rank: hand[0], suit: s1 },
      { rank: hand[1], suit: s2 },
    ];
  }

  const rank1 = hand[0];
  const rank2 = hand[1];
  const suitType = hand[2] ?? "o";

  if (suitType === "s") {
    const suit = randomSuit();
    return [
      { rank: rank1, suit },
      { rank: rank2, suit },
    ];
  }

  const [s1, s2] = randomTwoDifferentSuits();
  return [
    { rank: rank1, suit: s1 },
    { rank: rank2, suit: s2 },
  ];
}

function PlayingCard({ rank, suit, hidden }: { rank: string; suit: Suit; hidden?: boolean }) {
  const suitInfo = suitSymbols[suit];

  if (hidden) {
    return (
      <div className="w-16 h-24 rounded-lg bg-slate-700 border-2 border-slate-600 flex items-center justify-center">
        <div className="w-10 h-16 rounded bg-slate-600 flex items-center justify-center">
          <span className="text-slate-400 text-2xl">?</span>
        </div>
      </div>
    );
  }

  return (
    <div className="w-16 h-24 rounded-lg bg-white border-2 border-slate-300 shadow-lg flex flex-col p-1.5">
      <div className="text-lg font-bold leading-none">
        <span className="text-slate-900 font-black">{rank}</span>
        <span className={`text-sm ${suitInfo.color}`}>{suitInfo.symbol}</span>
      </div>
      <div className={`flex-1 flex items-center justify-center text-3xl ${suitInfo.color}`}>
        {suitInfo.symbol}
      </div>
      <div className="text-lg font-bold leading-none rotate-180">
        <span className="text-slate-900 font-black">{rank}</span>
        <span className={`text-sm ${suitInfo.color}`}>{suitInfo.symbol}</span>
      </div>
    </div>
  );
}

const SUIT_MAP: Record<string, Suit> = { h: "h", d: "d", s: "s", c: "c" };

export function HoleCards({ hand, hidden = false, cards: explicitCards }: HoleCardsProps) {
  // useMemo ensures suits are randomized once per hand change, not on every render
  const randomCards = useMemo(() => parseHand(hand), [hand]);
  const cards = explicitCards
    ? explicitCards.map(c => ({ rank: c[0], suit: SUIT_MAP[c[1]] ?? "s" as Suit }))
    : randomCards;

  return (
    <div className="flex gap-2 items-center justify-center">
      {cards.map((card, i) => (
        <PlayingCard key={i} rank={card.rank} suit={card.suit} hidden={hidden} />
      ))}
    </div>
  );
}
