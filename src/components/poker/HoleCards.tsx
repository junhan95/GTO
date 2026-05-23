"use client";

interface HoleCardsProps {
  hand: string;
  hidden?: boolean;
}

const suitSymbols: Record<string, { symbol: string; color: string }> = {
  s: { symbol: "♠", color: "text-slate-200" },
  h: { symbol: "♥", color: "text-red-400" },
  d: { symbol: "♦", color: "text-blue-400" },
  c: { symbol: "♣", color: "text-green-400" },
};

function parseHand(hand: string): { rank: string; suit: string }[] {
  // Handles "AKs", "QQ", "T9o" style notation
  if (hand.length === 2 && hand[0] === hand[1]) {
    // Pocket pair like "AA", "KK"
    return [
      { rank: hand[0], suit: "s" },
      { rank: hand[1], suit: "h" },
    ];
  }

  const rank1 = hand[0];
  const rank2 = hand[1];
  const suitType = hand[2] ?? "o";

  if (suitType === "s") {
    return [
      { rank: rank1, suit: "s" },
      { rank: rank2, suit: "s" },
    ];
  }

  return [
    { rank: rank1, suit: "s" },
    { rank: rank2, suit: "h" },
  ];
}

function PlayingCard({ rank, suit, hidden }: { rank: string; suit: string; hidden?: boolean }) {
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
      <div className={`text-lg font-bold leading-none ${suitInfo.color} text-slate-900`}>
        <span className="text-slate-900 font-black">{rank}</span>
        <span className={`text-sm ${suitInfo.color}`}>{suitInfo.symbol}</span>
      </div>
      <div className={`flex-1 flex items-center justify-center text-3xl ${suitInfo.color}`}>
        {suitInfo.symbol}
      </div>
      <div className={`text-lg font-bold leading-none rotate-180 ${suitInfo.color}`}>
        <span className="text-slate-900 font-black">{rank}</span>
        <span className={`text-sm ${suitInfo.color}`}>{suitInfo.symbol}</span>
      </div>
    </div>
  );
}

export function HoleCards({ hand, hidden = false }: HoleCardsProps) {
  const cards = parseHand(hand);

  return (
    <div className="flex gap-2 items-center justify-center">
      {cards.map((card, i) => (
        <PlayingCard key={i} rank={card.rank} suit={card.suit} hidden={hidden} />
      ))}
    </div>
  );
}
