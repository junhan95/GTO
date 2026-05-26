"use client";

import { useRef, useState } from "react";

const ZONES = [
  { pctMin: 0,  bb: "2bb",   label: "1/3 Pot",        size: "raise_1_3",  track: "bg-blue-500",    badge: "bg-blue-900/40 border-blue-600 text-blue-300"  },
  { pctMin: 20, bb: "2.5bb", label: "1/2 Pot",         size: "raise_1_2",  track: "bg-sky-500",     badge: "bg-sky-900/40 border-sky-600 text-sky-300"     },
  { pctMin: 37, bb: "3bb",   label: "2/3 Pot (표준)",  size: "raise_2_3",  track: "bg-emerald-500", badge: "bg-emerald-900/40 border-emerald-600 text-emerald-300" },
  { pctMin: 58, bb: "4bb+",  label: "Pot Bet",         size: "raise_pot",  track: "bg-amber-500",   badge: "bg-amber-900/40 border-amber-600 text-amber-300" },
  { pctMin: 80, bb: "올인",  label: "All-in 💥",       size: "raise_allin", track: "bg-rose-500",   badge: "bg-rose-950/60 border-rose-700 text-rose-400"   },
] as const;

const ZONE_PCT_WIDTHS = ZONES.map((z, i) =>
  (i < ZONES.length - 1 ? ZONES[i + 1].pctMin : 100) - z.pctMin
);

type ZoneSize = (typeof ZONES)[number]["size"];

function getZone(pct: number) {
  return [...ZONES].reverse().find(z => pct >= z.pctMin) ?? ZONES[0];
}

interface RaiseSizingSliderProps {
  isThreeBet: boolean;
  onConfirm: (action: "raise" | "threebet", size: ZoneSize) => void;
  onCancel: () => void;
}

export function RaiseSizingSlider({ isThreeBet, onConfirm, onCancel }: RaiseSizingSliderProps) {
  const [pct, setPct] = useState(45); // default: 2/3 Pot zone
  const trackRef = useRef<HTMLDivElement>(null);

  const zone = getZone(pct);
  const isAllin = zone.size === "raise_allin";

  const moveTo = (clientX: number) => {
    if (!trackRef.current) return;
    const { left, width } = trackRef.current.getBoundingClientRect();
    setPct(Math.max(0, Math.min(99.9, ((clientX - left) / width) * 100)));
  };

  const onMouseDown = (e: React.MouseEvent) => {
    moveTo(e.clientX);
    const move = (e: MouseEvent) => moveTo(e.clientX);
    const up = () => { window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up); };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const onTouchStart = (e: React.TouchEvent) => {
    moveTo(e.touches[0].clientX);
    const move = (e: TouchEvent) => moveTo(e.touches[0].clientX);
    const end = () => { window.removeEventListener("touchmove", move); window.removeEventListener("touchend", end); };
    window.addEventListener("touchmove", move, { passive: true });
    window.addEventListener("touchend", end);
  };

  return (
    <div className="flex flex-col items-center gap-5 w-full bg-slate-900/70 p-5 rounded-2xl border border-slate-800 backdrop-blur-sm animate-in fade-in zoom-in-95 duration-200">
      {/* Title */}
      <div className="text-center">
        <p className="text-white text-sm font-black">레이즈 크기 선택</p>
        <p className="text-[10px] text-slate-500 mt-0.5">드래그하여 베팅 사이즈를 조절하세요</p>
      </div>

      {/* Current value badge */}
      <div className={`px-5 py-2.5 rounded-xl border transition-all duration-150 flex items-center gap-2.5 ${zone.badge}`}>
        <span className="text-2xl font-black leading-none">{zone.bb}</span>
        <div className="flex flex-col leading-tight">
          <span className="text-xs font-bold opacity-80">{zone.label}</span>
          {isThreeBet && !isAllin && (
            <span className="text-[10px] opacity-50">3bet 사이즈</span>
          )}
        </div>
      </div>

      {/* Track */}
      <div className="w-full select-none px-1">
        <div
          ref={trackRef}
          className="relative h-12 flex items-center cursor-grab active:cursor-grabbing"
          onMouseDown={onMouseDown}
          onTouchStart={onTouchStart}
        >
          {/* Zone color segments (background) */}
          <div className="absolute w-full h-3 rounded-full overflow-hidden flex">
            {ZONES.map((z, i) => (
              <div
                key={z.size}
                className={`h-full ${z.track} opacity-20`}
                style={{ width: `${ZONE_PCT_WIDTHS[i]}%` }}
              />
            ))}
          </div>

          {/* Active fill */}
          <div
            className={`absolute h-3 rounded-full transition-colors duration-100 ${zone.track}`}
            style={{ width: `${pct}%`, minWidth: "8px" }}
          />

          {/* Zone boundary ticks */}
          {ZONES.slice(1).map(z => (
            <div
              key={z.size}
              className="absolute w-0.5 h-5 bg-slate-700 rounded-full"
              style={{ left: `${z.pctMin}%`, transform: "translateX(-50%)" }}
            />
          ))}

          {/* Thumb */}
          <div
            className={`absolute w-8 h-8 rounded-full border-[3px] border-white shadow-xl flex items-center justify-center transition-transform duration-75 hover:scale-110 ${zone.track}`}
            style={{ left: `${pct}%`, transform: "translateX(-50%)" }}
          >
            <div className="w-1.5 h-4 rounded-full bg-white/40" />
          </div>
        </div>

        {/* Zone labels below track */}
        <div className="flex w-full mt-1">
          {ZONES.map((z, i) => {
            const isActive = zone.size === z.size;
            return (
              <div
                key={z.size}
                className={`flex flex-col items-center text-center transition-all duration-150 ${
                  isActive ? "opacity-100 scale-105" : "opacity-35"
                }`}
                style={{ width: `${ZONE_PCT_WIDTHS[i]}%` }}
              >
                <span className={`text-[10px] font-bold leading-tight ${isActive ? zone.badge.split(" ").find(c => c.startsWith("text-")) ?? "text-white" : "text-slate-500"}`}>
                  {z.bb}
                </span>
                <span className="text-[8px] text-slate-600 leading-tight mt-0.5 hidden sm:block">{z.label.replace(" 💥", "")}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Confirm button */}
      <button
        onClick={() => onConfirm(isThreeBet ? "threebet" : "raise", zone.size)}
        className={`w-full py-3.5 font-black text-sm rounded-xl transition-all active:scale-95 shadow-lg border ${
          isAllin
            ? "bg-rose-950/60 hover:bg-rose-900/70 text-rose-300 border-rose-800/70 shadow-rose-950/40"
            : "bg-emerald-700 hover:bg-emerald-600 text-white border-emerald-600/60 shadow-emerald-950/50"
        }`}
      >
        {isAllin ? "💥 All-in 올인" : `레이즈 ${zone.bb} 확인`}
      </button>

      <button
        onClick={onCancel}
        className="text-xs text-slate-500 hover:text-slate-400 font-semibold transition-colors"
      >
        ← 메인 메뉴로 돌아가기
      </button>
    </div>
  );
}
