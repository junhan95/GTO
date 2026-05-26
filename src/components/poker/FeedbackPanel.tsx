"use client";

import React, { useState, useRef } from "react";
import { EvaluationResult, Scenario, Action } from "@/lib/gto/evaluator";
import { RangeGrid } from "./RangeGrid";
import { BoardCards } from "./BoardCards";
import { HoleCards } from "./HoleCards";
import { Button } from "@/components/ui/button";
import rfiRanges from "@/data/ranges/rfi.json";


const GRADE_CONFIG = {
  excellent: {
    label: "완벽한 선택",
    emoji: "🎯",
    color: "text-emerald-400",
    bg: "bg-emerald-900/30 border-emerald-700",
  },
  good: {
    label: "좋은 선택",
    emoji: "✅",
    color: "text-blue-400",
    bg: "bg-blue-900/30 border-blue-700",
  },
  ok: {
    label: "아쉬운 선택",
    emoji: "⚠️",
    color: "text-amber-400",
    bg: "bg-amber-900/30 border-amber-700",
  },
  mistake: {
    label: "실수",
    emoji: "❌",
    color: "text-red-400",
    bg: "bg-red-900/30 border-red-700",
  },
};

const ACTION_LABELS: Record<string, string> = {
  fold: "폴드",
  call: "콜",
  raise: "오픈 레이즈",
  threebet: "3bet",
  open: "오픈",
};

type GtoRow = {
  id: string;
  action: Action;
  frequency: number;
  label: string;
  isChosen: boolean;
  note?: string;
};

const RFI_SIZE_LABELS: Record<string, string> = {
  raise_1_3: "2bb (1/3 Pot)",
  raise_1_2: "2.5bb (1/2 Pot)",
  raise_2_3: "3bb (2/3 Pot)",
  raise_pot:  "4bb+ (Pot)",
};

const THREEBET_SIZE_LABELS: Record<string, string> = {
  raise_1_3: "소형 3bet",
  raise_1_2: "중형 3bet",
  raise_2_3: "3bet (2/3 Pot)",
  raise_pot:  "3bet (풀팟)",
};

