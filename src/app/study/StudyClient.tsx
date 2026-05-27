"use client";

import { useState, useReducer, useCallback, useEffect } from "react";
import {
  Action, Difficulty, EvaluationResult, Position, Scenario,
  ScenarioOptions, StreetMode,
  evaluateDecision, generateScenario, generatePostFlopScenario,
  HERO_POSITIONS_BY_TABLE_SIZE,
} from "@/lib/gto/evaluator";
import { PokerTable } from "@/components/poker/PokerTable";
import { FeedbackPanel } from "@/components/poker/FeedbackPanel";
import { Button } from "@/components/ui/button";
import Link from "next/link";
import { getSessionToken } from "@/lib/session";
import { saveUserSession, saveUserResult, updateUserStats } from "@/lib/supabase/db";
import { RangeGrid } from "@/components/poker/RangeGrid";
import { RaiseSizingSlider } from "@/components/poker/RaiseSizingSlider";
import { PostFlopActionPanel } from "@/components/poker/PostFlopActionPanel";
import { ActionHistoryPanel } from "@/components/poker/ActionHistoryPanel";
import rfiRanges from "@/data/ranges/rfi.json";

// ─── Types ────────────────────────────────────────────────────────────────────

interface StudyClientProps {
  difficulty: Difficulty;
  initialTableSize?: number;
  initialPosition?: string;   // deeplink from dashboard
  initialStreetMode?: string; // deeplink from dashboard
}

type Phase = "question" | "feedback";
type PositionMode = "random" | "auto" | "fixed";

type PostFlopPosition = "random" | "early" | "late";

interface Settings {
  tableSize: number;
  difficulty: Difficulty;
  positionMode: PositionMode;
  fixedPosition: Position;
  stackSize: string;
  streetMode: StreetMode;
  numPlayers: 2 | 3;
  postFlopPosition: PostFlopPosition;
}

// ─── Constants ────────────────────────────────────────────────────────────────

const TABLE_SIZE_LABELS: Record<number, string> = {
  2: "1:1 (HU)", 3: "3인", 4: "4인", 5: "5인",
  6: "6인 (6-max)", 7: "7인", 8: "8인", 9: "9인 (풀링)",
};

const DIFFICULTY_CONFIG: Record<Difficulty, { label: string; color: string; active: string }> = {
  beginner:     { label: "입문자", color: "text-blue-400",   active: "bg-blue-600 border-blue-500 text-white"   },
  intermediate: { label: "중급자", color: "text-emerald-400", active: "bg-emerald-600 border-emerald-500 text-white" },
  advanced:     { label: "고급자", color: "text-amber-400",  active: "bg-amber-600 border-amber-500 text-white"  },
};

const STACK_OPTIONS = ["25bb", "50bb", "100bb"];

const MILESTONE_LESSONS: Record<number, { title: string; body: string; icon: string }> = {
  1:  {
    icon: "📌",
    title: "RFI (Raise First In) 기초",
    body: "아무도 레이즈하지 않았을 때 처음 레이즈하는 것이 RFI입니다. 레이트 포지션(CO·BTN)일수록 더 넓은 레인지로 오픈하세요.",
  },
  10: {
    icon: "📍",
    title: "포지션의 힘",
    body: "레이트 포지션(CO·BTN)은 포스트플랍에서 마지막 액션 권한을 가져 정보 우위를 점합니다. 얼리 포지션보다 약 2배 넓은 레인지가 가능합니다.",
  },
  25: {
    icon: "🔀",
    title: "혼합 전략 (Mixed Strategy)",
    body: "GTO는 같은 핸드를 항상 같은 방식으로 플레이하지 않습니다. 예측 불가능한 플레이를 위해 일정 빈도로 여러 액션을 섞는 것이 균형 전략입니다.",
  },
  50: {
    icon: "💡",
    title: "3-bet 레인지 구성",
    body: "3-bet 레인지는 밸류 핸드(QQ+, AKs)와 블러프 핸드(A2s–A5s, suited connectors)로 구성됩니다. 밸류만 3-bet하면 상대가 쉽게 폴드해 EV를 잃습니다.",
  },
};

const STREET_MODES: { id: StreetMode; label: string; desc: string }[] = [
  { id: "preflop", label: "프리플랍",  desc: "RFI / 3-bet 프리플랍 전용" },
  { id: "flop",    label: "플랍",      desc: "플랍 C-bet / 체크 결정" },
  { id: "turn",    label: "턴",        desc: "턴 베팅 / 체크 결정" },
  { id: "river",   label: "리버",      desc: "리버 밸류 / 블러프 결정" },
  { id: "all",     label: "전체",      desc: "프리플랍 + 포스트플랍 혼합" },
];

