"use client";

const RANKS = ["A", "K", "Q", "J", "T", "9", "8", "7", "6", "5", "4", "3", "2"];

interface RangeData {
  [hand: string]: { open?: number; fold?: number; threebet?: number; call?: number };
}

interface RangeGridProps {
  rangeData: RangeData;
  highlightHand?: string;
  title?: string;
}

function getHandKey(rank1: string, rank2: string, i: number, j: number): string {
  if (i === j) return `${rank1}${rank2}`;
  if (i < j) return `${rank1}${rank2}s`;
  return `${rank1}${rank2}o`;
}

function getActionFrequency(data: RangeData, hand: string): number {
  const handData = data[hand];
  if (!handData) return 0;
  return handData.open ?? handData.threebet ?? 0;
}

function getCellColor(freq: number, isHighlighted: boolean): string {
  if (isHighlighted) return "bg-yellow-400 text-slate-900";
  if (freq === 0) return "bg-slate-800 text-slate-600";
  if (freq >= 0.9) return "bg-emerald-600 text-white";
  if (freq >= 0.6) return "bg-emerald-700/80 text-emerald-100";
  if (freq >= 0.3) return "bg-emerald-900/80 text-emerald-300";
  return "bg-emerald-950/60 text-emerald-500";
}

export function RangeGrid({ rangeData, highlightHand, title }: RangeGridProps) {
  return (
    <div className="flex flex-col gap-2">
      {title && (
        <h3 className="text-sm font-semibold text-slate-300">{title}</h3>
      )}
      <div className="overflow-x-auto">
        <div className="inline-grid gap-0.5" style={{ gridTemplateColumns: `repeat(13, minmax(0, 1fr))` }}>
          {RANKS.map((rank1, i) =>
            RANKS.map((rank2, j) => {
              const hand = getHandKey(rank1, rank2, i, j);
              const freq = getActionFrequency(rangeData, hand);
              const isHighlighted = hand === highlightHand;

              return (
                <div
                  key={hand}
                  title={`${hand}: ${Math.round(freq * 100)}%`}
                  className={`w-6 h-6 text-[9px] flex items-center justify-center rounded-sm font-mono cursor-default transition-all ${getCellColor(freq, isHighlighted)}`}
                >
                  {hand.length <= 3 ? hand.slice(0, 2) : hand.slice(0, 2)}
                </div>
              );
            })
          )}
        </div>
      </div>
      {/* Legend */}
      <div className="flex gap-3 text-xs text-slate-400">
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 rounded-sm bg-emerald-600" />
          <span>90-100%</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 rounded-sm bg-emerald-700/80" />
          <span>60-90%</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 rounded-sm bg-emerald-900/80" />
          <span>30-60%</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 rounded-sm bg-emerald-950/60" />
          <span>1-30%</span>
        </div>
        <div className="flex items-center gap-1">
          <div className="w-3 h-3 rounded-sm bg-slate-800" />
          <span>폴드</span>
        </div>
      </div>
    </div>
  );
}