function buildGtoRows(result: EvaluationResult, scenario: Scenario): GtoRow[] {
  const isAllinChosen = result.chosenSize === "raise_allin";
  const is25bb = scenario.stackDepth === "25bb";

  let rows: GtoRow[];

  if (scenario.type === "rfi") {
    const raiseFq = result.gtoActions.find(a => a.action === "raise")?.frequency ?? 0;
    const foldFq = result.gtoActions.find(a => a.action === "fold")?.frequency ?? 0;

    const callIsChosen = result.chosenAction === "call";
    if (is25bb) {
      const shoveIsChosen = result.chosenAction === "raise" && isAllinChosen;
      const smallRaiseIsChosen = result.chosenAction === "raise" && !isAllinChosen;
      rows = [
        { id: "shove", action: "raise", frequency: raiseFq, label: "올인 (셔브)", isChosen: shoveIsChosen },
        { id: "call", action: "call", frequency: 0, label: callIsChosen ? "콜 (림프)" : "콜", isChosen: callIsChosen, note: callIsChosen ? undefined : "해당없음" },
        { id: "fold", action: "fold", frequency: foldFq, label: "폴드", isChosen: result.chosenAction === "fold" },
      ];
      if (smallRaiseIsChosen) {
        const raiseLabel = result.chosenSize
          ? `오픈 레이즈 (${RFI_SIZE_LABELS[result.chosenSize] ?? result.chosenSize})`
          : "오픈 레이즈";
        rows.push({ id: "small_raise", action: "raise", frequency: 0, label: raiseLabel, isChosen: true, note: "25bb — 셔브 권장" });
      }
    } else {
      const isBB = scenario.position === "BB";
      const raiseIsChosen = result.chosenAction === "raise" && !isAllinChosen;
      const raiseLabel = raiseIsChosen && result.chosenSize
        ? `오픈 레이즈 (${RFI_SIZE_LABELS[result.chosenSize] ?? result.chosenSize})`
        : "오픈 레이즈 (2.5bb)";
      if (isBB) {
        // BB RFI: "fold" in range data = check (BB never actually folds free option)
        rows = [
          { id: "raise", action: "raise", frequency: raiseFq, label: raiseLabel, isChosen: raiseIsChosen },
          { id: "fold",  action: "fold",  frequency: foldFq,  label: "체크 (무료 진입)", isChosen: result.chosenAction === "fold" },
          { id: "shove", action: "raise", frequency: 0, label: "올인 (셔브)", isChosen: result.chosenAction === "raise" && isAllinChosen, note: "비추천" },
        ];
      } else {
        rows = [
          { id: "raise", action: "raise", frequency: raiseFq, label: raiseLabel, isChosen: raiseIsChosen },
          { id: "call", action: "call", frequency: 0, label: callIsChosen ? "콜 (림프)" : "콜", isChosen: callIsChosen, note: callIsChosen ? undefined : "해당없음" },
          { id: "fold", action: "fold", frequency: foldFq, label: "폴드", isChosen: result.chosenAction === "fold" },
          { id: "shove", action: "raise", frequency: 0, label: "올인 (셔브)", isChosen: result.chosenAction === "raise" && isAllinChosen, note: "비추천" },
        ];
      }
    }
  } else if (scenario.type === "3bet") {
    const tbFq = result.gtoActions.find(a => a.action === "threebet")?.frequency ?? 0;
    const callFq = result.gtoActions.find(a => a.action === "call")?.frequency ?? 0;
    const foldFq = result.gtoActions.find(a => a.action === "fold")?.frequency ?? 0;
    const is3betAllin = result.chosenAction === "threebet" && isAllinChosen;
    const tbIsChosen = result.chosenAction === "threebet" && !is3betAllin;
    const tbLabel = tbIsChosen && result.chosenSize
      ? (THREEBET_SIZE_LABELS[result.chosenSize] ?? "3bet")
      : "3bet";

    rows = [
      { id: "3bet", action: "threebet", frequency: tbFq, label: tbLabel, isChosen: tbIsChosen },
      { id: "call", action: "call", frequency: callFq, label: "콜", isChosen: result.chosenAction === "call" },
      { id: "fold", action: "fold", frequency: foldFq, label: "폴드", isChosen: result.chosenAction === "fold" },
      { id: "shove", action: "threebet", frequency: 0, label: "올인 (4bet 셔브)", isChosen: is3betAllin, note: "비추천" },
    ];
  } else if (scenario.type === "flop" || scenario.type === "turn" || scenario.type === "river") {
    if (scenario.facingAction === "bet") {
      const isAllin = scenario.opponentBetSize === "bet_allin";
      // Facing bet: Fold / Call / Raise (or Fold / Call only for all-in)
      const foldFq  = result.gtoActions.find(a => a.action === "fold")?.frequency  ?? 0;
      const callFq  = result.gtoActions.find(a => a.action === "call")?.frequency  ?? 0;
      const callLabel = isAllin ? "콜 (올인)" : "콜";
      rows = [
        { id: "fold", action: "fold", frequency: foldFq, label: "폴드", isChosen: result.chosenAction === "fold" },
        { id: "call", action: "call", frequency: callFq, label: callLabel, isChosen: result.chosenAction === "call" },
      ];
      if (!isAllin) {
        const raiseFq = result.gtoActions.find(a => a.action === "raise")?.frequency ?? 0;
        const RAISE_SIZE_LABELS: Record<string, string> = {
          raise_min: "레이즈 (최소 2x)", raise_std: "레이즈 (표준 3x)", raise_pot: "레이즈 (팟)",
        };
        const raiseLabel = result.chosenAction === "raise" && result.chosenSize
          ? (RAISE_SIZE_LABELS[result.chosenSize] ?? "레이즈")
          : "레이즈";
        rows.push({ id: "raise", action: "raise", frequency: raiseFq, label: raiseLabel, isChosen: result.chosenAction === "raise" });
      }
    } else {
      // Initiative: Check / Bet
      const BET_SIZE_LABELS: Record<string, string> = {
        bet_33: "베팅 1/3 팟", bet_50: "베팅 1/2 팟", bet_67: "베팅 2/3 팟", bet_100: "베팅 풀팟",
      };
      const checkFq = result.gtoActions.find(a => a.action === "check")?.frequency ?? 0;
      const betFq   = result.gtoActions.find(a => a.action === "bet")?.frequency   ?? 0;
      const betGtoLabel    = result.gtoActions.find(a => a.action === "bet")?.label ?? "베팅";
      const chosenBetLabel = result.chosenSize ? (BET_SIZE_LABELS[result.chosenSize] ?? "베팅") : "베팅";
      rows = [
        { id: "check", action: "check", frequency: checkFq, label: "체크", isChosen: result.chosenAction === "check" },
        { id: "bet",   action: "bet",   frequency: betFq,   label: result.chosenAction === "bet" ? chosenBetLabel : betGtoLabel, isChosen: result.chosenAction === "bet" },
      ];
    }
  } else {
    // Fallback: gtoActions + chosen action if missing
    rows = result.gtoActions.map(a => ({
      id: a.action, action: a.action, frequency: a.frequency, label: a.label, isChosen: a.action === result.chosenAction,
    }));
    if (!rows.some(r => r.isChosen)) {
      rows.push({ id: result.chosenAction, action: result.chosenAction, frequency: 0, label: ACTION_LABELS[result.chosenAction] ?? result.chosenAction, isChosen: true });
    }
  }

  // Sort highest frequency first
  return rows.sort((a, b) => b.frequency - a.frequency);
}

