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
  return `${rank2}${rank1}o`; // 높은 랭크(rank2)가 항상 앞에 오도록 포맷 보정
}

function getActionFrequency(data: RangeData, hand: string): number {
  const handData = data[hand];
  if (!handData) return 0;
  return handData.open ?? handData.threebet ?? 0;
}

function getCellColor(freq: number): string {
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
      <div
        className="grid w-full gap-px"
        style={{ gridTemplateColumns: `repeat(13, 1fr)` }}
      >
        {RANKS.map((rank1, i) =>
          RANKS.map((rank2, j) => {
            const hand = getHandKey(rank1, rank2, i, j);
            const freq = getActionFrequency(rangeData, hand);
            const isHighlighted = hand === highlightHand;

            return (
              <div
                key={hand}
                title={`${hand}: ${Math.round(freq * 100)}%`}
                className={`aspect-square text-[8px] flex items-center justify-center rounded-sm font-mono cursor-default transition-all relative ${
                  getCellColor(freq)
                } ${
                  isHighlighted
                    ? "ring-2 ring-red-500 ring-offset-[1px] ring-offset-slate-950 z-10 scale-110 shadow-md shadow-red-500/50"
                    : ""
                }`}
              >
                {hand.slice(0, 2)}
                {isHighlighted && (
                  <span className="absolute -top-1.5 -right-1.5 w-2 h-2 bg-red-500 rounded-full border border-slate-950" />
                )}
              </div>
            );
          })
        )}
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
