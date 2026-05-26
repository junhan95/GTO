"use client";

import { useState, useMemo, useEffect, useCallback } from "react";
import Link from "next/link";
import type { SavedHandRecord, ReplayStep, SerializedCard } from "@/lib/replay";
import { HAND_HISTORY_KEY } from "@/lib/replay";

// ─── Card display ─────────────────────────────────────────────────────────────

const SUIT_SYMBOLS: Record<string, string> = {
  spades: "♠", hearts: "♥", diamonds: "♦", clubs: "♣",
};
const SUIT_COLORS: Record<string, string> = {
  spades: "text-slate-900", hearts: "text-red-600",
  diamonds: "text-red-600", clubs: "text-slate-900",
};

function CardFace({ card, small }: { card: SerializedCard; small?: boolean }) {
  const sym = SUIT_SYMBOLS[card.suit] ?? card.suit;
  const col = SUIT_COLORS[card.suit] ?? "text-slate-900";
  const sz = small ? "w-9 h-13" : "w-12 h-16";
  return (
    <div className={`${sz} rounded bg-white border border-slate-200 shadow-sm flex flex-col px-0.5 py-0.5 select-none overflow-hidden`} style={{ minWidth: small ? 36 : 48, minHeight: small ? 52 : 64 }}>
      <div className={`font-black leading-none ${col} flex items-center gap-px`}>
        <span className="text-slate-900 text-[9px]">{card.rank}</span>
        <span className={`text-[7px] ${col}`}>{sym}</span>
      </div>
      <div className={`flex-1 flex items-center justify-center ${col} ${small ? "text-sm" : "text-xl"}`}>{sym}</div>
      <div className={`font-black leading-none rotate-180 ${col} flex items-center gap-px`}>
        <span className="text-slate-900 text-[9px]">{card.rank}</span>
        <span className={`text-[7px] ${col}`}>{sym}</span>
      </div>
    </div>
  );
}

function CardBack({ small }: { small?: boolean }) {
  return (
    <div
      className="rounded bg-gradient-to-br from-blue-800 to-blue-950 border border-blue-700 shadow-sm flex items-center justify-center"
      style={{ width: small ? 36 : 48, height: small ? 52 : 64 }}
    >
      <span className="text-blue-500 text-[8px] font-bold">★</span>
    </div>
  );
}

// ─── Utilities ────────────────────────────────────────────────────────────────

const STREET_KO: Record<string, string> = {
  preflop: "프리플랍", flop: "플랍", turn: "턴", river: "리버", showdown: "쇼다운",
};

function getStreetsInHand(steps: ReplayStep[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const s of steps) {
    if (!seen.has(s.street)) { seen.add(s.street); result.push(s.street); }
  }
  return result;
}

function firstStepIdxOfStreet(steps: ReplayStep[], street: string): number {
  return steps.findIndex(s => s.street === street);
}

function getPositionColor(pos: string): string {
  const p = pos.toUpperCase();
  if (p === "UTG" || p === "UTG1" || p === "UTG2") return "text-orange-400";
  if (p === "HJ" || p === "LJ") return "text-amber-300";
  if (p === "CO" || p === "BTN") return "text-emerald-400";
  if (p === "SB" || p === "BB") return "text-sky-400";
  return "text-slate-300";
}

function lastActionColor(action: string): string {
  if (action.startsWith("raise") || action === "3bet") return "text-emerald-400";
  if (action === "fold") return "text-red-400";
  if (action.startsWith("call") || action === "check") return "text-blue-400";
  if (action === "SB" || action === "BB") return "text-amber-400";
  if (action === "showdown") return "text-yellow-300";
  return "text-slate-500";
}

// ─── Oval seat layout ─────────────────────────────────────────────────────────

function seatPositions(n: number) {
  return Array.from({ length: n }, (_, i) => {
    const angle = ((-90 + (i * 360) / n) * Math.PI) / 180;
    return { x: 50 + 60 * Math.cos(angle), y: 50 + 52 * Math.sin(angle) };
  });
}

// ─── Table viewer ─────────────────────────────────────────────────────────────