// ────────────────────────────────────────────────
// Explanation renderer
// ────────────────────────────────────────────────
const EXPL_SECTIONS = [
  { key: "포스트 플랍 포인트", icon: "📋", color: "text-emerald-300", border: "border-emerald-700/50", bg: "bg-emerald-900/20" },
  { key: "3-bet 대응",         icon: "🔄", color: "text-blue-300",    border: "border-blue-700/50",    bg: "bg-blue-900/20"   },
  { key: "5-bet 대응",         icon: "🔄", color: "text-blue-300",    border: "border-blue-700/50",    bg: "bg-blue-900/20"   },
  { key: "블라인드 수비",      icon: "🛡️", color: "text-amber-300",   border: "border-amber-700/50",   bg: "bg-amber-900/20"  },
];

type ExplBlock =
  | { kind: "text";    badge?: string; lines: string[] }
  | { kind: "tip";     label: string;  icon: string; color: string; border: string; bg: string; lines: string[] }
  | { kind: "labeled"; label: string;  icon: string; color: string; border: string; bg: string; lines: string[] }
  | { kind: "list";    title: string;  items: string[] };

function parseExpl(raw: string): ExplBlock[] {
  const sectionKeys = EXPL_SECTIONS.map(s => s.key).join("|");
  const text = raw
    .replace(/[ \t]+(💡)/g, "\n\n$1")
    .replace(new RegExp(`[ \\t]+(${sectionKeys}):`, "g"), "\n\n$1:")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const blocks: ExplBlock[] = [];
  for (const chunk of text.split(/\n\n/).filter(c => c.trim())) {
    const lines = chunk.split("\n").map(l => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    const first = lines[0];

    // 💡 [label] tip block
    const tipMatch = first.match(/^💡\s*\[([^\]]+)\]/);
    if (tipMatch) {
      const label = tipMatch[1].trim();
      const rest = first.slice(tipMatch[0].length).trim();
      const isWarning = label.includes("25bb");
      blocks.push({
        kind: "tip", label,
        icon: isWarning ? "⚠️" : "💡",
        color: isWarning ? "text-amber-300" : "text-violet-300",
        border: isWarning ? "border-amber-700/50" : "border-violet-700/50",
        bg: isWarning ? "bg-amber-900/20" : "bg-violet-900/20",
        lines: rest ? [rest, ...lines.slice(1)] : lines.slice(1),
      });
      continue;
    }

    // Known labeled section (포스트 플랍 포인트:, 3-bet 대응:, …)
    const sec = EXPL_SECTIONS.find(s => first.startsWith(s.key + ":"));
    if (sec) {
      const rest = first.slice(sec.key.length + 1).trim();
      blocks.push({
        kind: "labeled",
        label: sec.key,
        icon: sec.icon,
        color: sec.color,
        border: sec.border,
        bg: sec.bg,
        lines: rest ? [rest, ...lines.slice(1)] : lines.slice(1),
      });
      continue;
    }

    // Numbered list block (title:\n①②③…)
    const listItems = lines.slice(1).filter(l => /^[①②③④⑤\d]/.test(l));
    if (first.endsWith(":") && listItems.length >= 2) {
      blocks.push({ kind: "list", title: first.slice(0, -1), items: listItems });
      continue;
    }

    // [Badge] prefix in text
    const badgeMatch = first.match(/^\[([^\]]+)\]\s*(.*)/);
    if (badgeMatch) {
      blocks.push({ kind: "text", badge: badgeMatch[1], lines: [badgeMatch[2], ...lines.slice(1)].filter(Boolean) });
      continue;
    }

    blocks.push({ kind: "text", lines });
  }
  return blocks;
}

