"use client";

import { useState, useCallback, useMemo } from "react";
import Link from "next/link";
import rfiRanges from "@/data/ranges/rfi.json";

// ─── Types ────────────────────────────────────────────────────────────────────

type Position = "UTG" | "HJ" | "CO" | "BTN" | "SB" | "BB";
type StackDepth = "25bb" | "50bb" | "100bb";
type QuizMode = "open_or_fold" | "frequency";

interface QuizQuestion {
  position: Position;
  stackDepth: StackDepth;
  hand: string;
  openFreq: number;
}

interface RoundResult {
  hand: string;
  position: Position;
  stackDepth: StackDepth;
  openFreq: number;
  userAnswer: "open" | "fold";
  isCorrect: boolean;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const POSITIONS: Position[] = ["UTG", "HJ", "CO", "BTN", "SB", "BB"];

const POSITION_DESC: Record<Position, string> = {
  UTG: "언더 더 건 (가장 얼리)",
  HJ: "하이잭",
  CO: "컷오프",
  BTN: "버튼 (딜러)",
  SB: "스몰 블라인드",
  BB: "빅 블라인드",
};

const STACK_OPTIONS: StackDepth[] = ["25bb", "50bb", "100bb"];

const RANK_ORDER = ["A", "K", "Q", "J", "T", "9", "8", "7", "6", "5", "4", "3", "2"];

// ─── Helpers ─────────────────────────────────────────────────────────────────

type RfiPositions = Record<string, Record<string, Record<string, { open?: number; fold?: number }>>>;
const RFI_DATA = rfiRanges.positions as unknown as RfiPositions;

function getAllHands(): string[] {
  const hands: string[] = [];
  for (let i = 0; i < RANK_ORDER.length; i++) {
    for (let j = 0; j < RANK_ORDER.length; j++) {
      if (i === j) hands.push(RANK_ORDER[i] + RANK_ORDER[j]);       // pocket pair
      else if (i < j) hands.push(RANK_ORDER[i] + RANK_ORDER[j] + "s"); // suited
      else              hands.push(RANK_ORDER[j] + RANK_ORDER[i] + "o"); // offsuit
    }
  }
  return hands;
}

const ALL_HANDS = getAllHands(); // 169 combos

function getOpenFreq(position: Position, stackDepth: StackDepth, hand: string): number {
  return RFI_DATA[position]?.[stackDepth]?.[hand]?.open ?? 0;
}

function randomItem<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function buildQuestion(position: Position, stackDepth: StackDepth): QuizQuestion {
  const hand = randomItem(ALL_HANDS);
  const openFreq = getOpenFreq(position, stackDepth, hand);
  return { position, stackDepth, hand, openFreq };
}

// Hand cell colors matching RangeGrid style
function handCellColor(freq: number): string {
  if (freq >= 0.9) return "bg-emerald-500 text-white";
  if (freq >= 0.6) return "bg-emerald-700 text-white";
  if (freq >= 0.3) return "bg-amber-600 text-white";
  if (freq >  0)   return "bg-rose-700 text-white";
  return "bg-slate-700 text-slate-400";
}

function gradeIcon(isCorrect: boolean) {
  return isCorrect ? "✅" : "❌";
}

// ─── Hand Display ─────────────────────────────────────────────────────────────

function HandDisplay({ hand }: { hand: string }) {
  const isPair = hand.length === 2;
  const isSuited = hand.endsWith("s");
  const isOffsuit = hand.endsWith("o");

  return (
    <div className="flex flex-col items-center gap-1">
      <div className="flex items-center gap-2">
        <span className="text-5xl font-black font-mono text-white tracking-tight">{hand}</span>
      </div>
      <span className="text-xs text-slate-400 font-medium">
        {isPair ? "포켓 페어" : isSuited ? "수티드 (같은 무늬)" : isOffsuit ? "오프수트 (다른 무늬)" : ""}
      </span>
    </div>
  );
}

// ─── Mini Range Preview ───────────────────────────────────────────────────────

function MiniRangeGrid({ position, stackDepth, highlightHand }: { position: Position; stackDepth: StackDepth; highlightHand: string }) {
  return (
    <div className="flex flex-col gap-0.5 w-full max-w-xs mx-auto">
      <div className="grid" style={{ gridTemplateColumns: `repeat(${RANK_ORDER.length}, 1fr)`, gap: "1px" }}>
        {RANK_ORDER.map((r1) =>
          RANK_ORDER.map((r2) => {
            let hand: string;
            if (r1 === r2) hand = r1 + r2;
            else if (RANK_ORDER.indexOf(r1) < RANK_ORDER.indexOf(r2)) hand = r1 + r2 + "s";
            else hand = r2 + r1 + "o";
            const freq = getOpenFreq(position, stackDepth, hand);
            const isHL = hand === highlightHand;
            return (
              <div
                key={`${r1}${r2}`}
                className={`aspect-square flex items-center justify-center text-[5px] font-bold rounded-[1px] transition-all ${
                  isHL
                    ? "ring-2 ring-yellow-400 ring-offset-0 z-10 scale-110 " + handCellColor(freq)
                    : handCellColor(freq)
                }`}
                title={`${hand}: ${Math.round(freq * 100)}%`}
              />
            );
          })
        )}
      </div>
      <div className="flex gap-3 justify-center mt-1 flex-wrap">
        {[["bg-emerald-500", "오픈 ≥90%"], ["bg-emerald-700", "오픈 60-89%"], ["bg-amber-600", "혼합 30-59%"], ["bg-rose-700", "혼합 1-29%"], ["bg-slate-700", "폴드"]].map(([cls, label]) => (
          <span key={label} className="flex items-center gap-1 text-[9px] text-slate-400">
            <span className={`inline-block w-2.5 h-2.5 rounded-sm ${cls}`} />
            {label}
          </span>
        ))}
      </div>
    </div>
  );
}

// ─── Main Component ──────────────────────────────────────────────────────────

export default function RangePracticePage() {
  const [position, setPosition]     = useState<Position>("BTN");
  const [stackDepth, setStackDepth] = useState<StackDepth>("100bb");
  const [mode]                      = useState<QuizMode>("open_or_fold");
  const [started, setStarted]       = useState(false);

  const [question, setQuestion]     = useState<QuizQuestion | null>(null);
  const [answered, setAnswered]     = useState(false);
  const [history, setHistory]       = useState<RoundResult[]>([]);
  const [showRange, setShowRange]   = useState(false);

  const stats = useMemo(() => {
    if (history.length === 0) return null;
    const correct = history.filter(r => r.isCorrect).length;
    return { total: history.length, correct, accuracy: Math.round((correct / history.length) * 100) };
  }, [history]);

  const start = useCallback(() => {
    setQuestion(buildQuestion(position, stackDepth));
    setAnswered(false);
    setHistory([]);
    setShowRange(false);
    setStarted(true);
  }, [position, stackDepth]);

  const handleAnswer = useCallback((answer: "open" | "fold") => {
    if (!question || answered) return;
    const threshold = 0.5;
    const gtoChoice: "open" | "fold" = question.openFreq >= threshold ? "open" : "fold";
    const isCorrect = answer === gtoChoice;
    setHistory(prev => [...prev, {
      hand: question.hand,
      position: question.position,
      stackDepth: question.stackDepth,
      openFreq: question.openFreq,
      userAnswer: answer,
      isCorrect,
    }]);
    setAnswered(true);
  }, [question, answered]);

  const next = useCallback(() => {
    setQuestion(buildQuestion(position, stackDepth));
    setAnswered(false);
    setShowRange(false);
  }, [position, stackDepth]);

  const currentResult = answered && history.length > 0 ? history[history.length - 1] : null;

  // ── Setup screen ───────────────────────────────────────────────────────────
  if (!started) {
    return (
      <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
        <header className="border-b border-slate-800 px-6 py-3 bg-slate-900/40 backdrop-blur-sm">
          <div className="max-w-2xl mx-auto flex items-center gap-4">
            <Link href="/level" className="text-slate-400 hover:text-white transition-colors text-sm">← 모드 선택</Link>
            <span className="text-slate-700">|</span>
            <span className="font-bold text-white">레인지 드릴</span>
          </div>
        </header>

        <main className="flex-1 flex flex-col items-center justify-center p-6 gap-8">
          <div className="w-full max-w-sm flex flex-col gap-6">
            <div className="text-center flex flex-col gap-2">
              <span className="text-4xl">🎯</span>
              <h1 className="text-2xl font-black text-white">레인지 드릴</h1>
              <p className="text-sm text-slate-400 leading-relaxed">
                제시된 핸드를 GTO RFI 레인지 기준으로 오픈할지 폴드할지 판단합니다.
                빠른 핸드 인식 훈련으로 레인지 직관을 키우세요.
              </p>
            </div>

            {/* Position */}
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold text-slate-300">포지션</span>
              <div className="grid grid-cols-3 gap-2">
                {POSITIONS.map(p => (
                  <button
                    key={p}
                    onClick={() => setPosition(p)}
                    className={`py-2.5 rounded-xl border text-sm font-bold transition-all active:scale-95 ${
                      position === p
                        ? "bg-emerald-600 border-emerald-500 text-white"
                        : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-slate-500">{POSITION_DESC[position]}</p>
            </div>

            {/* Stack */}
            <div className="flex flex-col gap-2">
              <span className="text-sm font-semibold text-slate-300">스택 사이즈</span>
              <div className="grid grid-cols-3 gap-2">
                {STACK_OPTIONS.map(s => (
                  <button
                    key={s}
                    onClick={() => setStackDepth(s)}
                    className={`py-2.5 rounded-xl border text-sm font-bold transition-all active:scale-95 ${
                      stackDepth === s
                        ? "bg-amber-600 border-amber-500 text-white"
                        : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>

            <button
              onClick={start}
              className="w-full py-4 bg-emerald-600 hover:bg-emerald-500 text-white font-black text-base rounded-2xl transition-all active:scale-95 shadow-lg shadow-emerald-950/60"
            >
              드릴 시작 →
            </button>
          </div>
        </main>
      </div>
    );
  }

  // ── Quiz screen ────────────────────────────────────────────────────────────
  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800 px-6 py-3 bg-slate-900/40 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <button
              onClick={() => { setStarted(false); setHistory([]); }}
              className="text-slate-400 hover:text-white transition-colors text-sm"
            >
              ← 설정
            </button>
            <span className="text-slate-700">|</span>
            <span className="text-sm text-slate-300 font-medium">
              {position} · {stackDepth}
            </span>
          </div>
          {stats && (
            <div className="flex gap-4 text-sm">
              <div className="flex flex-col items-center">
                <span className="text-slate-500 text-xs">문제</span>
                <span className="text-white font-mono font-bold">{stats.total}</span>
              </div>
              <div className="flex flex-col items-center">
                <span className="text-slate-500 text-xs">정확도</span>
                <span className={`font-mono font-bold ${stats.accuracy >= 75 ? "text-emerald-400" : stats.accuracy >= 55 ? "text-amber-400" : "text-red-400"}`}>
                  {stats.accuracy}%
                </span>
              </div>
            </div>
          )}
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center px-6 py-8 gap-6 max-w-lg mx-auto w-full">

        {/* Question card */}
        {question && (
          <>
            <div className="w-full bg-slate-900/60 border border-slate-800 rounded-2xl p-6 flex flex-col items-center gap-5">
              <p className="text-xs text-slate-500 font-semibold uppercase tracking-wider">
                {position} 포지션 · {stackDepth} · RFI 상황
              </p>
              <HandDisplay hand={question.hand} />

              {!answered ? (
                <div className="flex flex-col gap-3 w-full mt-2">
                  <p className="text-sm text-center text-slate-400">이 핸드를 어떻게 플레이하겠습니까?</p>
                  <div className="grid grid-cols-2 gap-3">
                    <button
                      onClick={() => handleAnswer("open")}
                      className="py-4 bg-emerald-700 hover:bg-emerald-600 border border-emerald-600/50 text-white font-black text-base rounded-xl transition-all active:scale-95 flex flex-col items-center gap-1"
                    >
                      <span className="text-xl">↑</span>
                      <span>오픈 레이즈</span>
                    </button>
                    <button
                      onClick={() => handleAnswer("fold")}
                      className="py-4 bg-rose-900/60 hover:bg-rose-800/80 border border-rose-700/50 text-white font-black text-base rounded-xl transition-all active:scale-95 flex flex-col items-center gap-1"
                    >
                      <span className="text-xl">✕</span>
                      <span>폴드</span>
                    </button>
                  </div>
                </div>
              ) : currentResult && (
                <div className={`w-full rounded-xl border p-4 flex flex-col gap-3 ${
                  currentResult.isCorrect
                    ? "bg-emerald-900/25 border-emerald-700/60"
                    : "bg-rose-900/25 border-rose-700/60"
                }`}>
                  <div className="flex items-center gap-2">
                    <span className="text-2xl">{gradeIcon(currentResult.isCorrect)}</span>
                    <div>
                      <p className={`font-black text-base ${currentResult.isCorrect ? "text-emerald-400" : "text-rose-400"}`}>
                        {currentResult.isCorrect ? "정답!" : "오답!"}
                      </p>
                      <p className="text-xs text-slate-400">
                        GTO 오픈 빈도:{" "}
                        <span className={`font-mono font-bold ${
                          currentResult.openFreq >= 0.9 ? "text-emerald-400" :
                          currentResult.openFreq >= 0.5 ? "text-amber-400" : "text-rose-400"
                        }`}>{Math.round(currentResult.openFreq * 100)}%</span>
                        {" · "}
                        <span className="text-slate-300">
                          {currentResult.openFreq >= 0.9 ? "항상 오픈" :
                           currentResult.openFreq >= 0.5 ? "오픈 우선" :
                           currentResult.openFreq > 0   ? "혼합 (주로 폴드)" : "항상 폴드"}
                        </span>
                      </p>
                    </div>
                  </div>

                  {/* Toggle range preview */}
                  <button
                    onClick={() => setShowRange(v => !v)}
                    className="text-xs font-semibold text-slate-400 hover:text-white flex items-center gap-1 transition-colors self-start"
                  >
                    <span>{showRange ? "▲" : "▼"}</span>
                    {showRange ? "레인지 닫기" : "전체 레인지 보기"}
                  </button>

                  {showRange && (
                    <div className="mt-1 animate-in fade-in duration-200">
                      <MiniRangeGrid position={position} stackDepth={stackDepth} highlightHand={question.hand} />
                    </div>
                  )}
                </div>
              )}
            </div>

            {answered && (
              <button
                onClick={next}
                className="w-full py-4 bg-slate-700 hover:bg-slate-600 text-white font-black text-base rounded-2xl transition-all active:scale-95"
              >
                다음 핸드 →
              </button>
            )}
          </>
        )}

        {/* History (last 10) */}
        {history.length > 0 && (
          <div className="w-full flex flex-col gap-2">
            <p className="text-xs text-slate-500 font-semibold uppercase tracking-wider">최근 기록</p>
            <div className="flex flex-wrap gap-2">
              {[...history].reverse().slice(0, 20).map((r, i) => (
                <div
                  key={i}
                  title={`${r.hand} @ ${r.position} ${r.stackDepth}: GTO ${Math.round(r.openFreq * 100)}%`}
                  className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold border ${
                    r.isCorrect
                      ? "bg-emerald-950/50 border-emerald-800/60 text-emerald-400"
                      : "bg-rose-950/50 border-rose-800/60 text-rose-400"
                  }`}
                >
                  {r.hand}
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