const POSITION_MODE_CONFIG: Record<PositionMode, { label: string; desc: string }> = {
  random: { label: "랜덤",      desc: "매 핸드 무작위 포지션" },
  auto:   { label: "자동 순환", desc: "UTG→HJ→CO→BTN→SB→BB 순서로 순환" },
  fixed:  { label: "고정 위치", desc: "선택한 포지션 고정" },
};

// ─── Mini table preview ───────────────────────────────────────────────────────

function MiniTablePreview({ tableSize, selected }: { tableSize: number; selected: boolean }) {
  const seats = Array.from({ length: tableSize });
  return (
    <div className={`relative w-14 h-9 mx-auto rounded-[50%] border-2 transition-colors ${
      selected ? "border-emerald-400 bg-emerald-950/50" : "border-slate-600 bg-slate-800/50"
    }`}>
      {seats.map((_, i) => {
        const angle = ((-90 + (i * 360) / tableSize) * Math.PI) / 180;
        return (
          <div
            key={i}
            className={`absolute w-1.5 h-1.5 rounded-full -translate-x-1/2 -translate-y-1/2 ${
              selected ? "bg-emerald-400" : "bg-slate-500"
            }`}
            style={{ left: `${50 + 44 * Math.cos(angle)}%`, top: `${50 + 40 * Math.sin(angle)}%` }}
          />
        );
      })}
    </div>
  );
}

// ─── Settings Modal ───────────────────────────────────────────────────────────