function ExplanationContent({ text }: { text: string }) {
  const blocks = parseExpl(text);

  return (
    <div className="flex flex-col gap-2.5">
      {blocks.map((block, i) => {
        if (block.kind === "text") return (
          <div key={i} className="flex flex-col gap-1">
            {block.badge && (
              <span className="inline-flex self-start px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/20 text-amber-300 border border-amber-600/40 mb-0.5">
                {block.badge}
              </span>
            )}
            {block.lines.map((line, j) => (
              <p key={j} className="text-sm text-slate-300 leading-relaxed">
                {renderInline(line)}
              </p>
            ))}
          </div>
        );

        if (block.kind === "tip" || block.kind === "labeled") return (
          <div key={i} className={`rounded-lg border p-3 ${block.bg} ${block.border}`}>
            <div className={`flex items-center gap-1.5 mb-1.5 text-xs font-bold tracking-wide ${block.color}`}>
              <span>{block.icon}</span>
              <span>{block.label}</span>
            </div>
            <div className="flex flex-col gap-1">
              {block.lines.map((line, j) => (
                <p key={j} className="text-sm text-slate-300 leading-relaxed">
                  {renderInline(line)}
                </p>
              ))}
            </div>
          </div>
        );

        if (block.kind === "list") return (
          <div key={i} className="rounded-lg border border-red-800/40 bg-red-900/15 p-3">
            <div className="flex items-center gap-1.5 mb-2 text-xs font-bold text-red-300">
              <span>⚠️</span>
              <span>{block.title}</span>
            </div>
            <ul className="flex flex-col gap-1">
              {block.items.map((item, j) => (
                <li key={j} className="text-sm text-slate-300 leading-relaxed flex gap-2">
                  <span className="text-red-400 font-bold shrink-0">{item[0]}</span>
                  <span>{renderInline(item.slice(1).trim())}</span>
                </li>
              ))}
            </ul>
          </div>
        );

        return null;
      })}
    </div>
  );
}

// ────────────────────────────────────────────────
// AI Analysis markdown renderer
// ────────────────────────────────────────────────
const SECTION_META: Record<string, { icon: string; color: string; border: string; bg: string }> = {
  "핸드 강도 평가": { icon: "🃏", color: "text-blue-300",   border: "border-blue-700/50",   bg: "bg-blue-900/20"   },
  "GTO 수치 근거":  { icon: "⚖️",  color: "text-emerald-300", border: "border-emerald-700/50", bg: "bg-emerald-900/20" },
  "히어로 선택 평가": { icon: "🎯", color: "text-amber-300",  border: "border-amber-700/50",  bg: "bg-amber-900/20"  },
  "실전 팁":        { icon: "💡", color: "text-violet-300",  border: "border-violet-700/50", bg: "bg-violet-900/20" },
};

function renderInline(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
    part.startsWith("**") && part.endsWith("**")
      ? <strong key={i} className="font-semibold text-white">{part.slice(2, -2)}</strong>
      : <span key={i}>{part}</span>
  );
}

