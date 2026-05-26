"use client";

import { useState } from "react";
import { Action } from "@/lib/gto/evaluator";

interface PostFlopActionPanelProps {
  onAction: (action: Action, size?: string) => void;
  facingBetLabel?: string; // e.g. "1/2 팟" — if set, show Fold/Call/Raise mode
  isOpponentAllin?: boolean; // if true, show Fold/Call only (no raise)
}

const BET_SIZES = [
  { id: "bet_33",  label: "1/3 팟", sub: "소형 베팅" },
  { id: "bet_50",  label: "1/2 팟", sub: "중형 베팅" },
  { id: "bet_67",  label: "2/3 팟", sub: "표준 베팅" },
  { id: "bet_100", label: "풀팟",   sub: "대형 베팅" },
];

const RAISE_SIZES = [
  { id: "raise_min", label: "최소 레이즈", sub: "2x (Minraise)" },
  { id: "raise_std", label: "표준 레이즈", sub: "3x 레이즈" },
  { id: "raise_pot", label: "팟 레이즈",   sub: "최대 레이즈" },
];

export function PostFlopActionPanel({ onAction, facingBetLabel, isOpponentAllin }: PostFlopActionPanelProps) {
  const [subMenu, setSubMenu] = useState<"none" | "bet_sizes" | "raise_sizes">("none");

  // ── Facing All-in: Fold / Call only ──────────────────────────────────────────
  if (isOpponentAllin) {
    return (
      <div className="flex flex-col gap-3 w-full max-w-sm">
        <div className="text-center px-3 py-2 bg-rose-950/60 border border-rose-700/50 rounded-xl">
          <span className="text-rose-400 font-bold text-sm">상대방 올인 (ALL IN)</span>
          <span className="text-slate-400 text-xs"> — 어떻게 대응하시겠습니까?</span>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => onAction("fold")}
            className="flex flex-col items-center gap-1 py-5 rounded-2xl border border-red-600/40 bg-red-900/30 text-white hover:bg-red-800/40 active:scale-95 transition-all"
          >
            <span className="text-2xl">✕</span>
            <span className="font-bold text-red-300 text-sm">폴드</span>
          </button>
          <button
            onClick={() => onAction("call")}
            className="flex flex-col items-center gap-1 py-5 rounded-2xl border border-blue-600/40 bg-blue-900/30 text-white hover:bg-blue-800/40 active:scale-95 transition-all"
          >
            <span className="text-2xl">→</span>
            <span className="font-bold text-blue-300 text-sm">콜 (올인)</span>
          </button>
        </div>
      </div>
    );
  }

  // ── Facing Bet: Fold / Call / Raise ──────────────────────────────────────────
  if (facingBetLabel) {
    if (subMenu === "raise_sizes") {
      return (
        <div className="flex flex-col gap-3 w-full max-w-sm">
          <p className="text-slate-400 text-sm text-center">레이즈 크기를 선택하세요</p>
          <div className="grid grid-cols-3 gap-2">
            {RAISE_SIZES.map(({ id, label, sub }) => (
              <button
                key={id}
                onClick={() => onAction("raise", id)}
                className="flex flex-col items-center gap-0.5 py-4 rounded-2xl border border-amber-600/50 bg-amber-900/30 text-white hover:bg-amber-800/40 active:scale-95 transition-all"
              >
                <span className="text-sm font-bold text-amber-300">{label}</span>
                <span className="text-xs text-slate-400">{sub}</span>
              </button>
            ))}
          </div>
          <button
            onClick={() => setSubMenu("none")}
            className="text-slate-500 text-xs text-center hover:text-slate-300 transition-colors py-1"
          >
            ← 돌아가기
          </button>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-3 w-full max-w-sm">
        <div className="text-center px-3 py-2 bg-slate-800/60 border border-amber-700/40 rounded-xl">
          <span className="text-slate-400 text-xs">상대방 </span>
          <span className="text-amber-300 font-bold text-sm">{facingBetLabel}</span>
          <span className="text-slate-400 text-xs"> 베팅 — 어떻게 대응하시겠습니까?</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <button
            onClick={() => onAction("fold")}
            className="flex flex-col items-center gap-1 py-5 rounded-2xl border border-red-600/40 bg-red-900/30 text-white hover:bg-red-800/40 active:scale-95 transition-all"
          >
            <span className="text-2xl">✕</span>
            <span className="font-bold text-red-300 text-sm">폴드</span>
          </button>
          <button
            onClick={() => onAction("call")}
            className="flex flex-col items-center gap-1 py-5 rounded-2xl border border-blue-600/40 bg-blue-900/30 text-white hover:bg-blue-800/40 active:scale-95 transition-all"
          >
            <span className="text-2xl">→</span>
            <span className="font-bold text-blue-300 text-sm">콜</span>
          </button>
          <button
            onClick={() => setSubMenu("raise_sizes")}
            className="flex flex-col items-center gap-1 py-5 rounded-2xl border border-amber-600/40 bg-amber-900/30 text-white hover:bg-amber-800/40 active:scale-95 transition-all"
          >
            <span className="text-2xl">↑</span>
            <span className="font-bold text-amber-300 text-sm">레이즈</span>
          </button>
        </div>
      </div>
    );
  }

  // ── Initiative: Check / Bet ───────────────────────────────────────────────────
  if (subMenu === "bet_sizes") {
    return (
      <div className="flex flex-col gap-3 w-full max-w-sm">
        <p className="text-slate-400 text-sm text-center">베팅 크기를 선택하세요</p>
        <div className="grid grid-cols-2 gap-2">
          {BET_SIZES.map(({ id, label, sub }) => (
            <button
              key={id}
              onClick={() => onAction("bet", id)}
              className="flex flex-col items-center gap-0.5 py-4 rounded-2xl border border-emerald-600/50 bg-emerald-900/30 text-white hover:bg-emerald-800/40 active:scale-95 transition-all"
            >
              <span className="text-base font-bold text-emerald-300">{label}</span>
              <span className="text-xs text-slate-400">{sub}</span>
            </button>
          ))}
        </div>
        <button
          onClick={() => setSubMenu("none")}
          className="text-slate-500 text-xs text-center hover:text-slate-300 transition-colors py-1"
        >
          ← 돌아가기
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 w-full max-w-sm">
      <p className="text-slate-400 text-sm text-center">액션을 선택하세요</p>
      <div className="grid grid-cols-2 gap-3">
        <button
          onClick={() => onAction("check")}
          className="flex flex-col items-center gap-1 py-5 rounded-2xl border border-blue-600/40 bg-blue-900/30 text-white hover:bg-blue-800/40 active:scale-95 transition-all"
        >
          <span className="text-2xl">✋</span>
          <span className="font-bold text-blue-300">체크</span>
        </button>
        <button
          onClick={() => setSubMenu("bet_sizes")}
          className="flex flex-col items-center gap-1 py-5 rounded-2xl border border-emerald-600/40 bg-emerald-900/30 text-white hover:bg-emerald-800/40 active:scale-95 transition-all"
        >
          <span className="text-2xl">💰</span>
          <span className="font-bold text-emerald-300">베팅</span>
        </button>
      </div>
    </div>
  );
}
