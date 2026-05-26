"use client";

const SUIT_CONFIG: Record<string, { symbol: string; color: string }> = {
  h: { symbol: "♥", color: "text-red-500" },
  d: { symbol: "♦", color: "text-blue-500" },
  s: { symbol: "text-slate-700", color: "text-slate-700" },
  c: { symbol: "♣", color: "text-green-600" },
};

const SUIT_SYMBOLS: Record<string, string> = { h: "♥", d: "♦", s: "♠", c: "♣" };

function BoardCard({ card, isNew }: { card: string; isNew?: boolean }) {
  const rank = card[0];
  const suitKey = card[1];
  const color = SUIT_CONFIG[suitKey]?.color ?? "text-slate-700";
  const symbol = SUIT_SYMBOLS[suitKey] ?? suitKey;

  return (
    <div className={`w-12 h-18 rounded-lg bg-white border-2 shadow-lg flex flex-col p-1 transition-all duration-300 ${
      isNew ? "border-yellow-400 shadow-yellow-400/30" : "border-slate-300"
    }`} style={{ height: "4.5rem" }}>
      <div className="text-sm font-black leading-none text-slate-900">{rank}</div>
      <div className={`flex-1 flex items-center justify-center text-2xl leading-none ${color}`}>{symbol}</div>
      <div className={`text-sm font-black leading-none text-slate-900 rotate-180 self-end`}>{rank}</div>
    </div>
  );
}

interface BoardCardsProps {
  board: string[];
  street: "flop" | "turn" | "river";
  label?: boolean;
}

export function BoardCards({ board, street, label = true }: BoardCardsProps) {
  const flopCards = board.slice(0, 3);
  const turnCard = board[3];
  const riverCard = board[4];

  return (
    <div className="flex flex-col items-center gap-2">
      {label && (
        <span className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
          {street === "flop" ? "플랍" : street === "turn" ? "턴" : "리버"} 보드
        </span>
      )}
      <div className="flex items-center gap-2">
        {flopCards.map((c, i) => (
          <BoardCard key={i} card={c} />
        ))}
        {turnCard && (
          <>
            <span className="text-slate-600 text-lg">·</span>
            <BoardCard card={turnCard} isNew={street === "turn"} />
          </>
        )}
        {riverCard && (
          <>
            <span className="text-slate-600 text-lg">·</span>
            <BoardCard card={riverCard} isNew={street === "river"} />
          </>
        )}
      </div>
    </div>
  );
}