function AnalysisContent({ text, streaming }: { text: string; streaming: boolean }) {
  const paragraphs = text.split(/\n\n+/).filter(p => p.trim());

  if (paragraphs.length === 0) return null;

  return (
    <div className="flex flex-col gap-2.5">
      {paragraphs.map((para, i) => {
        const match = para.match(/^\*\*([^*]+)\*\*[:：]\s*/);
        if (match) {
          const name = match[1].trim();
          const body = para.slice(match[0].length);
          const meta = SECTION_META[name];
          const isLast = i === paragraphs.length - 1;
          return (
            <div key={i} className={`rounded-lg border p-3 ${meta?.bg ?? "bg-slate-700/20"} ${meta?.border ?? "border-slate-600/40"}`}>
              <div className={`flex items-center gap-1.5 mb-1.5 text-xs font-bold tracking-wide ${meta?.color ?? "text-slate-300"}`}>
                <span>{meta?.icon ?? "•"}</span>
                <span>{name}</span>
              </div>
              <p className="text-sm text-slate-300 leading-relaxed">
                {renderInline(body)}
                {streaming && isLast && (
                  <span className="inline-block w-0.5 h-3.5 bg-violet-400 animate-pulse ml-0.5 align-text-bottom" />
                )}
              </p>
            </div>
          );
        }
        const isLast = i === paragraphs.length - 1;
        return (
          <p key={i} className="text-sm text-slate-400 leading-relaxed px-1">
            {renderInline(para)}
            {streaming && isLast && (
              <span className="inline-block w-0.5 h-3.5 bg-violet-400 animate-pulse ml-0.5 align-text-bottom" />
            )}
          </p>
        );
      })}
    </div>
  );
}

interface FeedbackPanelProps {
  result: EvaluationResult;
  scenario: Scenario;
  onNext: () => void;
}

