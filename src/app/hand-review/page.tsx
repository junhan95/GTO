"use client";

import React, { useState, useMemo, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import type { SavedHandRecord, ReplayStep, ReplayPlayerState, SerializedCard } from "@/lib/replay";
import { HAND_HISTORY_KEY } from "@/lib/replay";

// ─── Card display ─────────────────────────────────────────────────────────────

const SUIT_SYMBOLS: Record<string, string> = {
  s: "♠", h: "♥", d: "♦", c: "♣",
  spades: "♠", hearts: "♥", diamonds: "♦", clubs: "♣", // legacy fallback
};
const SUIT_COLORS: Record<string, string> = {
  s: "text-slate-900", h: "text-red-600", d: "text-red-600", c: "text-slate-900",
  spades: "text-slate-900", hearts: "text-red-600", diamonds: "text-red-600", clubs: "text-slate-900",
};

// size variants: xs=24×34, sm=32×46, md=44×62
const CARD_SIZES = {
  xs: { w: 24, h: 34, rankSz: "text-[7px]",  suitSz: "text-[6px]",  bodySz: "text-[10px]" },
  sm: { w: 32, h: 46, rankSz: "text-[8px]",  suitSz: "text-[7px]",  bodySz: "text-sm"      },
  md: { w: 44, h: 62, rankSz: "text-[11px]", suitSz: "text-[9px]",  bodySz: "text-lg"      },
} as const;

type CardSize = keyof typeof CARD_SIZES;

function CardFace({ card, size = "sm" }: { card: SerializedCard; size?: CardSize }) {
  const sym = SUIT_SYMBOLS[card.suit] ?? card.suit;
  const col = SUIT_COLORS[card.suit] ?? "text-slate-900";
  const { w, h, rankSz, suitSz, bodySz } = CARD_SIZES[size];
  return (
    <div
      className="rounded bg-white border border-slate-200 shadow flex flex-col px-px py-px select-none overflow-hidden shrink-0"
      style={{ width: w, height: h }}
    >
      <div className={`font-black leading-none ${col} flex items-center`}>
        <span className={`text-slate-900 ${rankSz}`}>{card.rank}</span>
        <span className={suitSz}>{sym}</span>
      </div>
      <div className={`flex-1 flex items-center justify-center ${col} ${bodySz}`}>{sym}</div>
      <div className={`font-black leading-none rotate-180 ${col} flex items-center`}>
        <span className={`text-slate-900 ${rankSz}`}>{card.rank}</span>
        <span className={suitSz}>{sym}</span>
      </div>
    </div>
  );
}

function CardBack({ size = "sm" }: { size?: CardSize }) {
  const { w, h } = CARD_SIZES[size];
  return (
    <div
      className="rounded bg-gradient-to-br from-blue-800 to-blue-950 border border-blue-700 shadow flex items-center justify-center shrink-0"
      style={{ width: w, height: h }}
    >
      <span className="text-blue-500 text-[7px] font-bold">★</span>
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

// ─── Play tip generator ───────────────────────────────────────────────────────

interface PlayTip { label: string; text: string; type: "info" | "good" | "warn"; }

const RANK_ORDER = ["2","3","4","5","6","7","8","9","T","J","Q","K","A"];

function generatePlayTips(step: ReplayStep, prevStep: ReplayStep | null): PlayTip[] {
  const hero = step.players.find(p => p.isHero);
  if (!hero || hero.folded) return [];

  const tips: PlayTip[] = [];
  const { street, pot, currentBet, players, community } = step;
  const pos        = hero.position.toUpperCase();
  const toCall     = Math.max(0, currentBet - hero.bet);
  const activeCnt  = players.filter(p => !p.folded).length;

  // ── Pot odds (whenever hero faces a bet) ─────────────────────────────────
  if (toCall > 0) {
    const total   = pot + toCall;
    const odds    = Math.round((toCall / total) * 100);
    tips.push({
      label: "팟 오즈",
      text: `콜 비용 ${toCall.toFixed(1)}bb → 팟 오즈 ${odds}%. 수익적 콜을 위해 최소 ${odds}% 에쿼티가 필요합니다.`,
      type: "info",
    });
  }

  // ── Preflop ───────────────────────────────────────────────────────────────
  if (street === "preflop") {
    const latePos  = ["BTN","CO"].includes(pos);
    const earlyPos = ["UTG","UTG1","UTG2","LJ"].includes(pos);

    if (latePos) {
      tips.push({ label: "포지션", text: `${pos}(레이트 포지션)은 포스트플랍에서도 항상 IP를 유지합니다. 넓은 오픈 레인지(CO≈16%, BTN≈45%)로 어그레시브하게 플레이하세요.`, type: "good" });
    } else if (pos === "SB") {
      tips.push({ label: "SB 전략", text: "SB는 포스트플랍에서 항상 OOP입니다. 강한 핸드 위주로 3bet, 나머지는 폴드 또는 소형 완성 핸드에만 콜하세요.", type: "warn" });
    } else if (pos === "BB") {
      tips.push({ label: "BB 수비", text: "BB는 이미 1bb 투자되어 팟 오즈가 우수합니다. 적정 수비 레인지(vs 오픈 레이즈: ~35–40%)를 유지하세요.", type: "info" });
    } else if (earlyPos) {
      tips.push({ label: "얼리 포지션", text: `${pos}에서는 타이트한 레인지(≈13%)를 유지하세요. 뒤에 앉은 플레이어 수가 많아 핸드 강도가 중요합니다.`, type: "warn" });
    }

    // 3bet facing
    if (toCall > 0 && currentBet > 4) {
      tips.push({ label: "3bet 대응", text: "3bet에 직면 시: 프리미엄 핸드(QQ+, AKs)는 4bet, 미드 포켓·수티드 커넥터는 팟 오즈에 따라 콜, 나머지는 폴드를 고려하세요.", type: "info" });
    }

    // Multi-way pot warning
    if (activeCnt >= 4) {
      tips.push({ label: "멀티웨이", text: `${activeCnt}명 참여 — 블러프 효율이 낮아집니다. 넛 또는 강한 드로우 위주로 밸류를 추구하세요.`, type: "warn" });
    }
  }

  // ── Postflop ──────────────────────────────────────────────────────────────
  if ((street === "flop" || street === "turn" || street === "river") && community.length >= 3) {
    // Position detection: hero position relative to blinds
    const heroSeatIdx = players.findIndex(p => p.isHero);
    const sbIdx       = players.findIndex(p => p.position === "SB");
    const bbIdx       = players.findIndex(p => p.position === "BB");
    const blindLast   = Math.max(sbIdx, bbIdx);
    const ip          = heroSeatIdx > blindLast || blindLast === -1;

    if (toCall === 0) {
      tips.push(ip
        ? { label: "포지션 IP", text: "IP(인 포지션)입니다. 체크 백으로 팟 컨트롤 또는 베팅으로 에쿼티 보호 — 두 옵션 모두 가능합니다.", type: "good" }
        : { label: "포지션 OOP", text: "OOP(아웃 오브 포지션)입니다. 강한 핸드·세미블러프는 리드 벳, 미디엄 핸드는 체크-콜, 약한 핸드는 체크-폴드를 고려하세요.", type: "warn" }
      );
    }

    // Board texture
    const flop    = community.slice(0, 3);
    const suits3  = flop.map(c => c.suit);
    const uniqSuit = new Set(suits3).size;
    const rankVals = flop.map(c => RANK_ORDER.indexOf(c.rank));
    const spread   = Math.max(...rankVals) - Math.min(...rankVals);
    const isPaired = new Set(flop.map(c => c.rank)).size < 3;

    if (uniqSuit === 1) {
      tips.push({ label: "보드 텍스처", text: "모노톤(단색) 플랍 — 상대 플러시 드로우에 주의하세요. C-bet 빈도를 줄이고 레인지 어드밴티지를 고려하세요.", type: "warn" });
    } else if (uniqSuit === 2) {
      tips.push({ label: "보드 텍스처", text: "투톤 플랍 — 플러시 드로우 가능. 드로우를 가진 경우 세미블러프 벳이 효율적입니다.", type: "info" });
    } else if (isPaired) {
      tips.push({ label: "보드 텍스처", text: "페어드 보드 — 풀하우스·트립스 가능성이 있어 블러프 캐처 비중이 줄어듭니다. 밸류 핸드를 더 두텁게 베팅하세요.", type: "info" });
    } else if (spread <= 3) {
      tips.push({ label: "보드 텍스처", text: "연결된(connected) 보드 — 스트레이트 드로우가 많습니다. 드로우에 베팅하거나 상대 드로우를 차단하는 베팅을 고려하세요.", type: "info" });
    } else {
      tips.push({ label: "보드 텍스처", text: "레인보우·드라이 보드 — 드로우 걱정이 적어 밸류 베팅을 편하게 할 수 있는 보드입니다.", type: "good" });
    }

    // C-bet tip (was preflop aggressor?)
    if (street === "flop" && prevStep) {
      const prevHero = prevStep.players.find(p => p.isHero);
      if (prevHero?.lastAction?.startsWith("raise") || prevHero?.lastAction?.startsWith("레이즈")) {
        tips.push({ label: "C-bet", text: "프리플랍 어그레서입니다. C-bet은 IP에서 50–70%, OOP에서 33–50% 빈도를 기준으로 보드 텍스처에 맞게 조절하세요.", type: "info" });
      }
    }

    // River tip
    if (street === "river") {
      tips.push({ label: "리버 전략", text: "리버에서는 블러프:밸류 비율을 균형 있게 유지하세요. 팟 사이즈 벳 기준 블러프 허용 빈도는 약 33%입니다.", type: "info" });
    }
  }

  return tips.slice(0, 3);
}

// ─── What-if simulation ───────────────────────────────────────────────────────

/** Hero's recorded action at step `idx`, null if hero didn't act there. */
function getHeroAction(steps: ReplayStep[], idx: number): string | null {
  if (idx <= 0) return null;
  const prev = steps[idx - 1].players.find(p => p.isHero);
  const curr = steps[idx].players.find(p => p.isHero);
  if (!prev || !curr) return null;
  const a = curr.lastAction;
  if (a && a !== prev.lastAction && a !== "SB" && a !== "BB") return a;
  return null;
}

/** Alternative actions hero could take instead of the recorded one. */
function heroAlts(
  prevStep: ReplayStep,
  recorded: string,
): { label: string; action: string; amount: number }[] {
  const hero = prevStep.players.find(p => p.isHero)!;
  const toCall = prevStep.currentBet - hero.bet;
  const pot    = prevStep.pot;
  const alts: { label: string; action: string; amount: number }[] = [];
  if (toCall > 0) {
    if (!recorded.startsWith("fold"))  alts.push({ label: "폴드",                          action: "fold",  amount: 0 });
    if (!recorded.startsWith("call"))  alts.push({ label: `콜 ${toCall.toFixed(1)}bb`,      action: "call",  amount: toCall });
    const rt = Math.min(prevStep.currentBet * 2.5, hero.chips + hero.bet);
    if (rt > prevStep.currentBet && !recorded.startsWith("raise"))
      alts.push({ label: `레이즈 ${rt.toFixed(1)}bb`, action: "raise", amount: rt });
  } else {
    if (recorded !== "check") alts.push({ label: "체크", action: "check", amount: 0 });
    const ba = Math.round(pot * 0.6 * 2) / 2;
    if (ba > 0 && ba <= hero.chips && !recorded.startsWith("bet"))
      alts.push({ label: `벳 ${ba.toFixed(1)}bb`, action: "bet", amount: ba });
  }
  return alts;
}

/** All valid actions hero can take in the current what-if state. */
function heroOptions(
  players: ReplayPlayerState[],
  pot: number,
  currentBet: number,
  raiseCount: number,
): { label: string; action: string; amount: number }[] {
  const hero  = players.find(p => p.isHero)!;
  const toCall = currentBet - hero.bet;
  const opts: { label: string; action: string; amount: number }[] = [];
  if (toCall > 0) {
    opts.push({ label: "폴드", action: "fold", amount: 0 });
    opts.push({ label: `콜 ${toCall.toFixed(1)}bb`, action: "call", amount: toCall });
    if (raiseCount < 3) {
      const rt = Math.min(currentBet * 2.5, hero.chips + hero.bet);
      if (rt > currentBet) opts.push({ label: `레이즈 ${rt.toFixed(1)}bb`, action: "raise", amount: rt });
    }
  } else {
    opts.push({ label: "체크", action: "check", amount: 0 });
    if (raiseCount < 3) {
      const ba = Math.round(pot * 0.6 * 2) / 2;
      if (ba > 0 && ba <= hero.chips) opts.push({ label: `벳 ${ba.toFixed(1)}bb`, action: "bet", amount: ba });
    }
  }
  return opts;
}

interface WifState {
  players:     ReplayPlayerState[];
  pot:         number;
  currentBet:  number;
  street:      string;
  community:   SerializedCard[];
  queue:       number[];   // IDs of players who still need to act this street
  raiseCount:  number;
  steps:       ReplayStep[];
  viewIdx:     number;
  pendingHero: boolean;
  done:        boolean;
}

function wifCloneP(ps: ReplayPlayerState[]): ReplayPlayerState[] {
  return ps.map(p => ({ ...p, holeCards: p.holeCards ? [...p.holeCards] as [SerializedCard, SerializedCard] : null }));
}

function wifToStep(w: WifState, lines: string[]): ReplayStep {
  return { street: w.street, community: [...w.community], pot: w.pot, currentBet: w.currentBet, players: wifCloneP(w.players), newLogLines: lines };
}

function wifApply(w: WifState, actorId: number, action: string, amount: number): WifState {
  const nw = { ...w, players: wifCloneP(w.players), queue: [...w.queue] };
  const p  = nw.players.find(pl => pl.id === actorId)!;

  if (action === "fold") {
    p.folded = true; p.lastAction = "fold";
  } else if (action === "check") {
    p.lastAction = "체크";
  } else if (action === "call") {
    const tc = Math.min(nw.currentBet - p.bet, p.chips);
    p.chips -= tc; nw.pot += tc; p.bet += tc;
    if (p.chips <= 0) p.isAllIn = true;
    p.lastAction = "콜";
  } else if (action === "raise") {
    const add = Math.min(amount - p.bet, p.chips);
    p.chips -= add; nw.pot += add; p.bet += add;
    nw.currentBet = p.bet; nw.raiseCount++;
    if (p.chips <= 0) p.isAllIn = true;
    p.lastAction = `레이즈 ${amount.toFixed(1)}`;
    // re-open action for everyone else
    nw.queue = nw.players.filter(pl => pl.id !== actorId && !pl.folded && !pl.isAllIn).map(pl => pl.id);
    return nw;
  } else if (action === "bet") {
    const add = Math.min(amount, p.chips);
    p.chips -= add; nw.pot += add; p.bet = add;
    nw.currentBet = add; nw.raiseCount++;
    if (p.chips <= 0) p.isAllIn = true;
    p.lastAction = `벳 ${amount.toFixed(1)}`;
    nw.queue = nw.players.filter(pl => pl.id !== actorId && !pl.folded && !pl.isAllIn).map(pl => pl.id);
    return nw;
  }

  nw.queue = nw.queue.filter(id => id !== actorId);
  return nw;
}

function wifNextStreet(w: WifState, origSteps: ReplayStep[]): WifState {
  const order = ["preflop", "flop", "turn", "river", "showdown"];
  const next  = order[order.indexOf(w.street) + 1] ?? "showdown";
  const nw    = { ...w, players: wifCloneP(w.players), steps: [...w.steps] };

  if (next === "showdown") {
    nw.street = "showdown"; nw.done = true;
    nw.steps.push(wifToStep(nw, ["--- 쇼다운 ---"]));
    nw.viewIdx = nw.steps.length - 1;
    return nw;
  }

  const origComm = origSteps.find(s => s.street === next)?.community ?? w.community;
  nw.street = next; nw.community = origComm; nw.currentBet = 0; nw.raiseCount = 0;
  nw.players.forEach(p => { if (!p.folded) { p.bet = 0; p.lastAction = ""; } });
  nw.queue = nw.players.filter(p => !p.folded && !p.isAllIn).map(p => p.id);
  nw.steps.push(wifToStep(nw, [`--- ${STREET_KO[next] ?? next} ---`]));
  return nw;
}

/** Auto-advance AI actions until hero must act or hand ends. */
function wifAdvance(w: WifState, origSteps: ReplayStep[]): WifState {
  let cur = { ...w, players: wifCloneP(w.players), queue: [...w.queue], steps: [...w.steps], pendingHero: false };

  for (let guard = 0; guard < 80; guard++) {
    const active = cur.players.filter(p => !p.folded);
    if (active.length <= 1) {
      cur.done = true;
      if (active.length === 1) {
        const ps    = wifCloneP(cur.players);
        const wi    = ps.findIndex(p => !p.folded);
        ps[wi].chips += cur.pot;
        cur.players = ps;
        cur.steps.push(wifToStep(cur, [`(가상) ${ps[wi].position} 승리 (${cur.pot.toFixed(1)}bb)`]));
        cur.viewIdx = cur.steps.length - 1;
      }
      break;
    }

    if (cur.queue.length === 0) {
      const nonAllIn = cur.players.filter(p => !p.folded && !p.isAllIn);
      if (nonAllIn.every(p => p.bet === cur.currentBet) || nonAllIn.length <= 1) {
        cur = wifNextStreet(cur, origSteps);
        if (cur.done) break;
        continue;
      }
      break;
    }

    const actorId = cur.queue[0];
    const actor   = cur.players.find(p => p.id === actorId)!;

    if (actor.folded || actor.isAllIn) { cur = { ...cur, queue: cur.queue.filter(id => id !== actorId) }; continue; }
    if (actor.isHero)  { cur.pendingHero = true; break; }

    // Simple AI logic
    const toCall = cur.currentBet - actor.bet;
    let action: string, amount = 0;
    if (toCall > 0) {
      action = Math.random() > 0.3 ? "call" : "fold";
      amount = toCall;
    } else {
      action = cur.raiseCount === 0 && Math.random() < 0.2 ? "bet" : "check";
      amount = action === "bet" ? Math.min(Math.round(cur.pot * 0.6 * 2) / 2, actor.chips) : 0;
    }

    const log = [`(가상) ${actor.position} ${action === "call" ? "콜" : action === "fold" ? "폴드" : action === "check" ? "체크" : `벳 ${amount.toFixed(1)}`}${amount > 0 && action === "call" ? ` ${amount.toFixed(1)}` : ""}`];
    cur = wifApply(cur, actorId, action, amount);
    cur.steps = [...cur.steps, wifToStep(cur, log)];
    cur.viewIdx = cur.steps.length - 1;
  }

  return cur;
}

/** Start a what-if branch from the state just before hero's recorded action. */
function wifStart(prevStep: ReplayStep, heroAction: string, heroAmount: number, origSteps: ReplayStep[]): WifState {
  const heroIdx = prevStep.players.findIndex(p => p.isHero);
  const n       = prevStep.players.length;
  const initQ: number[] = [];
  for (let i = 1; i < n; i++) {
    const pl = prevStep.players[(heroIdx + i) % n];
    if (!pl.folded && !pl.isAllIn) initQ.push(pl.id);
  }

  let w: WifState = {
    players: wifCloneP(prevStep.players), pot: prevStep.pot, currentBet: prevStep.currentBet,
    street: prevStep.street, community: [...prevStep.community],
    queue: initQ, raiseCount: 0,
    steps: [{ ...prevStep, newLogLines: [] }], viewIdx: 0, pendingHero: false, done: false,
  };

  const heroPlayer = w.players.find(p => p.isHero)!;
  const heroLabel  = heroAction === "fold" ? "폴드" : heroAction === "call" ? "콜" : heroAction === "check" ? "체크" : heroAction === "raise" ? `레이즈 ${heroAmount.toFixed(1)}` : `벳 ${heroAmount.toFixed(1)}`;
  w = wifApply(w, heroPlayer.id, heroAction, heroAmount);
  w.steps = [...w.steps, wifToStep(w, [`(가상) 나 ${heroLabel}`])];
  w = wifAdvance(w, origSteps);
  return w;
}

// ─── Oval seat layout ─────────────────────────────────────────────────────────

function seatPositions(n: number) {
  return Array.from({ length: n }, (_, i) => {
    const angle = ((-90 + (i * 360) / n) * Math.PI) / 180;
    return { x: 50 + 40 * Math.cos(angle), y: 50 + 34 * Math.sin(angle) };
  });
}

// ─── Table viewer ─────────────────────────────────────────────────────────────

function ReplayTable({ step, showAllCards }: { step: ReplayStep; showAllCards: boolean }) {
  const positions = seatPositions(step.players.length);

  return (
    <div className="max-w-xl mx-auto w-full p-4">
      <div className="relative w-full" style={{ paddingBottom: "65%" }}>
        <div className="absolute inset-0">
          {/* Felt */}
          <div className="absolute inset-[20%] rounded-[50%] bg-emerald-900 border-[3px] border-emerald-700/60 shadow-inner flex flex-col items-center justify-center gap-1.5">
            {/* Community cards */}
            {step.community.length > 0 && (
              <div className="flex gap-0.5 flex-wrap justify-center">
                {step.community.map((c, i) => (
                  <CardFace key={i} card={c} size="xs" />
                ))}
              </div>
            )}
            {/* Pot label */}
            <span className="text-[10px] font-bold text-yellow-300 bg-black/30 px-1.5 py-0.5 rounded-full">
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
                        <CardFace card={p.holeCards[0]} size="xs" />
                        <CardFace card={p.holeCards[1]} size="xs" />
                      </>
                    ) : (
                      <>
                        <CardBack size="xs" />
                        <CardBack size="xs" />
                      </>
                    )
                  ) : (
                    <div style={{ width: 52, height: 34 }} />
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

// ─── AI review renderer ───────────────────────────────────────────────────────

const SECTION_THEMES = [
  { bg: "bg-violet-950/50", border: "border-l-violet-500",  badge: "bg-violet-800/70 text-violet-200 border-violet-700/60",  title: "text-violet-200",  dot: "text-violet-500"  },
  { bg: "bg-blue-950/50",   border: "border-l-blue-500",    badge: "bg-blue-800/70 text-blue-200 border-blue-700/60",        title: "text-blue-200",    dot: "text-blue-500"    },
  { bg: "bg-emerald-950/50",border: "border-l-emerald-500", badge: "bg-emerald-800/70 text-emerald-200 border-emerald-700/60",title: "text-emerald-200", dot: "text-emerald-500" },
  { bg: "bg-amber-950/50",  border: "border-l-amber-500",   badge: "bg-amber-800/70 text-amber-200 border-amber-700/60",    title: "text-amber-200",   dot: "text-amber-500"   },
  { bg: "bg-rose-950/50",   border: "border-l-rose-500",    badge: "bg-rose-800/70 text-rose-200 border-rose-700/60",       title: "text-rose-200",    dot: "text-rose-500"    },
  { bg: "bg-sky-950/50",    border: "border-l-sky-500",     badge: "bg-sky-800/70 text-sky-200 border-sky-700/60",          title: "text-sky-200",     dot: "text-sky-500"     },
] as const;

function renderInline(text: string, accentClass = "text-white"): React.ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith("**") && part.endsWith("**")
      ? <strong key={i} className={`font-black ${accentClass}`}>{part.slice(2, -2)}</strong>
      : part
  );
}

function renderAiReview(text: string): React.ReactNode {
  const lines = text.split("\n");
  let currentTheme = SECTION_THEMES[0];
  const nodes: React.ReactNode[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    // Section header: **[N] Title**
    const secMatch = line.match(/^\*\*\[(\d+)\]\s+(.+?)\*\*\s*$/);
    if (secMatch) {
      const num = parseInt(secMatch[1], 10);
      const t = SECTION_THEMES[Math.min(num - 1, SECTION_THEMES.length - 1)];
      currentTheme = t;
      nodes.push(
        <div key={i} className={`mt-6 first:mt-0 flex items-center gap-2.5 px-3 py-2.5 rounded-xl border-l-4 ${t.border} ${t.bg}`}>
          <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border shrink-0 ${t.badge}`}>{num}</span>
          <span className={`text-sm font-black tracking-tight ${t.title}`}>{secMatch[2]}</span>
        </div>
      );
      continue;
    }

    // Bold-only line (e.g. section title variant without brackets)
    const boldOnly = line.match(/^\*\*(.+?)\*\*\s*$/);
    if (boldOnly) {
      nodes.push(
        <p key={i} className={`mt-4 font-black text-sm ${currentTheme.title}`}>{boldOnly[1]}</p>
      );
      continue;
    }

    // List item
    if (line.startsWith("- ")) {
      nodes.push(
        <div key={i} className="flex items-start gap-2 pl-1">
          <span className={`shrink-0 mt-[3px] text-[10px] font-black ${currentTheme.dot}`}>▸</span>
          <span className="text-[13px] text-slate-300 leading-relaxed">{renderInline(line.slice(2), currentTheme.title)}</span>
        </div>
      );
      continue;
    }

    // Empty line
    if (line.trim() === "") {
      nodes.push(<div key={i} className="h-1.5" />);
      continue;
    }

    // Regular paragraph
    nodes.push(
      <p key={i} className="text-[13px] text-slate-300 leading-relaxed">{renderInline(line, currentTheme.title)}</p>
    );
  }

  return <div className="flex flex-col gap-1.5">{nodes}</div>;
}

// ─── Main page ────────────────────────────────────────────────────────────────

export default function HandReviewPage() {
  const [hands, setHands]         = useState<SavedHandRecord[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stepIdx, setStepIdx]     = useState(0);
  const [showAllCards, setShowAllCards] = useState(true);
  const [mounted, setMounted]     = useState(false);
  const [whatIf, setWhatIf]       = useState<WifState | null>(null);
  const [filterResult, setFilterResult] = useState<"all" | "win" | "loss">("all");
  const [sortByBb, setSortByBb]   = useState(false);
  const [showAiReview, setShowAiReview] = useState(false);
  const [aiReviewLoading, setAiReviewLoading] = useState(false);
  const [aiReviewText, setAiReviewText] = useState("");
  const aiReviewAbortRef = useRef<AbortController | null>(null);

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

  const displayHands = useMemo(() => {
    const heroWon = (h: SavedHandRecord) => {
      const heroId = h.steps.find(s => s.players.some(p => p.isHero))
        ?.players.find(p => p.isHero)?.id ?? 0;
      return h.result.some(r => r.winnerId === heroId);
    };
    let result = [...hands];
    if (filterResult === "win")  result = result.filter(h =>  heroWon(h));
    if (filterResult === "loss") result = result.filter(h => !heroWon(h));
    if (sortByBb) result.sort((a, b) => b.result.reduce((s, r) => s + r.amount, 0) - a.result.reduce((s, r) => s + r.amount, 0));
    return result;
  }, [hands, filterResult, sortByBb]);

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
    setWhatIf(null);
  }, []);

  const jumpToStreet = useCallback((street: string) => {
    if (!selectedHand) return;
    const idx = firstStepIdxOfStreet(selectedHand.steps, street);
    if (idx >= 0) setStepIdx(idx);
  }, [selectedHand]);

  const totalSteps = selectedHand?.steps.length ?? 0;

  const prev = useCallback(() => setStepIdx(i => Math.max(0, i - 1)), []);
  const next = useCallback(() => setStepIdx(i => Math.min(totalSteps - 1, i + 1)), [totalSteps]);

  // Keyboard navigation (disabled while in what-if mode)
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!selectedHand || whatIf) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown") next();
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp") prev();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selectedHand, next, prev, whatIf]);

  // ── What-if detection & handlers ────────────────────────────────────────────
  const heroActionHere = useMemo(
    () => selectedHand ? getHeroAction(selectedHand.steps, stepIdx) : null,
    [selectedHand, stepIdx],
  );
  const altActions = useMemo(
    () => heroActionHere && selectedHand ? heroAlts(selectedHand.steps[stepIdx - 1], heroActionHere) : [],
    [heroActionHere, selectedHand, stepIdx],
  );

  const startWhatIf = useCallback((action: string, amount: number) => {
    if (!selectedHand || stepIdx < 1) return;
    setWhatIf(wifStart(selectedHand.steps[stepIdx - 1], action, amount, selectedHand.steps));
  }, [selectedHand, stepIdx]);

  const exitWhatIf = useCallback(() => setWhatIf(null), []);

  const wifHeroAct = useCallback((action: string, amount: number) => {
    if (!whatIf || !selectedHand) return;
    const heroId    = whatIf.players.find(p => p.isHero)!.id;
    const heroLabel = action === "fold" ? "폴드" : action === "call" ? "콜" : action === "check" ? "체크" : action === "raise" ? `레이즈 ${amount.toFixed(1)}` : `벳 ${amount.toFixed(1)}`;
    let nw = wifApply(whatIf, heroId, action, amount);
    nw.steps = [...nw.steps, wifToStep(nw, [`(가상) 나 ${heroLabel}`])];
    nw = wifAdvance(nw, selectedHand.steps);
    setWhatIf(nw);
  }, [whatIf, selectedHand]);

  const wifGoTo = useCallback((idx: number) => {
    if (!whatIf) return;
    setWhatIf({ ...whatIf, viewIdx: idx });
  }, [whatIf]);

  // What-if log accumulation
  const wifLog = useMemo(() => {
    if (!whatIf) return [];
    const lines: string[] = [];
    for (let i = 1; i <= whatIf.viewIdx && i < whatIf.steps.length; i++) {
      lines.push(...whatIf.steps[i].newLogLines);
    }
    return lines;
  }, [whatIf]);

  // Play tips for current display step
  const playTips = useMemo(() => {
    const displayStep = whatIf ? whatIf.steps[whatIf.viewIdx] : currentStep;
    if (!displayStep) return [];
    const prevStep = whatIf
      ? (whatIf.viewIdx > 0 ? whatIf.steps[whatIf.viewIdx - 1] : null)
      : (stepIdx > 0 ? selectedHand?.steps[stepIdx - 1] ?? null : null);
    return generatePlayTips(displayStep, prevStep);
  }, [whatIf, currentStep, stepIdx, selectedHand]);

  // Current display step (normal replay or what-if)
  const wifCurrentStep = whatIf ? whatIf.steps[whatIf.viewIdx] : null;
  const wifOptions = whatIf?.pendingHero && !whatIf.done
    ? heroOptions(whatIf.players, whatIf.pot, whatIf.currentBet, whatIf.raiseCount)
    : [];

  const clearHistory = useCallback(() => {
    if (!confirm("저장된 핸드 기록을 모두 삭제할까요?")) return;
    localStorage.removeItem(HAND_HISTORY_KEY);
    setHands([]);
    setSelectedId(null);
    setStepIdx(0);
  }, []);

  const handleAiReview = useCallback(async () => {
    if (!selectedHand) return;
    const firstStep = selectedHand.steps[0];
    const lastStep  = selectedHand.steps[selectedHand.steps.length - 1];
    const heroPlayer = firstStep?.players.find(p => p.isHero);
    const heroId     = heroPlayer?.id ?? 0;
    const heroWon    = selectedHand.result.some(r => r.winnerId === heroId);
    const totalPot   = selectedHand.result.reduce((s, r) => s + r.amount, 0);
    const handName   = selectedHand.result.find(r => r.winnerId === heroId)?.handName
      ?? selectedHand.result[0]?.handName ?? "";

    const heroCards = heroPlayer?.holeCards
      ? [
          `${heroPlayer.holeCards[0].rank}${SUIT_SYMBOLS[heroPlayer.holeCards[0].suit] ?? heroPlayer.holeCards[0].suit}`,
          `${heroPlayer.holeCards[1].rank}${SUIT_SYMBOLS[heroPlayer.holeCards[1].suit] ?? heroPlayer.holeCards[1].suit}`,
        ]
      : [];
    const community = lastStep.community.map(
      c => `${c.rank}${SUIT_SYMBOLS[c.suit] ?? c.suit}`
    );
    const log: string[] = [];
    for (const step of selectedHand.steps) log.push(...step.newLogLines);
    const startStack = heroPlayer?.chips ?? 100;

    setShowAiReview(true);
    setAiReviewText("");
    setAiReviewLoading(true);
    aiReviewAbortRef.current?.abort();
    const controller = new AbortController();
    aiReviewAbortRef.current = controller;

    try {
      const res = await fetch("/api/analyze-game", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          heroCards,
          heroPosition: heroPlayer?.position ?? "",
          community,
          log,
          heroWon,
          handName,
          totalPot,
          startStack,
        }),
      });
      if (!res.ok) throw new Error("API 오류");
      const reader = res.body?.getReader();
      if (!reader) throw new Error("스트림 없음");
      const decoder = new TextDecoder();
      let text = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        text += decoder.decode(value, { stream: true });
        setAiReviewText(text);
      }
    } catch (err: unknown) {
      if (err instanceof Error && err.name !== "AbortError") {
        setAiReviewText("AI 분석 중 오류가 발생했습니다. API 키를 확인하세요.");
      }
    } finally {
      setAiReviewLoading(false);
    }
  }, [selectedHand]);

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
          {/* Header + filter/sort buttons */}
          <div className="flex items-center justify-between px-1 gap-1">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest shrink-0">플레이 기록</p>
            <div className="flex gap-1">
              <button
                onClick={() => setFilterResult(v => v === "win" ? "all" : "win")}
                className={`px-1.5 py-0.5 text-[9px] font-black rounded-md border transition-all ${
                  filterResult === "win"
                    ? "bg-emerald-700 border-emerald-500 text-white"
                    : "bg-slate-800 border-slate-700 text-slate-400 hover:border-emerald-700/60 hover:text-emerald-400"
                }`}
              >WIN</button>
              <button
                onClick={() => setFilterResult(v => v === "loss" ? "all" : "loss")}
                className={`px-1.5 py-0.5 text-[9px] font-black rounded-md border transition-all ${
                  filterResult === "loss"
                    ? "bg-rose-800 border-rose-600 text-white"
                    : "bg-slate-800 border-slate-700 text-slate-400 hover:border-rose-700/60 hover:text-rose-400"
                }`}
              >LOSS</button>
              <button
                onClick={() => setSortByBb(v => !v)}
                className={`px-1.5 py-0.5 text-[9px] font-black rounded-md border transition-all ${
                  sortByBb
                    ? "bg-amber-700 border-amber-500 text-white"
                    : "bg-slate-800 border-slate-700 text-slate-400 hover:border-amber-700/60 hover:text-amber-400"
                }`}
              >정렬</button>
            </div>
          </div>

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
              {displayHands.length === 0 ? (
                <p className="text-xs text-slate-600 italic text-center py-6">해당하는 핸드 없음</p>
              ) : (
                displayHands.map(h => (
                  <HandListCard
                    key={h.id}
                    record={h}
                    selected={h.id === selectedId}
                    onClick={() => selectHand(h.id)}
                  />
                ))
              )}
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
                  {/* AI 복기 button */}
                  <button
                    onClick={handleAiReview}
                    disabled={aiReviewLoading}
                    className={`flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-lg border transition-all ${
                      aiReviewLoading
                        ? "bg-violet-900/30 border-violet-700/40 text-violet-400/50 cursor-not-allowed"
                        : "bg-violet-900/40 border-violet-700/60 text-violet-300 hover:bg-violet-800/50 hover:border-violet-600 active:scale-95"
                    }`}
                  >
                    {aiReviewLoading ? (
                      <>
                        <span className="animate-spin inline-block w-3 h-3 border border-violet-400 border-t-transparent rounded-full" />
                        <span>분석 중...</span>
                      </>
                    ) : (
                      <>
                        <span>✦</span>
                        <span>AI 복기</span>
                      </>
                    )}
                  </button>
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

              {/* Table — shows normal replay OR what-if current step */}
              {(currentStep || wifCurrentStep) && (
                <div className={`rounded-2xl border overflow-hidden transition-colors ${whatIf ? "bg-amber-950/15 border-amber-800/40" : "bg-slate-900/50 border-slate-800"}`}>
                  {whatIf && (
                    <div className="flex items-center justify-between px-4 py-2 border-b border-amber-800/30 bg-amber-950/20">
                      <span className="text-[10px] font-black text-amber-400 uppercase tracking-wider">가상 시나리오 진행 중</span>
                      <button onClick={exitWhatIf} className="text-[10px] text-slate-500 hover:text-white transition-colors px-2 py-0.5 rounded border border-slate-700 hover:border-slate-500">
                        ✕ 복기로 돌아가기
                      </button>
                    </div>
                  )}
                  <ReplayTable
                    step={(wifCurrentStep ?? currentStep)!}
                    showAllCards={whatIf ? true : showAllCards}
                  />
                </div>
              )}

              {/* What-if: hero action buttons */}
              {whatIf && whatIf.pendingHero && !whatIf.done && wifOptions.length > 0 && (
                <div className="flex flex-col gap-2 bg-amber-950/20 border border-amber-800/40 rounded-2xl px-4 py-3">
                  <p className="text-[10px] font-bold text-amber-400 uppercase tracking-wider">행동 선택 (가상)</p>
                  <div className="flex gap-2 flex-wrap">
                    {wifOptions.map(opt => (
                      <button
                        key={opt.action}
                        onClick={() => wifHeroAct(opt.action, opt.amount)}
                        className={`px-4 py-2 text-xs font-black rounded-xl border transition-all active:scale-95 ${
                          opt.action === "fold"
                            ? "bg-red-900/40 border-red-700/50 text-red-300 hover:bg-red-800/50"
                            : opt.action === "check" || opt.action === "call"
                            ? "bg-blue-900/40 border-blue-700/50 text-blue-300 hover:bg-blue-800/50"
                            : "bg-emerald-900/40 border-emerald-700/50 text-emerald-300 hover:bg-emerald-800/50"
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* What-if: done banner */}
              {whatIf && whatIf.done && (
                <div className="flex items-center justify-between px-4 py-2.5 bg-amber-950/20 border border-amber-800/40 rounded-2xl">
                  <span className="text-xs font-bold text-amber-300">가상 핸드 종료</span>
                  <button onClick={exitWhatIf} className="text-xs font-bold text-emerald-400 hover:text-emerald-300 transition-colors">
                    복기로 돌아가기 →
                  </button>
                </div>
              )}

              {/* Normal replay: hero decision panel (not in what-if mode) */}
              {!whatIf && heroActionHere && altActions.length > 0 && (
                <div className="flex flex-col gap-2 bg-slate-800/40 border border-slate-700/50 rounded-2xl px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">다른 선택 해보기</span>
                    <span className="text-[10px] text-slate-600">— 이 시점에서 다른 행동을 선택하면 어떻게 됐을지 시뮬레이션합니다</span>
                  </div>
                  <div className="flex gap-2 flex-wrap">
                    {altActions.map(alt => (
                      <button
                        key={alt.action}
                        onClick={() => startWhatIf(alt.action, alt.amount)}
                        className={`px-3 py-1.5 text-xs font-black rounded-xl border transition-all active:scale-95 ${
                          alt.action === "fold"
                            ? "bg-red-950/30 border-red-800/50 text-red-400 hover:bg-red-900/40"
                            : alt.action === "check" || alt.action === "call"
                            ? "bg-blue-950/30 border-blue-800/50 text-blue-400 hover:bg-blue-900/40"
                            : "bg-emerald-950/30 border-emerald-800/50 text-emerald-400 hover:bg-emerald-900/40"
                        }`}
                      >
                        {alt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Navigation — what-if OR normal */}
              {whatIf ? (
                <div className="flex flex-col gap-2 bg-amber-950/10 border border-amber-800/30 rounded-2xl px-4 py-3">
                  <input
                    type="range"
                    min={0}
                    max={Math.max(0, whatIf.steps.length - 1)}
                    value={whatIf.viewIdx}
                    onChange={e => wifGoTo(Number(e.target.value))}
                    className="w-full accent-amber-500 cursor-pointer"
                  />
                  <div className="flex gap-2">
                    <button onClick={() => wifGoTo(0)} disabled={whatIf.viewIdx === 0}
                      className="px-3 py-2 text-xs font-bold rounded-xl bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30 hover:bg-slate-700 transition-all active:scale-95">⏮</button>
                    <button onClick={() => wifGoTo(whatIf.viewIdx - 1)} disabled={whatIf.viewIdx === 0}
                      className="flex-1 py-2 text-xs font-bold rounded-xl bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30 hover:bg-slate-700 transition-all active:scale-95">← 이전</button>
                    <button onClick={() => wifGoTo(whatIf.viewIdx + 1)} disabled={whatIf.viewIdx >= whatIf.steps.length - 1}
                      className="flex-1 py-2 text-xs font-bold rounded-xl bg-amber-800/50 border border-amber-700/50 text-amber-200 disabled:opacity-30 hover:bg-amber-700/50 transition-all active:scale-95">다음 →</button>
                    <button onClick={() => wifGoTo(whatIf.steps.length - 1)} disabled={whatIf.viewIdx >= whatIf.steps.length - 1}
                      className="px-3 py-2 text-xs font-bold rounded-xl bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30 hover:bg-slate-700 transition-all active:scale-95">⏭</button>
                  </div>
                  <p className="text-center text-[10px] text-amber-800/80">{whatIf.viewIdx + 1} / {whatIf.steps.length} 단계 (가상)</p>
                </div>
              ) : (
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
                    <button onClick={() => setStepIdx(0)} disabled={stepIdx === 0} title="처음으로"
                      className="px-3 py-2 text-xs font-bold rounded-xl bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30 hover:bg-slate-700 transition-all active:scale-95">⏮</button>
                    <button onClick={prev} disabled={stepIdx === 0}
                      className="flex-1 py-2 text-xs font-bold rounded-xl bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30 hover:bg-slate-700 transition-all active:scale-95">← 이전</button>
                    <button onClick={next} disabled={stepIdx >= totalSteps - 1}
                      className="flex-1 py-2 text-xs font-bold rounded-xl bg-emerald-800/60 border border-emerald-700/50 text-emerald-200 disabled:opacity-30 hover:bg-emerald-700/60 transition-all active:scale-95">다음 →</button>
                    <button onClick={() => setStepIdx(totalSteps - 1)} disabled={stepIdx >= totalSteps - 1} title="마지막으로"
                      className="px-3 py-2 text-xs font-bold rounded-xl bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-30 hover:bg-slate-700 transition-all active:scale-95">⏭</button>
                  </div>
                  <p className="text-center text-[10px] text-slate-600">키보드 ← → 로도 이동 가능</p>
                </div>
              )}

              {/* Three-column bottom panel */}
              <div className="grid md:grid-cols-3 gap-4">
                {/* Action log — shows what-if log when in what-if mode */}
                <div className={`border rounded-2xl p-4 flex flex-col gap-2 ${whatIf ? "bg-amber-950/10 border-amber-800/30" : "bg-slate-900/40 border-slate-800"}`}>
                  <p className={`text-[10px] font-bold uppercase tracking-wider ${whatIf ? "text-amber-500" : "text-slate-500"}`}>
                    {whatIf ? "가상 액션 로그" : "액션 로그"}
                  </p>
                  <div className="flex flex-col gap-0.5 max-h-48 overflow-y-auto">
                    {(whatIf ? wifLog : logSoFar).length === 0 ? (
                      <p className="text-xs text-slate-600 italic">아직 액션 없음</p>
                    ) : (
                      (whatIf ? wifLog : logSoFar).map((line, i, arr) => {
                        const isStreetHeader = line.startsWith("---");
                        const isHandStart    = line.startsWith("핸드 #");
                        const isLatest       = i === arr.length - 1;
                        const isWhatIf       = line.startsWith("(가상)");
                        return (
                          <div
                            key={i}
                            className={`text-xs px-2 py-0.5 rounded leading-relaxed ${
                              isStreetHeader
                                ? "text-amber-400 font-bold bg-amber-950/30 border-l-2 border-amber-700/60"
                                : isHandStart
                                ? "text-slate-500 font-medium"
                                : isWhatIf && isLatest
                                ? "text-amber-200 bg-amber-950/30 border border-amber-900/50"
                                : isWhatIf
                                ? "text-amber-400/70"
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

                {/* Play tips */}
                <div className="bg-slate-900/40 border border-slate-800 rounded-2xl p-4 flex flex-col gap-2">
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">플레이 팁</p>
                  {playTips.length === 0 ? (
                    <p className="text-xs text-slate-600 italic">이 시점에서는 팁이 없습니다.</p>
                  ) : (
                    <div className="flex flex-col gap-2.5">
                      {playTips.map((tip, i) => (
                        <div key={i} className={`flex flex-col gap-0.5 px-2.5 py-2 rounded-xl border-l-2 ${
                          tip.type === "good"
                            ? "bg-emerald-950/30 border-emerald-600/60"
                            : tip.type === "warn"
                            ? "bg-amber-950/30 border-amber-600/60"
                            : "bg-blue-950/20 border-blue-700/50"
                        }`}>
                          <span className={`text-[9px] font-black uppercase tracking-wider ${
                            tip.type === "good" ? "text-emerald-400" : tip.type === "warn" ? "text-amber-400" : "text-blue-400"
                          }`}>
                            {tip.label}
                          </span>
                          <span className="text-[11px] text-slate-300 leading-relaxed">{tip.text}</span>
                        </div>
                      ))}
                    </div>
                  )}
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

      {/* AI 복기 modal */}
      {showAiReview && (
        <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="w-full max-w-2xl bg-slate-900 border border-violet-800/50 rounded-2xl shadow-2xl my-8 flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-800 shrink-0">
              <div className="flex items-center gap-3">
                <span className="text-violet-300 font-black text-sm">✦ AI 복기</span>
                {selectedHand && (
                  <span className="text-[10px] text-slate-500 bg-slate-800 px-2 py-0.5 rounded-full border border-slate-700">
                    핸드 #{selectedHand.handNum}
                  </span>
                )}
                {aiReviewLoading && (
                  <span className="flex items-center gap-1.5 text-[10px] text-violet-400/70">
                    <span className="animate-pulse">●</span>
                    분석 중...
                  </span>
                )}
              </div>
              <button
                onClick={() => { aiReviewAbortRef.current?.abort(); setShowAiReview(false); }}
                className="text-slate-500 hover:text-white transition-colors px-2.5 py-1 rounded-lg border border-slate-700 hover:border-slate-500 text-xs font-semibold"
              >
                ✕ 닫기
              </button>
            </div>
            <div className="px-5 py-5 overflow-y-auto max-h-[70vh]">
              {aiReviewText ? (
                renderAiReview(aiReviewText)
              ) : aiReviewLoading ? (
                <div className="flex flex-col gap-3">
                  {[...Array(6)].map((_, i) => (
                    <div key={i} className={`h-4 rounded-lg bg-slate-800 animate-pulse`} style={{ width: `${70 + (i % 3) * 15}%`, opacity: 1 - i * 0.1 }} />
                  ))}
                </div>
              ) : (
                <span className="text-slate-600 italic text-sm">분석 결과가 여기에 표시됩니다.</span>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