function ReplayTable({ step, showAllCards }: { step: ReplayStep; showAllCards: boolean }) {
  const positions = seatPositions(step.players.length);

  return (
    <div className="relative w-full" style={{ paddingBottom: "70%" }}>
      <div className="absolute inset-0">
        {/* Felt */}
        <div className="absolute inset-[9%] rounded-[50%] bg-emerald-900 border-[3px] border-emerald-700/60 shadow-inner flex flex-col items-center justify-center gap-1.5">
          {/* Community cards */}
          <div className="flex gap-1 flex-wrap justify-center">
            {step.community.map((c, i) => (
              <CardFace key={i} card={c} small />
            ))}
            {step.community.length < 5 && Array.from({ length: Math.max(0, 3 - step.community.length) }).map((_, i) => (
              <div
                key={`ph-${i}`}
                className="rounded border border-dashed border-emerald-700/50 bg-emerald-800/20"
                style={{ width: 36, height: 52 }}
              />
            ))}
          </div>
          {/* Pot label */}
          <span className="text-xs font-bold text-yellow-300 bg-black/30 px-2 py-0.5 rounded-full">
            팟 {step.pot.toFixed(1)}bb
          </span>
        </div>

        {/* Seats */}
        {step.players.map((p, i) => {
          const pos = positions[i];
          const showCards = showAllCards || p.isHero;
          return (
            <div
              key={p.id}
              className={`absolute flex flex-col items-center gap-0.5 transition-opacity ${p.folded ? "opacity-35" : ""}`}
              style={{ left: `${pos.x}%`, top: `${pos.y}%`, transform: "translate(-50%, -50%)" }}
            >
              {/* Hole cards */}
              <div className="flex gap-0.5">
                {p.holeCards ? (
                  showCards ? (
                    <>
                      <CardFace card={p.holeCards[0]} small />
                      <CardFace card={p.holeCards[1]} small />
                    </>
                  ) : (
                    <>
                      <CardBack small />
                      <CardBack small />
                    </>
                  )
                ) : (
                  <div style={{ width: 80, height: 52 }} />
                )}
              </div>
              {/* Name / Hero badge */}
              <div className={`px-1.5 py-0.5 rounded text-[9px] font-bold border leading-none ${
                p.isHero
                  ? "bg-emerald-900/70 border-emerald-500 text-emerald-300"
                  : "bg-slate-800 border-slate-600 text-slate-300"
              }`}>
                {p.isHero ? "나 ★" : `P${p.id + 1}`}
              </div>
              {/* Position + chips + action */}
              <div className="flex flex-col items-center leading-none gap-px">
                <span className={`text-[9px] font-black tracking-wider ${getPositionColor(p.position)}`}>
                  {p.position}
                </span>
                <span className="text-[9px] text-white font-bold">{p.chips.toFixed(1)}bb</span>
                {p.bet > 0 && (
                  <span className="text-[8px] text-amber-400 font-bold">+{p.bet.toFixed(1)}</span>
                )}
                {p.lastAction && p.lastAction !== "SB" && p.lastAction !== "BB" && (
                  <span className={`text-[8px] font-bold ${lastActionColor(p.lastAction)}`}>
                    {p.lastAction}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ─── Hand list card ───────────────────────────────────────────────────────────

function HandListCard({
  record,
  selected,
  onClick,
}: {
  record: SavedHandRecord;
  selected: boolean;
  onClick: () => void;
}) {
  const heroId = record.steps.find(s => s.players.some(p => p.isHero))
    ?.players.find(p => p.isHero)?.id ?? 0;
  const heroWon = record.result.some(r => r.winnerId === heroId);
  const totalPot = record.result.reduce((s, r) => s + r.amount, 0);
  const d = new Date(record.timestamp);
  const dateStr = `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
  const heroCards = record.steps[0]?.players.find(p => p.isHero)?.holeCards;

  return (
    <button
      onClick={onClick}
      className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all ${
        selected
          ? "bg-slate-700/60 border-slate-500"
          : "bg-slate-900/40 border-slate-800 hover:bg-slate-800/60 hover:border-slate-700"
      }`}
    >
      <div className="flex items-center justify-between mb-1">
        <div className="flex items-center gap-2">
          <span className={`text-[10px] font-black px-1.5 py-0.5 rounded-full border ${
            heroWon
              ? "text-emerald-400 border-emerald-800/60 bg-emerald-950/50"
              : "text-rose-400 border-rose-800/60 bg-rose-950/50"
          }`}>
            {heroWon ? "WIN" : "LOSS"}
          </span>
          <span className="text-xs text-slate-300 font-mono font-bold">#{record.handNum}</span>
          {heroCards && (
            <span className="text-[10px] font-mono text-slate-400">
              {heroCards[0].rank}{heroCards[1].rank}
            </span>
          )}
        </div>
        <span className="text-[9px] text-slate-600">{dateStr}</span>
      </div>
      <div className="flex items-center gap-2">
        <span className="text-[10px] text-slate-500">
          {record.numPlayers}인 · {record.gameType === "cash" ? "캐쉬" : "토너먼트"} · BB{record.bigBlind}
        </span>
        <span className="text-[10px] text-amber-400 font-bold ml-auto">
          팟 {totalPot.toFixed(1)}bb
        </span>
      </div>
    </button>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function HandReviewPage() {
  const [hands, setHands]         = useState<SavedHandRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stepIdx, setStepIdx]     = useState(0);
  const [showAllCards, setShowAllCards] = useState(true);
  const [mounted, setMounted]     = useState(false);

  useEffect(() => {
    setMounted(true);
    try {
      const raw = localStorage.getItem(HAND_HISTORY_KEY) ?? "[]";
      const loaded: SavedHandRecord[] = JSON.parse(raw);
      setHands(loaded);
      if (loaded.length > 0) setSelectedId(loaded[0].id);
    } catch {}
  }, []);

  const selectedHand = useMemo(
    () => hands.find(h => h.id === selectedId) ?? null,
    [hands, selectedId]
  );

  const streets = useMemo(
    () => selectedHand ? getStreetsInHand(selectedHand.steps) : [],
    [selectedHand]
  );

  const currentStep: ReplayStep | null = selectedHand?.steps[stepIdx] ?? null;

  const logSoFar = useMemo(() => {
    if (!selectedHand) return [];
    const lines: string[] = [];
    for (let i = 0; i <= stepIdx && i < selectedHand.steps.length; i++) {
      lines.push(...selectedHand.steps[i].newLogLines);
    }
    return lines;
  }, [selectedHand, stepIdx]);

  const selectHand = useCallback((id: string) => {
    setSelectedId(id);
    setStepIdx(0);
  }, []);

  const jumpToStreet = useCallback((street: string) => {
    if (!selectedHand) return;
    const idx = firstStepIdxOfStreet(selectedHand.steps, street);
    if (idx >= 0) setStepIdx(idx);
  }, [selectedHand]);

  const totalSteps = selectedHand?.steps.length ?? 0;

  const prev = useCallback(() => setStepIdx(i => Math.max(0, i - 1)), []);
  const next = useCallback(() => setStepIdx(i => Math.min(totalSteps - 1, i + 1)), [totalSteps]);

  // Keyboard navigation
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!selectedHand) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") next();
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") prev();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedHand, next, prev]);

  const clearHistory = useCallback(() => {
    if (!confirm("저장된 핸드 기록을 모두 삭제할까요?")) return;
    localStorage.removeItem(HAND_HISTORY_KEY);
    setHands([]);
    setSelectedId(null);
    setStepIdx(0);
  }, []);

  if (!mounted) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="animate-spin rounded-full h-8 w-8 border-t-2 border-emerald-500" />
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800 px-6 py-3 bg-slate-900/40 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link href="/level" className="text-slate-400 hover:text-white transition-colors text-sm">
              ← 모드 선택
            </Link>
            <span className="text-slate-700">|</span>
            <span className="font-bold text-white">핸드 복기</span>
            {hands.length > 0 && (
              <span className="text-xs text-slate-500 bg-slate-800 px-2 py-0.5 rounded-full border border-slate-700">
                {hands.length}핸드
              </span>
            )}
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/ai-game"
              className="text-xs font-bold px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white transition-all"
            >
              AI 게임 시작 →
            </Link>
            {hands.length > 0 && (
              <button
                onClick={clearHistory}
                className="text-xs text-slate-500 hover:text-rose-400 transition-colors"
              >
                기록 삭제
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row max-w-7xl mx-auto w-full px-4 py-5 gap-5">

        {/* ── Left: hand list ──────────────────────────────────────────── */}
        <div className="w-full lg:w-52 shrink-0 flex flex-col gap-2">
          <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest px-1">
            플레이 기록
          </p>

          {hands.length === 0 ? (
            <div className="flex flex-col items-center gap-4 py-12 text-center">
              <span className="text-4xl opacity-40">🃏</span>
              <div className="flex flex-col gap-1">
                <p className="text-sm font-bold text-slate-400">저장된 핸드 없음</p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  AI 가상게임을 플레이하면<br />핸드가 자동으로 저장됩니다.
                </p>
              </div>
              <Link
                href="/ai-game"
                className="text-xs font-bold text-emerald-400 hover:text-emerald-300 transition-colors px-4 py-2 rounded-lg border border-emerald-800/50 bg-emerald-950/30"
              >
                AI 게임 시작 →
              </Link>
            </div>
          ) : (
            <div className="flex flex-col gap-1.5 overflow-y-auto max-h-[60vh] lg:max-h-[80vh] pr-1">
              {hands.map(h => (
                <HandListCard
                  key={h.id}
                  record={h}
                  selected={h.id === selectedId}
                  onClick={() => selectHand(h.id)}
                />
              ))}
            </div>
          )}
        </div>

        {/* ── Right: replay viewer ─────────────────────────────────────── */}
        <div className="flex-1 flex flex-col gap-4 min-w-0">
          {!selectedHand ? (
            <div className="flex-1 flex items-center justify-center py-20">
              <div className="text-center flex flex-col items-center gap-3">
                <span className="text-5xl opacity-20">↩</span>
                <p className="text-slate-500 text-sm">왼쪽에서 복기할 핸드를 선택하세요</p>
              </div>
            </div>
          ) : (
            <>
              {/* Top bar: street tabs + meta */}
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex gap-1.5 flex-wrap">
                  {streets.map(street => (
                    <button
                      key={street}
                      onClick={() => jumpToStreet(street)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-all active:scale-95 ${
                        currentStep?.street === street
                          ? "bg-emerald-700 border-emerald-500 text-white shadow-md shadow-emerald-950/40"
                          : "bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700"
                      }`}
                    >
                      {STREET_KO[street] ?? street}
                    </button>
                  ))}
                </div>
                <div className="flex items-center gap-3">
                  {/* Show all cards toggle */}
                  <button
                    onClick={() => setShowAllCards(v => !v)}
                    className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-lg border transition-all ${
                      showAllCards
                        ? "bg-amber-700/40 border-amber-600/50 text-amber-300"
                        : "bg-slate-800 border-slate-700 text-slate-400 hover:bg-slate-700"
                    }`}
                  >
                    <span>{showAllCards ? "👁" : "🙈"}</span>
                    <span>{showAllCards ? "카드 공개" : "카드 숨김"}</span>
                  </button>
                  <span className="text-xs text-slate-500 font-mono bg-slate-900/60 px-2.5 py-1 rounded-lg border border-slate-800">
                    {stepIdx + 1} / {totalSteps}
                  </span>
                </div>
              </div>

              {/* Table */}
              {currentStep && (
                <div className="bg-slate-900/50 rounded-2xl border border-slate-800 overflow-hidden">
                  <ReplayTable step={currentStep} showAllCards={showAllCards} />
                </div>
              )}

              {/* Navigation */}
              <div className="flex flex-col gap-2 bg-slate-900/40 border border-slate-800 rounded-2xl px-4 py-3">
                <input
                  type="range"
                  min={0}
                  max={Math.max(0, totalSteps - 1)}
                  value={stepIdx}
                  onChange={e => setStepIdx(Number(e.target.value))}
                  className="w-full accent-emerald-500 cursor-pointer"
                />
                <div className="flex gap-2">
                  <button
                    onClick={() => setStepIdx(0)}
                    disabled={stepIdx === 0}
                    title="처음으로"
                    className="px-3 py-2 text-xs font-bold rounded-xl bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30 hover:bg-slate-700 transition-all active:scale-95"
                  >
                    ⏮
                  </button>
                  <button
                    onClick={prev}
                    disabled={stepIdx === 0}
                    className="flex-1 py-2 text-xs font-bold rounded-xl bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30 hover:bg-slate-700 transition-all active:scale-95"
                  >
                    ← 이전
                  </button>
                  <button
                    onClick={next}
                    disabled={stepIdx >= totalSteps - 1}
                    className="flex-1 py-2 text-xs font-bold rounded-xl bg-emerald-800/60 border border-emerald-700/50 text-emerald-200 disabled:opacity-30 hover:bg-emerald-700/60 transition-all active:scale-95"
                  >
                    다음 →
                  </button>
                  <button
                    onClick={() => setStepIdx(totalSteps - 1)}
                    disabled={stepIdx >= totalSteps - 1}
                    title="마지막으로"
                    className="px-3 py-2 text-xs font-bold rounded-xl bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30 hover:bg-slate-700 transition-all active:scale-95"
                  >
                    ⏭
                  </button>
                </div>
                <p className="text-center text-[10px] text-slate-600">키보드 ← → 로도 이동 가능</p>
              </div>

              {/* Two-column bottom panel */}
              <div className="grid md:grid-cols-2 gap-4">
                {/* Action log */}
                <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-4 flex flex-col gap-2">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">액션 로그</p>
                  <div className="flex flex-col gap-0.5 max-h-48 overflow-y-auto">
                    {logSoFar.length === 0 ? (
                      <p className="text-xs text-slate-600 italic">아직 액션 없음</p>
                    ) : (
                      logSoFar.map((line, i) => {
                        const isStreetHeader = line.startsWith("---");
                        const isHandStart    = line.startsWith("핸드 #");
                        const isLatest       = i === logSoFar.length - 1;
                        return (
                          <div
                            key={i}
                            className={`text-xs px-2 py-0.5 rounded leading-relaxed ${
                              isStreetHeader
                                ? "text-amber-400 font-bold bg-amber-950/30 border-l-2 border-amber-700/60"
                                : isHandStart
                                ? "text-slate-500 font-medium"
                                : isLatest
                                ? "text-white bg-emerald-950/30 border border-emerald-900/50"
                                : "text-slate-400"
                            }`}
                          >
                            {isStreetHeader ? line.replace(/^---/, "").replace(/---$/, "").trim() : line}
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Current state summary + result */}
                <div className="flex flex-col gap-3">
                  {/* Players at current step */}
                  {currentStep && (
                    <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-4 flex flex-col gap-2">
                      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">플레이어 현황</p>
                      <div className="flex flex-col gap-1.5">
                        {currentStep.players.map(p => (
                          <div
                            key={p.id}
                            className={`flex items-center justify-between text-xs px-2 py-1 rounded-lg ${
                              p.folded
                                ? "opacity-35 bg-slate-900/30"
                                : p.isHero
                                ? "bg-emerald-950/40 border border-emerald-900/50"
                                : "bg-slate-900/30"
                            }`}
                          >
                            <div className="flex items-center gap-2">
                              <span className={`font-black text-[9px] ${getPositionColor(p.position)}`}>
                                {p.position}
                              </span>
                              <span className="text-slate-300 font-medium">
                                {p.isHero ? "나 ★" : `P${p.id + 1}`}
                              </span>
                              {p.holeCards && (showAllCards || p.isHero) && (
                                <span className="text-[9px] font-mono text-slate-500">
                                  {p.holeCards[0].rank}{SUIT_SYMBOLS[p.holeCards[0].suit] ?? p.holeCards[0].suit}
                                  {p.holeCards[1].rank}{SUIT_SYMBOLS[p.holeCards[1].suit] ?? p.holeCards[1].suit}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2">
                              {p.lastAction && p.lastAction !== "SB" && p.lastAction !== "BB" && (
                                <span className={`text-[9px] font-bold ${lastActionColor(p.lastAction)}`}>
                                  {p.lastAction}
                                </span>
                              )}
                              <span className="font-mono font-bold text-white text-[11px]">
                                {p.chips.toFixed(1)}bb
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Final result (shown at last step) */}
                  {stepIdx === totalSteps - 1 && selectedHand.result.length > 0 && (
                    <div className="bg-slate-900/40 border border-slate-700/60 rounded-2xl p-4 flex flex-col gap-2">
                      <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">최종 결과</p>
                      {selectedHand.result.map((r, i) => {
                        const heroId = selectedHand.steps
                          .find(s => s.players.some(p => p.isHero))
                          ?.players.find(p => p.isHero)?.id ?? 0;
                        const isHeroWin = r.winnerId === heroId;
                        const winnerP = currentStep?.players.find(p => p.id === r.winnerId);
                        return (
                          <div
                            key={i}
                            className={`flex items-center justify-between text-sm px-2 py-1.5 rounded-lg ${
                              isHeroWin
                                ? "bg-emerald-950/40 border border-emerald-800/50"
                                : "bg-slate-800/30"
                            }`}
                          >
                            <div className="flex flex-col">
                              <span className={`text-xs font-bold ${isHeroWin ? "text-emerald-400" : "text-slate-400"}`}>
                                {winnerP
                                  ? winnerP.isHero ? "나 (히어로)" : `${winnerP.position} P${winnerP.id + 1}`
                                  : `P${r.winnerId + 1}`}
                                {" "}승리
                              </span>
                              <span className="text-[10px] text-slate-500">{r.handName}</span>
                            </div>
                            <span className={`font-mono font-black text-sm ${isHeroWin ? "text-emerald-400" : "text-slate-400"}`}>
                              +{r.amount.toFixed(1)}bb
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