export function FeedbackPanel({ result, scenario, onNext }: FeedbackPanelProps) {
  const [analysisState, setAnalysisState] = useState<"idle" | "loading" | "done">("idle");
  const [analysisText, setAnalysisText] = useState("");
  const abortRef = useRef<AbortController | null>(null);

  async function handleAnalyze() {
    if (analysisState === "loading") return;
    setAnalysisState("loading");
    setAnalysisText("");
    abortRef.current = new AbortController();
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario, result }),
        signal: abortRef.current.signal,
      });
      if (!res.ok || !res.body) {
        setAnalysisText("분석 중 오류가 발생했습니다.");
        setAnalysisState("done");
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let accumulated = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        accumulated += decoder.decode(value, { stream: true });
        setAnalysisText(accumulated);
      }
      setAnalysisState("done");
    } catch (err: unknown) {
      if (err instanceof Error && err.name !== "AbortError") {
        setAnalysisText("분석 중 오류가 발생했습니다.");
        setAnalysisState("done");
      }
    }
  }

  const grade = GRADE_CONFIG[result.grade];
  const rangeData = scenario.type === "rfi"
    ? (rfiRanges.positions as Record<string, Record<string, Record<string, { open: number; fold: number }>>>)[scenario.position]?.[scenario.stackDepth] ?? {}
    : {};

  const isPostFlop = scenario.type === "flop" || scenario.type === "turn" || scenario.type === "river";
  const chosenLabel = (() => {
    if (result.chosenSize === "raise_allin") return "올인 (셔브)";
    if (result.chosenSize === "raise_1_3") return `오픈 레이즈 (${RFI_SIZE_LABELS.raise_1_3})`;
    if (result.chosenSize === "raise_1_2") return `오픈 레이즈 (${RFI_SIZE_LABELS.raise_1_2})`;
    if (result.chosenSize === "raise_2_3") return `오픈 레이즈 (${RFI_SIZE_LABELS.raise_2_3})`;
    if (result.chosenSize === "raise_min")   return "레이즈 (최소 2x)";
    if (result.chosenSize === "raise_std")   return "레이즈 (표준 3x)";
    if (result.chosenSize === "raise_pot")   return "레이즈 (팟)";
    if (result.chosenSize === "bet_33")  return "베팅 1/3 팟";
    if (result.chosenSize === "bet_50")  return "베팅 1/2 팟";
    if (result.chosenSize === "bet_67")  return "베팅 2/3 팟";
    if (result.chosenSize === "bet_100") return "베팅 풀팟";
    if (result.chosenAction === "check") return "체크";
    if (result.chosenAction === "fold" && scenario.position === "BB" && !scenario.facingAction) return "체크 (무료 진입)";
    if (result.chosenAction === "call" && scenario.opponentBetSize === "bet_allin") return "콜 (올인)";
    if (result.chosenAction === "raise" && isPostFlop) return "레이즈";
    return ACTION_LABELS[result.chosenAction] ?? result.chosenAction;
  })();

  return (
    <div className="flex flex-col gap-6 w-full max-w-lg mx-auto">
      {/* Board cards (post-flop only) */}
      {isPostFlop && scenario.board && (
        <div className="bg-slate-800 rounded-xl border border-slate-700 p-4 flex flex-col items-center gap-3">
          <BoardCards board={scenario.board} street={scenario.type as "flop" | "turn" | "river"} />
          {/* Hero hole cards */}
          <div className="flex flex-col items-center gap-1.5">
            <span className="text-xs text-slate-500 font-medium">나의 핸드</span>
            <HoleCards hand={scenario.hand} cards={scenario.heroCards} />
            <span className="text-sm font-bold text-white font-mono">
              {scenario.hand}
              {scenario.handStrengthLabel && (
                <span className="ml-2 text-slate-400 font-normal text-xs">· {scenario.handStrengthLabel}</span>
              )}
            </span>
          </div>
          <div className="flex gap-4 text-xs text-slate-400">
            <span>팟: <span className="text-white font-mono font-bold">{scenario.potSize}bb</span></span>
            <span>스택: <span className="text-white font-mono font-bold">{scenario.effectiveStack}bb</span></span>
            <span className={`font-bold ${scenario.isInPosition ? "text-emerald-400" : "text-amber-400"}`}>
              {scenario.isInPosition ? "IP" : "OOP"}
            </span>
            <span>{(scenario.numPlayers ?? 2) > 2 ? "멀티웨이" : "헤즈업"}</span>
          </div>

          {/* Monte Carlo equity + range percentile */}
          {(scenario.heroEquity !== undefined || scenario.rangePercentile !== undefined) && (
            <div className="w-full border-t border-slate-700/60 pt-3 flex flex-col gap-2">
              {scenario.heroEquity !== undefined && (() => {
                const eq = Math.round(scenario.heroEquity * 100);
                const eqColor = eq >= 65 ? "text-emerald-400" : eq >= 45 ? "text-amber-400" : "text-red-400";
                const barColor = eq >= 65 ? "bg-emerald-500" : eq >= 45 ? "bg-amber-500" : "bg-red-500";
                return (
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-400 font-medium">Monte Carlo 에퀴티</span>
                      <span className={`font-mono font-black text-sm ${eqColor}`}>{eq}%</span>
                    </div>
                    <div className="h-2 bg-slate-700 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full transition-all duration-700 ${barColor}`} style={{ width: `${eq}%` }} />
                    </div>
                    <p className="text-[10px] text-slate-500">
                      {eq >= 65 ? "강한 에퀴티 — 밸류 베팅 우선 고려" : eq >= 45 ? "중간 에퀴티 — 팟 컨트롤 전략 고려" : "약한 에퀴티 — 체크/폴드 라인 선호"}
                    </p>
                  </div>
                );
              })()}

              {scenario.rangePercentile !== undefined && (() => {
                const pct = Math.round(scenario.rangePercentile * 100);
                const topPct = 100 - pct;
                const rankColor = topPct <= 25 ? "text-emerald-400" : topPct <= 50 ? "text-amber-400" : "text-slate-400";
                return (
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-400 font-medium">레인지 내 핸드 위치</span>
                    <span className={`font-mono font-bold ${rankColor}`}>상위 {topPct}%</span>
                  </div>
                );
              })()}
            </div>
          )}
        </div>
      )}

      {/* Grade banner */}
      <div className={`rounded-xl border p-4 ${grade.bg}`}>
        <div className="flex items-center gap-3">
          <span className="text-3xl">{grade.emoji}</span>
          <div>
            <p className={`text-lg font-bold ${grade.color}`}>{grade.label}</p>
            <p className="text-slate-400 text-sm">
              내 선택: <span className="text-white font-medium">{chosenLabel}</span>
              {" "}(GTO 빈도: <span className="text-white font-medium">{Math.round(result.chosenFrequency * 100)}%</span>)
            </p>
          </div>
        </div>
      </div>

      {/* GTO breakdown */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
        <h3 className="text-sm font-semibold text-slate-300 mb-3">GTO 최적 전략</h3>
        <div className="flex flex-col gap-2.5">
          {buildGtoRows(result, scenario).map((row) => {
            const pct = Math.round(row.frequency * 100);
            const barColor =
              row.id === "shove" ? "bg-rose-500" :
              row.action === "fold" ? "bg-red-500" :
              row.action === "raise" || row.action === "threebet" || row.action === "open" ? "bg-emerald-500" :
              "bg-blue-500";

            return (
              <div key={row.id} className={`flex flex-col gap-1 px-3 py-2 rounded-lg border transition-colors ${
                row.isChosen
                  ? "bg-slate-700/60 border-yellow-500/50"
                  : pct === 0
                  ? "bg-slate-900/20 border-slate-800/40 opacity-50"
                  : "bg-slate-900/30 border-slate-700/40"
              }`}>
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={`text-sm font-bold ${row.isChosen ? "text-yellow-300" : pct === 0 ? "text-slate-600" : "text-slate-300"}`}>
                      {row.label}
                    </span>
                    {row.isChosen && (
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-yellow-500/20 text-yellow-400 border border-yellow-500/30">
                        내 선택
                      </span>
                    )}
                    {row.note && !row.isChosen && (
                      <span className={`text-[9px] px-1.5 py-0.5 rounded font-bold border ${
                        row.note === "비추천"
                          ? "bg-rose-900/40 text-rose-500 border-rose-800/50"
                          : "bg-slate-800/60 text-slate-600 border-slate-700/40"
                      }`}>
                        {row.note}
                      </span>
                    )}
                  </div>
                  <span className={`text-sm font-mono font-black ${
                    pct >= 70 ? "text-emerald-400" :
                    pct >= 30 ? "text-amber-400" :
                    pct > 0   ? "text-slate-300" :
                    "text-slate-600"
                  }`}>{pct}%</span>
                </div>
                <div className="h-2.5 bg-slate-700 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      pct === 0 ? "bg-slate-600/50" : barColor
                    }`}
                    style={{ width: `${Math.max(pct, pct > 0 ? 2 : 0)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {result.evLoss > 0 && (
          <p className="mt-3 text-xs text-slate-400">
            EV 손실: <span className="text-red-400 font-mono font-bold">-{result.evLoss}bb</span>
          </p>
        )}
      </div>

      {/* Explanation */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
        <h3 className="text-sm font-semibold text-slate-300 mb-3">해설</h3>
        <ExplanationContent text={result.explanation} />
      </div>

      {/* AI Analysis */}
      <div className="bg-slate-800 rounded-xl border border-slate-700 overflow-hidden">
        <div className="flex items-center justify-between px-4 py-3 border-b border-slate-700/60">
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-violet-400 uppercase tracking-wider">AI 분석</span>
            <span className="text-[10px] text-slate-500">GPT-4o mini 제공</span>
          </div>
          {analysisState === "idle" && (
            <button
              onClick={handleAnalyze}
              className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white transition-colors"
            >
              분석 보기
            </button>
          )}
          {analysisState === "loading" && (
            <span className="text-xs text-slate-400 flex items-center gap-1.5">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-violet-400 animate-pulse" />
              분석 중...
            </span>
          )}
          {analysisState === "done" && (
            <button
              onClick={() => { setAnalysisState("idle"); setAnalysisText(""); }}
              className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
            >
              닫기
            </button>
          )}
        </div>
        {analysisState === "idle" && (
          <div className="px-4 py-3">
            <p className="text-xs text-slate-500 leading-relaxed">
              이 핸드를 GTO 관점에서 심층 분석합니다. 핸드 강도, GTO 수치 근거, 선택 평가, 실전 팁을 제공합니다.
            </p>
          </div>
        )}
        {(analysisState === "loading" || analysisState === "done") && (
          <div className="px-4 py-4">
            <AnalysisContent text={analysisText} streaming={analysisState === "loading"} />
          </div>
        )}
      </div>

      {/* Range grid */}
      {scenario.type === "rfi" && Object.keys(rangeData).length > 0 && (
        <div className="bg-slate-800 rounded-xl border border-slate-700 p-4">
          <RangeGrid
            rangeData={rangeData}
            highlightHand={scenario.hand}
            title={`${scenario.position} 오픈 레인지 · ${scenario.stackDepth}`}
          />
        </div>
      )}

      <Button variant="primary" size="lg" onClick={onNext} className="w-full">
        다음 핸드 →
      </Button>
    </div>
  );
}