function SettingsModal({
  initial,
  onConfirm,
  onClose,
}: {
  initial: Settings;
  onConfirm: (s: Settings) => void;
  onClose: () => void;
}) {
  const [s, setS] = useState<Settings>(initial);

  const availablePositions = HERO_POSITIONS_BY_TABLE_SIZE[s.tableSize] ?? HERO_POSITIONS_BY_TABLE_SIZE[6];
  // If fixedPosition is no longer valid for new tableSize, clamp to last available
  const safeFixed = availablePositions.includes(s.fixedPosition) ? s.fixedPosition : availablePositions[availablePositions.length - 1];

  function update<K extends keyof Settings>(key: K, val: Settings[K]) {
    setS(prev => ({ ...prev, [key]: val }));
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="w-full max-w-sm bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden animate-in fade-in zoom-in-95 duration-200">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800">
          <div className="flex items-center gap-2">
            <span className="text-lg">⚙️</span>
            <span className="font-bold text-white">게임 설정</span>
          </div>
          <button
            onClick={onClose}
            className="text-slate-400 hover:text-white text-xl leading-none w-7 h-7 flex items-center justify-center rounded-lg hover:bg-slate-800 transition-colors"
          >✕</button>
        </div>

        {/* Scrollable body */}
        <div className="overflow-y-auto max-h-[70vh] flex flex-col divide-y divide-slate-800">

          {/* ── 플레이어 수 ─────────────────────────────── */}
          <section className="px-5 py-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-200">플레이어 수</span>
              <span className="text-xs text-emerald-400 font-bold bg-emerald-950/50 px-2 py-0.5 rounded-full border border-emerald-800/50">
                {TABLE_SIZE_LABELS[s.tableSize]}
              </span>
            </div>
            <div className="flex flex-col gap-1.5">
              {([
                [2, 3, 4, 5],
                [6, 7, 8, 9],
              ] as number[][]).map((row, ri) => (
                <div key={ri} className="grid grid-cols-4 gap-1.5">
                  {row.map((n) => (
                    <button
                      key={n}
                      onClick={() => update("tableSize", n)}
                      className={`flex flex-col items-center gap-1 py-2 rounded-xl border transition-all active:scale-95 ${
                        s.tableSize === n
                          ? "bg-emerald-600 border-emerald-500 text-white shadow-md shadow-emerald-950/50"
                          : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                      }`}
                    >
                      <MiniTablePreview tableSize={n} selected={s.tableSize === n} />
                      <span className="text-xs font-bold">{n}인</span>
                    </button>
                  ))}
                </div>
              ))}
            </div>
          </section>

          {/* ── 난이도 ──────────────────────────────────── */}
          <section className="px-5 py-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-200">난이도</span>
              <span className={`text-xs font-bold ${DIFFICULTY_CONFIG[s.difficulty].color}`}>
                {DIFFICULTY_CONFIG[s.difficulty].label}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(["beginner", "intermediate", "advanced"] as Difficulty[]).map((d) => (
                <button
                  key={d}
                  onClick={() => update("difficulty", d)}
                  className={`py-2 rounded-xl border text-xs font-bold transition-all active:scale-95 ${
                    s.difficulty === d
                      ? DIFFICULTY_CONFIG[d].active
                      : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                  }`}
                >
                  {DIFFICULTY_CONFIG[d].label}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-slate-500 leading-relaxed">
              {s.difficulty === "beginner" && "100bb 고정 · 강한 핸드 위주 · CO/BTN/SB 집중"}
              {s.difficulty === "intermediate" && "50~100bb · RFI + 3bet 상황 · 전 포지션"}
              {s.difficulty === "advanced" && "25~100bb · 모든 시나리오 · 혼합 전략 빈도"}
            </p>
          </section>

          {/* ── 포지션 모드 ────────────────────────────── */}
          <section className="px-5 py-4 flex flex-col gap-3">
            <span className="text-sm font-semibold text-slate-200">위치 선택</span>
            <div className="flex flex-col gap-1.5">
              {(["random", "auto", "fixed"] as PositionMode[]).map((mode) => (
                <button
                  key={mode}
                  onClick={() => update("positionMode", mode)}
                  className={`flex items-start gap-3 px-3 py-2.5 rounded-xl border text-left transition-all ${
                    s.positionMode === mode
                      ? "bg-emerald-900/40 border-emerald-600 text-white"
                      : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700/60"
                  }`}
                >
                  <span className={`mt-0.5 w-3.5 h-3.5 rounded-full border-2 shrink-0 ${
                    s.positionMode === mode ? "border-emerald-400 bg-emerald-400" : "border-slate-500"
                  }`} />
                  <div>
                    <p className="text-xs font-bold">{POSITION_MODE_CONFIG[mode].label}</p>
                    <p className="text-[10px] text-slate-500 mt-0.5">{POSITION_MODE_CONFIG[mode].desc}</p>
                  </div>
                </button>
              ))}
            </div>

            {/* Fixed position grid */}
            {s.positionMode === "fixed" && (
              <div className="flex flex-col gap-1.5 pl-1">
                <span className="text-[11px] text-slate-400 font-semibold">고정 포지션 선택</span>
                <div className="flex flex-wrap gap-1.5">
                  {availablePositions.map((pos) => (
                    <button
                      key={pos}
                      onClick={() => update("fixedPosition", pos)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all active:scale-95 ${
                        safeFixed === pos
                          ? "bg-blue-600 border-blue-500 text-white"
                          : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                      }`}
                    >
                      {pos}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {/* ── 스택 사이즈 ─────────────────────────────── */}
          <section className="px-5 py-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-200">스택 사이즈</span>
              <span className="text-xs text-amber-400 font-bold bg-amber-950/40 px-2 py-0.5 rounded-full border border-amber-800/40">
                {s.stackSize}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {STACK_OPTIONS.map((stack) => (
                <button
                  key={stack}
                  onClick={() => update("stackSize", stack)}
                  className={`py-2.5 rounded-xl border text-sm font-bold transition-all active:scale-95 ${
                    s.stackSize === stack
                      ? "bg-amber-600 border-amber-500 text-white shadow-md shadow-amber-950/40"
                      : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                  }`}
                >
                  {stack}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-slate-500 leading-relaxed">
              {s.stackSize === "25bb" && "숏스택 전략 특화 — 폴드/올인 이분법 중심"}
              {s.stackSize === "50bb" && "미드스택 — SPR 활용 및 3bet 스택오프 판단"}
              {s.stackSize === "100bb" && "풀스택 — 프리플랍 GTO 레인지의 표준 기준"}
            </p>
          </section>

          {/* ── 훈련 스트릿 ─────────────────────────────── */}
          <section className="px-5 py-4 flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-200">훈련 스트릿</span>
              <span className="text-xs text-purple-400 font-bold bg-purple-950/40 px-2 py-0.5 rounded-full border border-purple-800/40">
                {STREET_MODES.find(m => m.id === s.streetMode)?.label}
              </span>
            </div>
            <div className="grid grid-cols-5 gap-1.5">
              {STREET_MODES.map(({ id, label }) => (
                <button
                  key={id}
                  onClick={() => update("streetMode", id)}
                  className={`py-2 rounded-xl border text-xs font-bold transition-all active:scale-95 ${
                    s.streetMode === id
                      ? "bg-purple-700 border-purple-500 text-white"
                      : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <p className="text-[10px] text-slate-500 leading-relaxed">
              {STREET_MODES.find(m => m.id === s.streetMode)?.desc}
            </p>
          </section>

          {/* ── 상황 (포스트플랍 전용) ────────────────── */}
          {s.streetMode !== "preflop" && (
            <section className="px-5 py-4 flex flex-col gap-3">
              <span className="text-sm font-semibold text-slate-200">포스트플랍 상황</span>
              <div className="grid grid-cols-2 gap-2">
                {([2, 3] as const).map((n) => (
                  <button
                    key={n}
                    onClick={() => update("numPlayers", n)}
                    className={`py-2.5 rounded-xl border text-sm font-bold transition-all active:scale-95 ${
                      s.numPlayers === n
                        ? "bg-indigo-600 border-indigo-500 text-white"
                        : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    {n === 2 ? "헤즈업 (1v1)" : "멀티웨이 (3인+)"}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-slate-500">
                {s.numPlayers === 2 ? "헤즈업: 레인지가 넓고 블러프 빈도가 높습니다." : "멀티웨이: 핸드 기준이 높아지고 블러프가 줄어듭니다."}
              </p>
            </section>
          )}

          {/* ── 포지션 타입 (포스트플랍 전용) ─────── */}
          {s.streetMode !== "preflop" && (
            <section className="px-5 py-4 flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-200">포지션 타입</span>
                <span className="text-xs text-cyan-400 font-bold bg-cyan-950/40 px-2 py-0.5 rounded-full border border-cyan-800/40">
                  {s.postFlopPosition === "early" ? "얼리 포지션" : s.postFlopPosition === "late" ? "레이트 포지션" : "랜덤"}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2">
                {([
                  { id: "early", label: "얼리", desc: "UTG / HJ / SB (OOP)" },
                  { id: "late",  label: "레이트", desc: "BTN / CO (IP)" },
                  { id: "random", label: "랜덤", desc: "무작위 포지션" },
                ] as { id: PostFlopPosition; label: string; desc: string }[]).map(({ id, label, desc }) => (
                  <button
                    key={id}
                    onClick={() => update("postFlopPosition", id)}
                    className={`flex flex-col items-center gap-0.5 py-2.5 rounded-xl border text-xs font-bold transition-all active:scale-95 ${
                      s.postFlopPosition === id
                        ? "bg-cyan-700 border-cyan-500 text-white"
                        : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    <span>{label}</span>
                    <span className="text-[9px] font-normal opacity-70">{desc}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-800 flex items-center justify-between">
          <p className="text-xs text-slate-500">확인 시 새 핸드로 즉시 적용합니다.</p>
          <button
            onClick={() => onConfirm({ ...s, fixedPosition: safeFixed })}
            className="px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-sm rounded-xl transition-all active:scale-95 shadow-md shadow-emerald-950/60"
          >
            확인
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Pure scenario builders (outside component — no closure dependencies) ─────

function buildOptions(s: Settings, posIdx: number): ScenarioOptions {
  const positions = HERO_POSITIONS_BY_TABLE_SIZE[s.tableSize] as Position[];
  if (s.positionMode === "fixed") return { position: s.fixedPosition, stackDepth: s.stackSize };
  if (s.positionMode === "auto") return { position: positions[posIdx % positions.length], stackDepth: s.stackSize };
  return { stackDepth: s.stackSize };
}

function buildScenario(s: Settings, posIdx: number): Scenario {
  const streetMode = s.streetMode;
  if (streetMode === "preflop" || (streetMode === "all" && Math.random() < 0.5)) {
    return generateScenario(s.difficulty, s.tableSize, "rfi", buildOptions(s, posIdx));
  }
  const street = streetMode === "all"
    ? (["flop", "turn", "river"] as const)[Math.floor(Math.random() * 3)]
    : streetMode as "flop" | "turn" | "river";
  const isInPosition =
    s.postFlopPosition === "late"  ? true :
    s.postFlopPosition === "early" ? false : undefined;
  return generatePostFlopScenario(s.difficulty, street, s.tableSize, {
    numPlayers: s.numPlayers,
    isInPosition,
  });
}

// ─── Reducer ──────────────────────────────────────────────────────────────────

interface StudyState {
  settings: Settings;
  autoPositionIdx: number;
  scenario: Scenario;
  phase: Phase;
  result: EvaluationResult | null;
  stats: { total: number; optimal: number; streak: number };
  showRange: boolean;
  showRaiseSizing: boolean;
  showSettings: boolean;
  lessonTip: { title: string; body: string; icon: string } | null;
}

type StudyAction =
  | { type: "ACTION_TAKEN"; evaluation: EvaluationResult }
  | { type: "NEXT_HAND" }
  | { type: "APPLY_SETTINGS"; settings: Settings }
  | { type: "TOGGLE_RANGE" }
  | { type: "SET_RAISE_SIZING"; show: boolean }
  | { type: "SET_SHOW_SETTINGS"; show: boolean }
  | { type: "DISMISS_LESSON" };

function studyReducer(state: StudyState, action: StudyAction): StudyState {
  switch (action.type) {
    case "ACTION_TAKEN": {
      const { evaluation } = action;
      const newTotal = state.stats.total + 1;
      const lessonTip = MILESTONE_LESSONS[newTotal] ?? state.lessonTip;
      return {
        ...state,
        result: evaluation,
        phase: "feedback",
        stats: {
          total: newTotal,
          optimal: state.stats.optimal + (evaluation.isOptimal ? 1 : 0),
          streak: evaluation.isOptimal ? state.stats.streak + 1 : 0,
        },
        lessonTip,
      };
    }
    case "NEXT_HAND": {
      const nextIdx = state.autoPositionIdx + 1;
      return {
        ...state,
        autoPositionIdx: nextIdx,
        scenario: buildScenario(state.settings, nextIdx),
        result: null,
        phase: "question",
        showRaiseSizing: false,
        lessonTip: null, // 미닫지 않은 레슨이 다음 피드백 화면으로 넘어가지 않도록
      };
    }
    case "APPLY_SETTINGS":
      return {
        ...state,
        settings: action.settings,
        autoPositionIdx: 0,
        showSettings: false,
        scenario: buildScenario(action.settings, 0),
        result: null,
        phase: "question",
        showRaiseSizing: false,
        lessonTip: null, // 설정 변경 시 기존 레슨 초기화
      };
    case "TOGGLE_RANGE":
      return { ...state, showRange: !state.showRange };
    case "SET_RAISE_SIZING":
      return { ...state, showRaiseSizing: action.show };
    case "SET_SHOW_SETTINGS":
      return { ...state, showSettings: action.show };
    case "DISMISS_LESSON":
      return { ...state, lessonTip: null };
  }
}

// ─── Main client ──────────────────────────────────────────────────────────────

export function StudyClient({
  difficulty: initialDifficulty,
  initialTableSize = 6,
  initialPosition,
  initialStreetMode,
}: StudyClientProps) {
  const hasDeeplink = !!(initialPosition || initialStreetMode);

  const [state, dispatch] = useReducer(studyReducer, undefined, () => {
    const positionMode: PositionMode = initialPosition ? "fixed" : "random";
    const fixedPosition: Position = (initialPosition as Position) || "BTN";
    const streetMode: StreetMode = (initialStreetMode as StreetMode) || "preflop";
    const settings: Settings = {
      tableSize: initialTableSize,
      difficulty: initialDifficulty,
      positionMode,
      fixedPosition,
      stackSize: "100bb",
      streetMode,
      numPlayers: 2,
      postFlopPosition: "random",
    };
    return {
      settings,
      autoPositionIdx: 0,
      scenario: buildScenario(settings, 0),
      phase: "question" as Phase,
      result: null,
      stats: { total: 0, optimal: 0, streak: 0 },
      showRange: false,
      showRaiseSizing: false,
      showSettings: false,
      lessonTip: null,
    };
  });

  const { settings, scenario, phase, result, stats, showRange, showRaiseSizing, showSettings, lessonTip } = state;

  useEffect(() => {
    try { localStorage.setItem("gto_table_size", String(settings.tableSize)); } catch {}
  }, [settings.tableSize]);

  const handleAction = useCallback((action: Action, chosenSize?: string) => {
    const evaluation = evaluateDecision(scenario, action, chosenSize);
    dispatch({ type: "ACTION_TAKEN", evaluation });
    const token = getSessionToken();
    if (token) {
      Promise.resolve().then(async () => {
        await saveUserSession(token, settings.difficulty);
        await saveUserResult(token, scenario, evaluation);
        await updateUserStats(token, evaluation.isOptimal, evaluation.evLoss, scenario.position);
      }).catch(err => { console.warn("DB 저장 비동기 오류:", err); });
    }
  }, [scenario, settings.difficulty]);

  const handleNext = useCallback(() => {
    dispatch({ type: "NEXT_HAND" });
  }, []);

  const handleConfirmSettings = useCallback((newSettings: Settings) => {
    dispatch({ type: "APPLY_SETTINGS", settings: newSettings });
  }, []);

  const accuracy = stats.total > 0 ? Math.round((stats.optimal / stats.total) * 100) : 0;

  const posBadge =
    settings.positionMode === "fixed" ? ` · ${settings.fixedPosition}`
    : settings.positionMode === "auto" ? " · 순환"
    : "";

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      {/* Header */}
      <header className="border-b border-slate-800 px-6 py-3 bg-slate-900/40 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-6xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Link href="/level" className="text-slate-400 hover:text-white transition-colors text-sm">
              ← 모드 선택
            </Link>
            <span className="text-slate-700">|</span>
            <span className="text-sm text-slate-400">
              난이도: <span className={`font-medium ${DIFFICULTY_CONFIG[settings.difficulty].color}`}>
                {DIFFICULTY_CONFIG[settings.difficulty].label}
              </span>
            </span>
            <span className="text-slate-700">|</span>
            <button
              onClick={() => dispatch({ type: "SET_SHOW_SETTINGS", show: true })}
              className="flex items-center gap-1.5 px-2.5 py-1 text-sm rounded-lg border border-slate-700 bg-slate-800/60 text-slate-300 hover:bg-slate-700 hover:text-white transition-all"
              title="게임 설정"
            >
              <span className="text-base leading-none">⚙️</span>
              <span className="text-xs font-medium">
                {TABLE_SIZE_LABELS[settings.tableSize]}{posBadge} · {settings.stackSize}
              </span>
            </button>
          </div>

          <div className="flex gap-4 text-sm">
            <div className="flex flex-col items-center">
              <span className="text-slate-400 text-xs">핸드</span>
              <span className="text-white font-mono font-bold">{stats.total}</span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-slate-400 text-xs">정확도</span>
              <span className={`font-mono font-bold ${accuracy >= 70 ? "text-emerald-400" : accuracy >= 50 ? "text-amber-400" : "text-red-400"}`}>
                {accuracy}%
              </span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-slate-400 text-xs">연속</span>
              <span className="text-yellow-400 font-mono font-bold">{stats.streak}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-8 flex flex-col md:flex-row items-center md:items-start justify-center gap-8">

        <div className="flex-1 flex flex-col items-center gap-6 w-full max-w-xl">
          {/* 대시보드 연동 집중 훈련 배너 */}
          {hasDeeplink && phase === "question" && stats.total === 0 && (
            <div className="w-full rounded-xl border border-sky-700/60 bg-sky-900/20 px-4 py-3 flex gap-3 items-center">
              <span className="text-xl shrink-0">🎯</span>
              <div className="flex-1">
                <p className="text-xs font-black text-sky-300 uppercase tracking-wider mb-0.5">대시보드 집중 훈련 모드</p>
                <p className="text-xs text-slate-300">
                  {initialPosition && <span className="font-bold text-white">{initialPosition} 포지션</span>}
                  {initialPosition && initialStreetMode && <span className="text-slate-400"> · </span>}
                  {initialStreetMode && <span className="font-bold text-white">{initialStreetMode === "preflop" ? "프리플랍" : initialStreetMode === "flop" ? "플랍" : initialStreetMode === "turn" ? "턴" : initialStreetMode === "river" ? "리버" : initialStreetMode}</span>}
                  {" "}집중 훈련이 설정되었습니다. 설정 메뉴에서 변경할 수 있습니다.
                </p>
              </div>
            </div>
          )}

          {phase === "question" ? (
            <>
              {/* Range toggle — preflop only */}
              {scenario.type !== "flop" && scenario.type !== "turn" && scenario.type !== "river" && (
                <div className="w-full flex justify-end">
                  <button
                    onClick={() => dispatch({ type: "TOGGLE_RANGE" })}
                    className={`px-3 py-1.5 rounded-lg border text-xs font-bold transition-all flex items-center gap-1.5 ${
                      showRange
                        ? "bg-emerald-600 border-emerald-500 text-white shadow-md shadow-emerald-950/40"
                        : "bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700"
                    }`}
                  >
                    <span>📊</span>
                    <span>{showRange ? "GTO 레인지 닫기" : "GTO 레인지 보기"}</span>
                  </button>
                </div>
              )}

              <PokerTable scenario={scenario} />

              {/* Post-flop context bar */}
              {(scenario.type === "flop" || scenario.type === "turn" || scenario.type === "river") && (
                <div className="flex flex-col items-center gap-2">
                  <div className="flex gap-4 text-xs text-slate-400">
                    <span>팟: <span className="text-white font-bold">{scenario.potSize}bb</span></span>
                    <span>스택: <span className="text-white font-bold">{scenario.effectiveStack}bb</span></span>
                    <span className={`font-bold ${scenario.isInPosition ? "text-emerald-400" : "text-amber-400"}`}>
                      {scenario.isInPosition ? "IP" : "OOP"}
                    </span>
                    <span className="text-slate-500">{(scenario.numPlayers ?? 2) > 2 ? "멀티웨이" : "헤즈업"}</span>
                  </div>
                  {scenario.handStrengthLabel && (
                    <div className="text-xs px-3 py-1 rounded-full bg-slate-800 border border-slate-700 text-slate-300">
                      내 핸드: <span className="text-yellow-300 font-bold">{scenario.hand}</span>
                      {" · "}<span className="text-slate-400">{scenario.handStrengthLabel}</span>
                    </div>
                  )}
                </div>
              )}

              <div className="flex flex-col items-center gap-3 w-full max-w-sm">
                {(scenario.type === "flop" || scenario.type === "turn" || scenario.type === "river") ? (
                  <PostFlopActionPanel
                    onAction={(action, size) => handleAction(action, size)}
                    isOpponentAllin={scenario.opponentBetSize === "bet_allin"}
                    facingBetLabel={
                      scenario.facingAction === "bet" && scenario.opponentBetSize !== "bet_allin"
                        ? (scenario.opponentBetSize === "bet_67" ? "2/3 팟" : "1/2 팟")
                        : undefined
                    }
                  />
                ) : !showRaiseSizing ? (
                  <>
                    <p className="text-slate-400 text-sm">액션을 선택하세요</p>
                    {scenario.type === "rfi" && scenario.position === "BB" ? (
                      /* BB RFI: 체크(무료) / 오픈 레이즈 — no fold, no limp */
                      <div className="flex flex-col gap-3 w-full">
                        <div className="text-center px-3 py-1.5 bg-slate-800/60 border border-slate-700/40 rounded-lg">
                          <span className="text-slate-400 text-xs">BB 옵션 — 폴드 없음 (빅블라인드 이미 투자됨)</span>
                        </div>
                        <div className="grid grid-cols-2 gap-3 w-full">
                          <Button
                            variant="call" size="xl"
                            onClick={() => handleAction("fold")}
                            className="flex flex-col items-center gap-1 py-5 active:scale-95 transition-transform"
                          >
                            <span className="text-2xl">✋</span>
                            <span className="text-sm font-bold">체크</span>
                            <span className="text-[10px] text-blue-300/70">무료 진입</span>
                          </Button>
                          <Button
                            variant="raise" size="xl"
                            onClick={() => dispatch({ type: "SET_RAISE_SIZING", show: true })}
                            className="flex flex-col items-center gap-1 py-5 active:scale-95 transition-transform border border-emerald-500/20"
                          >
                            <span className="text-2xl">↑</span>
                            <span className="text-sm font-bold">오픈 레이즈</span>
                            <span className="text-[10px] text-emerald-300/70">올인 포함</span>
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-3 w-full">
                        <Button
                          variant="fold" size="xl"
                          onClick={() => handleAction("fold")}
                          className="flex flex-col items-center gap-1.5 py-5 active:scale-95 transition-transform"
                        >
                          <span className="text-2xl">✕</span>
                          <span className="text-sm font-bold">폴드</span>
                          <span className="text-[10px] text-red-300/70">포기</span>
                        </Button>
                        <Button
                          variant="call" size="xl"
                          onClick={() => handleAction("call")}
                          className="flex flex-col items-center gap-1.5 py-5 active:scale-95 transition-transform"
                        >
                          <span className="text-2xl">→</span>
                          <span className="text-sm font-bold">콜</span>
                          <span className="text-[10px] text-blue-300/70">따라가기</span>
                        </Button>
                        <Button
                          variant="raise" size="xl"
                          onClick={() => dispatch({ type: "SET_RAISE_SIZING", show: true })}
                          className="flex flex-col items-center gap-1.5 py-5 active:scale-95 transition-transform border border-emerald-500/20"
                        >
                          <span className="text-2xl">↑</span>
                          <span className="text-sm font-bold">레이즈</span>
                          <span className="text-[10px] text-emerald-300/70">공격하기</span>
                        </Button>
                      </div>
                    )}
                  </>
                ) : (
                  <RaiseSizingSlider
                    isThreeBet={scenario.type === "3bet"}
                    onConfirm={(action, size) => {
                      handleAction(action, size);
                      dispatch({ type: "SET_RAISE_SIZING", show: false });
                    }}
                    onCancel={() => dispatch({ type: "SET_RAISE_SIZING", show: false })}
                  />
                )}
              </div>
            </>
          ) : (
            result && (
              <div className="flex flex-col gap-4 w-full max-w-lg mx-auto">
                {/* 마일스톤 레슨 배너 */}
                {lessonTip && (
                  <div className="rounded-xl border border-violet-700/60 bg-violet-900/20 px-4 py-3 flex gap-3 items-start animate-in fade-in slide-in-from-top-2 duration-300">
                    <span className="text-xl shrink-0 mt-0.5">{lessonTip.icon}</span>
                    <div className="flex-1 flex flex-col gap-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-violet-300 uppercase tracking-wider">학습 포인트</span>
                        <button
                          onClick={() => dispatch({ type: "DISMISS_LESSON" })}
                          className="text-slate-500 hover:text-slate-300 text-sm leading-none transition-colors"
                          aria-label="닫기"
                        >✕</button>
                      </div>
                      <p className="text-sm font-bold text-white">{lessonTip.title}</p>
                      <p className="text-xs text-slate-300 leading-relaxed">{lessonTip.body}</p>
                    </div>
                  </div>
                )}
                <FeedbackPanel
                  result={result}
                  scenario={scenario}
                  onNext={handleNext}
                />
              </div>
            )
          )}
        </div>

        {/* Post-flop: action history — always visible */}
        {phase === "question" && (scenario.type === "flop" || scenario.type === "turn" || scenario.type === "river") && (
          <div className="w-full md:w-auto shrink-0 bg-slate-900/40 border border-slate-800/80 backdrop-blur-sm rounded-3xl p-5 md:sticky md:top-24 shadow-lg shadow-black/10 animate-in slide-in-from-right-5 duration-300">
            <ActionHistoryPanel scenario={scenario} />
          </div>
        )}

        {/* Preflop: range grid — toggled */}
        {phase === "question" && scenario.type === "rfi" && showRange && (
          <div className="w-full md:w-auto shrink-0 bg-slate-900/40 border border-slate-800/80 backdrop-blur-sm rounded-3xl p-5 md:sticky md:top-24 flex flex-col justify-center items-center shadow-lg shadow-black/10 animate-in slide-in-from-right-5 duration-300">
            {(() => {
              type RfiPositions = Record<string, Record<string, Record<string, { open?: number; fold?: number }>>>;
              const posData = (rfiRanges.positions as unknown as RfiPositions)[scenario.position] ?? {};
              const rangeData = posData[scenario.stackDepth] ?? posData["100bb"] ?? {};
              return (
                <RangeGrid
                  rangeData={rangeData}
                  highlightHand={scenario.hand}
                  title={`${scenario.position} 포지션 RFI 오픈 레인지 · ${scenario.stackDepth}`}
                />
              );
            })()}
          </div>
        )}

        {/* 3-bet: placeholder when toggled */}
        {phase === "question" && scenario.type === "3bet" && showRange && (
          <div className="w-full md:w-auto shrink-0 bg-slate-900/40 border border-slate-800/80 backdrop-blur-sm rounded-3xl p-5 md:sticky md:top-24 flex flex-col justify-center items-center shadow-lg shadow-black/10 animate-in slide-in-from-right-5 duration-300">
            <div className="text-slate-500 text-xs text-center py-12 w-64 max-w-full font-medium">
              🛡️ Facing Raise 상황(3-Bet)은<br />
              피드백 패널에서 상대 레인지 매트릭스가<br />
              정밀 지원됩니다.
            </div>
          </div>
        )}
      </main>

      {/* Settings modal */}
      {showSettings && (
        <SettingsModal
          initial={settings}
          onConfirm={handleConfirmSettings}
          onClose={() => dispatch({ type: "SET_SHOW_SETTINGS", show: false })}
        />
      )}
    </div>
  );
}
