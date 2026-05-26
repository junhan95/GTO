import rfiRanges from "@/data/ranges/rfi.json";
import threeBetRanges from "@/data/ranges/3bet.json";
import {
  buildOpponentRange,
  narrowRangeByAction,
  handPercentileInRange,
  estimateMultiwayEquity,
  getEquityBasedGTOActions,
  type HandRange,
} from "./rangeEquity";

export type Action = "fold" | "call" | "raise" | "threebet" | "open" | "check" | "bet";

export interface StreetAction {
  pos: string;
  desc: string;
  isHero?: boolean;
}
export interface StreetLog {
  street: string; // "프리플랍" | "플랍" | "턴"
  board?: string[];
  actions: StreetAction[];
}
export type Position = "UTG" | "HJ" | "CO" | "BTN" | "SB" | "BB";
export type ScenarioType = "rfi" | "3bet" | "flop" | "turn" | "river";
export type HandCategory = "monster" | "strong" | "medium" | "weak" | "draw" | "air";
export type StreetMode = "preflop" | "flop" | "turn" | "river" | "all";
export type Difficulty = "beginner" | "intermediate" | "advanced";
export type TableSize = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

// Positions available to hero at each table size.
// 7-9 players use the same 6 standard positions — extra seats are opponents shown visually.
export const HERO_POSITIONS_BY_TABLE_SIZE: Record<number, Position[]> = {
  2: ["BTN", "BB"],
  3: ["BTN", "SB", "BB"],
  4: ["CO", "BTN", "SB", "BB"],
  5: ["HJ", "CO", "BTN", "SB", "BB"],
  6: ["UTG", "HJ", "CO", "BTN", "SB", "BB"],
  7: ["UTG", "HJ", "CO", "BTN", "SB", "BB"],
  8: ["UTG", "HJ", "CO", "BTN", "SB", "BB"],
  9: ["UTG", "HJ", "CO", "BTN", "SB", "BB"],
};

export interface GTOAction {
  action: Action;
  frequency: number;
  label: string;
}

export interface EvaluationResult {
  chosenAction: Action;
  chosenFrequency: number;
  gtoActions: GTOAction[];
  evLoss: number;
  isOptimal: boolean;
  grade: "excellent" | "good" | "ok" | "mistake";
  explanation: string;
  chosenSize?: string;
}

export interface Scenario {
  id: string;
  type: ScenarioType;
  difficulty: Difficulty;
  position: Position;
  hand: string;
  stackDepth: string;
  tableSize: number;
  villainPosition?: Position;
  actionHistory: string[];
  questionText: string;
  // Post-flop optional fields
  board?: string[];
  heroCards?: [string, string];
  potSize?: number;
  effectiveStack?: number;
  isInPosition?: boolean;
  numPlayers?: number;
  potType?: "srp" | "3bet_pot";
  handStrengthLabel?: string;
  handCategory?: HandCategory;
  activeSeatPositions?: Position[]; // seats still in the pot (hero + opponents)
  facingAction?: "bet"; // opponent has bet into hero
  opponentBetSize?: string; // "bet_50" | "bet_67" | "bet_allin"
  bettorPosition?: Position; // which opponent made the bet
  streetHistory?: StreetLog[]; // preflop + previous streets
  /** Where hero's hand sits in the opponent's range (0=bottom, 1=top). Set by generatePostFlopScenario. */
  rangePercentile?: number;
  /** Hero's Monte Carlo equity vs opponent range(s). Set by generatePostFlopScenario. */
  heroEquity?: number;
}

function getGTOActions(scenario: Scenario): GTOAction[] {
  if (scenario.type === "flop" || scenario.type === "turn" || scenario.type === "river") {
    // ── Priority 2: equity-based GTO actions when concrete cards are available ──
    if (scenario.heroCards && scenario.board && scenario.board.length >= 3) {
      const oppPositions = (scenario.activeSeatPositions ?? [])
        .filter(p => p !== scenario.position);

      // Build opponent ranges from their starting ranges
      let oppRanges: HandRange[] = oppPositions.length > 0
        ? oppPositions.map(p => buildOpponentRange(p, scenario.stackDepth ?? "100bb"))
        : [buildOpponentRange("BB", "100bb")];

      // Priority 1: Bayesian range narrowing for later streets
      // Assume check/call pattern on prior streets (most common line when hero has postflop action)
      if ((scenario.type === "turn" || scenario.type === "river") && scenario.board.length >= 3) {
        const flopBoard = scenario.board.slice(0, 3);
        oppRanges = oppRanges.map(range => {
          const afterCheck = narrowRangeByAction(range, flopBoard, "check");
          return narrowRangeByAction(afterCheck, flopBoard,
            scenario.facingAction === "bet" ? "bet" : "call");
        });
      }
      if (scenario.type === "river" && scenario.board.length >= 4) {
        const turnBoard = scenario.board.slice(0, 4);
        oppRanges = oppRanges.map(range =>
          narrowRangeByAction(range, turnBoard, "check"),
        );
      }

      // Narrow by current-street opponent action (bet vs check)
      if (scenario.facingAction === "bet") {
        oppRanges = oppRanges.map(range =>
          narrowRangeByAction(range, scenario.board!, "bet"),
        );
      }

      // Use precomputed equity if available (set by generatePostFlopScenario),
      // otherwise run Monte Carlo now (250 iterations ≈ 3–4 ms)
      const equity = scenario.heroEquity
        ?? estimateMultiwayEquity(scenario.heroCards, scenario.board, oppRanges, 250);

      return getEquityBasedGTOActions(
        equity,
        scenario.isInPosition ?? true,
        scenario.numPlayers ?? 2,
        scenario.type,
        scenario.facingAction === "bet",
        scenario.opponentBetSize,
      ).map(a => ({ ...a, action: a.action as Action })) as GTOAction[];
    }

    // Fallback: category-based tables (when heroCards not yet assigned)
    return getPostFlopGTOActions(
      scenario.handCategory ?? "air",
      scenario.isInPosition ?? true,
      scenario.numPlayers ?? 2,
      scenario.type,
      scenario.facingAction,
      scenario.opponentBetSize,
    );
  }

  if (scenario.type === "rfi") {
    const positionRanges = (rfiRanges.positions as Record<string, Record<string, Record<string, { open: number; fold: number }>>>)[scenario.position];
    if (!positionRanges) return [];

    const stackRanges = positionRanges[scenario.stackDepth] ?? positionRanges["100bb"];
    if (!stackRanges) return [];

    const handData = stackRanges[scenario.hand];
    if (!handData) {
      return [
        { action: "fold", frequency: 1.0, label: "폴드" },
        { action: "raise", frequency: 0.0, label: "오픈 레이즈" },
      ];
    }

    return [
      { action: "raise" as Action, frequency: handData.open, label: "오픈 레이즈 (2.5bb)" },
      { action: "fold" as Action, frequency: handData.fold, label: "폴드" },
    ] as GTOAction[];
  }

  if (scenario.type === "3bet" && scenario.villainPosition) {
    const heroPos = scenario.position;
    const villainPos = scenario.villainPosition;
    const ranges = (threeBetRanges.ranges as Record<string, Record<string, Record<string, { threebet: number; call: number; fold: number }>>>);
    const posData = ranges[heroPos]?.[`vs_${villainPos}`];
    if (!posData) return [];

    const handData = posData[scenario.hand];
    if (!handData) {
      return [{ action: "fold", frequency: 1.0, label: "폴드" }];
    }

    return [
      { action: "threebet" as Action, frequency: handData.threebet, label: "3bet" },
      { action: "call" as Action, frequency: handData.call, label: "콜" },
      { action: "fold" as Action, frequency: handData.fold, label: "폴드" },
    ] as GTOAction[];
  }

  return [];
}

function getOptimalAction(gtoActions: GTOAction[]): GTOAction {
  if (gtoActions.length === 0) return { action: "fold", frequency: 1.0, label: "폴드" };
  return gtoActions.reduce((best, cur) => (cur.frequency > best.frequency ? cur : best), gtoActions[0]);
}

function calculateEvLoss(chosen: GTOAction, optimal: GTOAction, scenario: Scenario): number {
  const stackBB = parseInt((scenario.stackDepth ?? "100bb").replace("bb", "")) || 100;
  const stackFactor = stackBB / 100;
  const baseDifference = optimal.frequency - chosen.frequency;
  let evLoss: number;
  if (scenario.type === "rfi") {
    evLoss = baseDifference * 3.5 * stackFactor;
  } else if (scenario.type === "3bet") {
    evLoss = baseDifference * 7.0 * stackFactor;
  } else {
    const pot = scenario.potSize ?? 7;
    evLoss = baseDifference * pot * 0.35;
  }

  // Priority 1: Range percentile multiplier — mistakes with top-range hands cost more EV.
  // Uses precomputed rangePercentile (from generatePostFlopScenario) when available;
  // falls back to computing it on-the-fly for postflop scenarios with heroCards + board.
  if (scenario.type !== "rfi" && scenario.type !== "3bet") {
    let percentile = scenario.rangePercentile;
    if (percentile === undefined && scenario.heroCards && scenario.board && scenario.board.length >= 3) {
      const oppPos = (scenario.activeSeatPositions ?? [])
        .filter(p => p !== scenario.position);
      const oppRange = oppPos.length > 0
        ? buildOpponentRange(oppPos[0], scenario.stackDepth ?? "100bb")
        : buildOpponentRange("BB", "100bb");
      percentile = handPercentileInRange(scenario.hand, oppRange, scenario.board);
    }
    if (percentile !== undefined) {
      // Top 25% of range → 1.5× EV loss weight; top 50-75% → 1.2×; below median → 1.0×
      const rangeMultiplier = percentile >= 0.75 ? 1.5 : percentile >= 0.50 ? 1.2 : 1.0;
      evLoss *= rangeMultiplier;
    }
  }

  return Math.round(evLoss * 10) / 10;
}

function getGrade(chosenFreq: number, optimalFreq: number): EvaluationResult["grade"] {
  if (chosenFreq >= 0.7) return "excellent";
  if (chosenFreq >= 0.4) return "good";
  if (chosenFreq >= 0.2) return "ok";
  return "mistake";
}

const RANK_VALUE: Record<string, number> = {
  A: 14, K: 13, Q: 12, J: 11, T: 10,
  "9": 9, "8": 8, "7": 7, "6": 6, "5": 5, "4": 4, "3": 3, "2": 2,
};

function handInsight(hand: string, pos: Position): { profile: string; threeBetResponse: string; postFlop: string } {
  const isPair = hand.length === 2;
  if (isPair) {
    const r = RANK_VALUE[hand[0]] ?? 0;
    if (r >= 13) return {
      profile: `${hand}은 최상위 프리미엄 페어로, 어떤 포지션·어떤 상황에서도 항상 오픈 레이즈입니다.`,
      threeBetResponse: "3-bet을 받으면 4-bet 올인으로 강하게 반격하는 것이 GTO 표준입니다.",
      postFlop: "플랍 후 오버카드 걱정 없이 강하게 배팅·리레이즈를 이어가세요.",
    };
    if (r === 12) return {
      profile: `${hand}은 프리미엄 페어입니다. AA/KK 외 대부분의 핸드에 에쿼티 우위를 점합니다.`,
      threeBetResponse: "3-bet 상황에서 포지션이 있으면(IP) 콜, OOP에서는 4-bet을 선택합니다. AA/KK 보유 상대에는 4-bet 후 재레이즈(5-bet) 시 폴드를 고려합니다.",
      postFlop: "에이스가 깔리는 플랍에서는 C-bet 크기를 줄이거나 체크-콜로 방어하세요.",
    };
    if (r >= 9) return {
      profile: `${hand}은 어퍼-미들 페어로, 셋(Set) 히트 시 극강 핸드가 되며 표준적으로 오픈 레이즈합니다.`,
      threeBetResponse: "3-bet에는 IP 콜 또는 소형 4-bet으로 대응합니다. 강한 5-bet 올인을 맞으면 스택 사이즈에 따라 폴드를 고려하세요.",
      postFlop: `오버카드 2장 이상 플랍에서는 핸드 강도를 재평가해야 합니다. 드라이 플랍(예: 2-7-J)에서는 강한 C-bet으로 팟을 유지하세요.`,
    };
    if (r >= 7) return {
      profile: `${hand}은 미들 포켓 페어입니다. 셋을 맞히면(약 12% 확률) 강력한 밸류 핸드가 되지만, 오버카드가 3장 깔리는 플랍에서는 매우 조심해야 합니다.`,
      threeBetResponse: "3-bet에는 IP 시 셋 마이닝 목적으로 콜, OOP에서는 대부분 폴드하는 것이 GTO에 가깝습니다.",
      postFlop: "A·K·Q·J 오버카드가 2장 이상 보이는 플랍에서는 큰 배팅을 포기(give up)하고, 셋 히트 플랍에서는 슬로플레이보다 빠른 배팅으로 팟을 키우세요.",
    };
    return {
      profile: `${hand}은 스몰 포켓 페어로, 셋 마이닝(Set Mining) 전략이 핵심입니다. 멀티웨이 팟에서 셋 히트 시 큰 가치가 있습니다.`,
      threeBetResponse: "3-bet 상황에서는 대부분 폴드합니다. 팟 오즈가 매우 좋고 포지션이 보장된 경우에만 셋 마이닝 콜을 고려하세요.",
      postFlop: "셋을 맞히지 못한 플랍에서는 과감히 포기(give up)하고, 셋 히트 시에는 슬로플레이보다 즉각적인 밸류 배팅이 유리합니다.",
    };
  }

  const r1 = hand[0], r2 = hand[1], isS = hand[2] === "s";
  const v1 = RANK_VALUE[r1] ?? 0, v2 = RANK_VALUE[r2] ?? 0;

  if (r1 === "A") {
    if (isS && v2 >= 10) return {
      profile: `${hand}은 프리미엄 수티드 에이스입니다. 넛 플러시 드로우·탑 페어·스트레이트 잠재력을 동시에 갖춘 고-에쿼티 핸드입니다.`,
      threeBetResponse: "3-bet에 대해 IP에서는 콜, OOP에서는 4-bet을 선택합니다. 상대가 5-bet 올인을 하면 스택 깊이에 따라 콜-오프를 고려합니다.",
      postFlop: "플러시 드로우가 생기는 플랍에서 강하게 세미-블러프하세요. 탑 페어 히트 시에는 킥커 강도를 믿고 공격적으로 배팅합니다.",
    };
    if (isS) return {
      profile: `${hand}은 수티드 에이스입니다. 넛 플러시 가능성과 GTO 블러프 레인지로서의 역할이 크며, 보통 오픈 레이즈 범위에 포함됩니다.`,
      threeBetResponse: "3-bet에는 포지션이 있으면(IP) 콜, 없으면(OOP) 폴드가 기본입니다. 블러프 3-bet 상황에서 상대가 4-bet하면 대부분 폴드합니다.",
      postFlop: "플러시 드로우 생성 시 세미-블러프를 적극 활용하고, 페어드 보드에서 블러프 연속 배팅(Barrel)은 자제하세요.",
    };
    if (v2 >= 11) return {
      profile: `${hand}은 강력한 오프수트 에이스입니다. 탑 페어+좋은 킥커 잠재력이 크지만, 수티드 버전보다 멀티웨이 에쿼티가 낮습니다.`,
      threeBetResponse: "3-bet에는 4-bet으로 반격하거나 IP 콜을 선택합니다. AKo는 AI(All-In) 대결에서도 수익성 있는 콜-오프 대상입니다.",
      postFlop: "에이스-하이 또는 킹-하이 플랍에서 강하게 배팅하세요. 상대가 플랍에서 체크-레이즈하면 탑 페어의 강도를 재평가하세요.",
    };
    return {
      profile: `${hand}은 킥커가 약한 오프수트 에이스입니다. AX 도미네이션 위험이 있어 얼리·미들 포지션에서는 신중한 오픈이 필요합니다.`,
      threeBetResponse: "3-bet을 받으면 대부분 폴드합니다. 상대 레인지에 AJ/AQ/AK 등 도미네이팅 핸드가 포함될 가능성이 높습니다.",
      postFlop: "에이스 히트 플랍에서도 킥커 싸움에 주의하세요. 상대가 강하게 배팅하면 에이스-페어임에도 폴드를 고려해야 합니다.",
    };
  }

  if (v1 >= 10 && v2 >= 10) {
    if (isS) return {
      profile: `${hand}은 수티드 브로드웨이 핸드로, 스트레이트·플러시·탑 페어를 모두 지향하는 고 플레이어빌리티 핸드입니다.`,
      threeBetResponse: "3-bet에는 IP 콜이 기본입니다. 강한 4-bet 올인에는 스택 깊이와 상대 레인지를 고려해 폴드 또는 콜-오프를 결정합니다.",
      postFlop: "플러시·스트레이트 드로우 형성 시 공격적으로 배팅하세요. 탑 페어만 있는 경우 오버페어를 가진 상대에 주의합니다.",
    };
    return {
      profile: `${hand}은 오프수트 브로드웨이 핸드입니다. 탑 페어 히트 시 강도가 높지만 드로우 가능성이 제한되어 수티드 버전보다 에쿼티가 낮습니다.`,
      threeBetResponse: "3-bet에는 핸드 강도·포지션·상대 레인지에 따라 콜 또는 4-bet을 선택합니다. OOP 상황에서는 콜보다 4-bet이 더 유리할 수 있습니다.",
      postFlop: "두 카드 모두 활용되는 스트레이트 가능 플랍에서 적극 배팅하세요. 탑 페어만 있는 경우 큰 배팅에는 신중합니다.",
    };
  }

  if (isS && v1 - v2 <= 2) return {
    profile: `${hand}은 수티드 커넥터로, 스트레이트·플러시 드로우를 동시에 갖는 고-에쿼티 핸드입니다. 포지션이 좋을수록 레인지 밸류가 크게 상승합니다.`,
    threeBetResponse: "3-bet에는 IP 시 콜, OOP에서는 폴드를 권장합니다. 포지션 없이 드로우를 쫓는 것은 EV 손실로 이어집니다.",
    postFlop: "드로우가 없는 플랍(미스 보드)에서는 과감히 포기하세요. 강한 드로우(플러시+스트레이트 동시) 형성 시 세미-블러프로 적극 공략하세요.",
  };

  return {
    profile: "",
    threeBetResponse: "",
    postFlop: "",
  };
}

function buildExplanation(scenario: Scenario, chosen: GTOAction, gtoActions: GTOAction[], chosenSize?: string): string {
  if (scenario.type === "flop" || scenario.type === "turn" || scenario.type === "river") {
    return buildPostFlopExplanation(scenario, chosen, gtoActions, chosenSize);
  }
  const optimal = getOptimalAction(gtoActions);
  const hand = scenario.hand;
  const pos = scenario.position;
  const freqPct = Math.round(optimal.frequency * 100);
  const insight = handInsight(hand, pos);

  const posLabels: Partial<Record<Position, string>> = {
    UTG: "UTG(가장 얼리 포지션)에서는 5명의 상대가 뒤에 있어 타이트한 레인지가 요구됩니다.",
    HJ: "HJ에서는 CO·BTN·블라인드의 위치 압박을 고려해 레인지를 조율합니다.",
    CO: "CO는 BTN 다음으로 유리한 레이트 포지션으로 비교적 넓은 오픈이 가능합니다.",
    BTN: "BTN은 포스트 플랍에서 항상 마지막 액션 권한을 갖는 최강 포지션입니다.",
    SB: "SB는 오픈 후 포스트 플랍에서 항상 OOP(아웃 오브 포지션)로 플레이합니다.",
    BB: "BB는 강제 배팅 포지션이지만 팟 오즈 덕분에 수비 레인지가 넓습니다.",
  };
  const posNote = posLabels[pos] ?? "";

  let baseExpl = "";

  const isDeepStackAllin = chosenSize === "raise_allin" && scenario.stackDepth !== "25bb";
  if (isDeepStackAllin && chosen.action === optimal.action) {
    baseExpl = `${insight.profile || `${hand}은 ${pos}에서 오픈 레이즈 방향은 옳습니다`} (GTO 오픈 빈도 ${freqPct}%). ${posNote} 단, 올인(All-in) 사이징은 GTO 기준에서 크게 벗어난 잘못된 선택입니다.`;
  } else if (chosen.action === optimal.action && chosen.frequency >= 0.5) {
    const profile = insight.profile || `${hand}은 ${pos}에서 GTO 기준으로 ${optimal.label}이 최적입니다 (빈도 ${freqPct}%).`;
    baseExpl = `${profile} (GTO 오픈 빈도 ${freqPct}%) 정확한 판단입니다. ${posNote}${insight.postFlop ? `\n\n포스트 플랍 포인트: ${insight.postFlop}` : ""}${insight.threeBetResponse ? `\n\n3-bet 대응: ${insight.threeBetResponse}` : ""}`;
  } else if (scenario.type === "rfi" && chosen.action === "call") {
    // Limping in RFI: always 0% GTO regardless of hand
    if (optimal.action === "raise") {
      baseExpl = `${pos}에서 ${hand} 림프(Limp·콜)는 GTO 기준 0%입니다. RFI 상황에서 선택지는 오픈 레이즈(${freqPct}%) 또는 폴드뿐입니다.\n\n림프가 잘못된 이유:\n① 블라인드에게 무료·저렴한 플랍 참여 기회를 제공해 핸드 에쿼티를 낭비합니다.\n② 레이즈하지 않으면 이니셔티브(Initiative)를 포기해 포스트플랍 C-bet 권한을 잃습니다.\n③ 여러 상대가 콜해 멀티웨이 팟이 형성되면 ${hand}의 에쿼티 실현이 훨씬 어려워집니다.\n\n${insight.profile || ""}`;
    } else {
      baseExpl = `${pos}에서 ${hand}은 폴드(${freqPct}%)가 GTO 기준입니다. 림프(콜)는 폴드해야 할 핸드로 팟에 개입하는 것으로, 불리한 팟 오즈와 포지션 불이익이 겹쳐 EV 손실이 큽니다.\n\n${insight.profile || ""}`;
    }
  } else if (scenario.type === "3bet" && chosen.action === "call" && optimal.action === "threebet") {
    // Cold-calling instead of 3-betting
    baseExpl = `${pos}에서 ${hand}을 3-bet하지 않고 콜드 콜(Cold Call)한 결정입니다. GTO 기준 3-bet 빈도는 ${freqPct}%입니다.\n\n콜드 콜의 문제점:\n① 이니셔티브를 포기해 포스트플랍에서 항상 수동적(Passive)으로 플레이해야 합니다.\n② 오픈 레이저 뒤의 플레이어들이 스퀴즈(Squeeze)로 팟을 탈취할 기회를 줍니다.\n③ ${insight.profile || "이 핸드는 3-bet으로 에쿼티를 극대화하는 것이 적합합니다."}`;
  } else if (optimal.action === "raise" && chosen.action === "fold" && pos === "BB") {
    // BB "fold" = checking the free option — graded against check frequency
    const checkPct = Math.round((gtoActions.find(a => a.action === "fold")?.frequency ?? 0) * 100);
    if (checkPct >= 20) {
      baseExpl = `BB에서 ${hand} 체크(무료 진입)는 GTO 혼합 전략의 일부입니다 (체크 ${checkPct}% / 레이즈 ${freqPct}%). 이 핸드는 대부분 레이즈하되 일부는 체크로 플레이합니다. ${insight.postFlop ? `포스트 플랍: ${insight.postFlop}` : ""}`;
    } else {
      const profile = insight.profile || `${hand}은 BB에서 충분한 에쿼티를 갖춘 핸드입니다.`;
      baseExpl = `${profile} BB에서 GTO 기준 오픈 레이즈 빈도는 ${freqPct}%입니다. 체크(무료 진입)보다 레이즈로 이니셔티브를 가져가는 것이 최적입니다.`;
    }
  } else if (optimal.action === "raise" && chosen.action === "fold") {
    const profile = insight.profile || `${hand}은 충분한 에쿼티와 플레이어빌리티를 갖춘 핸드입니다.`;
    baseExpl = `${profile} ${pos}에서 GTO 기준 오픈 레이즈 빈도는 ${freqPct}%입니다. ${posNote} 이 핸드는 레인지에 포함되어야 합니다.\n\n💡 [실전 팁]\n폴드해야 할 것처럼 느껴지는 핸드도 레이트 포지션에서는 오픈 레인지에 속할 수 있습니다. GTO 레인지 매트릭스를 참고해 포지션별 경계선 핸드를 익히세요.`;
  } else if (optimal.action === "fold" && (chosen.action === "raise" || chosen.action === "call")) {
    baseExpl = `${pos} 포지션에서 ${hand}은 폴드가 GTO 기준입니다 (오픈 빈도 ${freqPct}%). ${posNote}${insight.profile ? ` ${insight.profile}` : ""} 이 자리에서 오픈하면 포지션 압박과 레인지 도미네이션 위험이 큽니다.\n\n💡 [실전 팁]\n얼리 포지션에서 레인지 밖 핸드를 오픈하면 장기적으로 EV 손실이 누적됩니다. GTO 레인지 표를 반복 숙지하고 포지션별 경계를 명확히 하세요.`;
  } else if (scenario.stackDepth === "25bb" && scenario.type === "rfi" &&
             chosen.action === "raise" && chosenSize && chosenSize !== "raise_allin") {
    // 25bb: player chose a small raise instead of shoving
    baseExpl = `[25bb 숏스택] ${pos}에서 ${hand}은 GTO 기준 셔브(올인, ${freqPct}%)가 최적입니다.\n\n25bb에서 소형 레이즈가 잘못된 이유:\n① 3bb 오픈 후 22bb가 남아 SPR(팟 대비 스택)≈3 — 상대가 3-bet 올인하면 팟 커미티드 상황이 됩니다.\n② 소형 레이즈로 콜을 유도해도 포스트 플랍에서 짧은 스택으로 플레이해야 합니다.\n③ 셔브는 상대에게 명확한 폴드 오어 콜 결정을 강요하며, 폴드 에쿼티 + 에쿼티를 동시에 극대화합니다.\n\n${insight.profile || ""}`;
  } else {
    baseExpl = `GTO 기준으로 ${optimal.label} (${freqPct}%)이 최적입니다. 혼합 전략이 필요한 상황입니다. ${insight.profile}`;
  }

  if ((chosen.action === "raise" || chosen.action === "threebet") && chosenSize) {
    const sizeLabels: Record<string, string> = {
      raise_1_3: "1/3 Pot (약 2bb)",
      raise_1_2: "1/2 Pot (약 2.5bb)",
      raise_2_3: "2/3 Pot (약 3bb)",
      raise_pot:  "Pot (약 4bb+)",
      raise_allin: "All-in",
    };
    const sizeLabel = sizeLabels[chosenSize] || chosenSize;
    let coaching = "";

    if (scenario.type === "rfi") {
      // 25bb: shove-or-fold — size feedback is entirely different
      if (scenario.stackDepth === "25bb") {
        if (chosenSize === "raise_allin") {
          // Correct shove at 25bb — no negative coaching needed
          coaching = "";
        } else {
          coaching = `\n\n💡 [25bb 사이즈 피드백]\n${sizeLabel} 오픈은 25bb 숏스택에서 GTO 이탈입니다. 25bb에서 RFI 최적 전략은 셔브(올인) 또는 폴드뿐입니다. 소형 레이즈는 3-bet에 취약한 awkward 스택(≈22bb)을 남깁니다.`;
        }
      } else if (chosenSize === "raise_1_3" || chosenSize === "raise_1_2") {
        coaching = `\n\n💡 [레이즈 크기 피드백]\n${sizeLabel} 오픈은 RFI 기준 너무 작습니다. 상대에게 탁월한 팟 오즈를 제공하여 폴드 에쿼티가 거의 없습니다. 뒤에 있는 플레이어들이 포지션 좋은 자리에서 싸게 콜·3-bet 진입하게 됩니다.\n표준 오픈은 2.5bb(1/2 Pot) ~ 3bb(2/3 Pot)입니다. 작은 오픈으로 멀티웨이 팟이 형성되면 ${hand} 같은 핸드는 포스트 플랍에서 에쿼티 실현이 훨씬 어려워집니다.`;
      } else if (chosenSize === "raise_2_3" || chosenSize === "raise_pot") {
        const threeBetLine = insight.threeBetResponse
          ? `\n3-bet 대응: ${insight.threeBetResponse}`
          : "";
        coaching = `\n\n💡 [레이즈 크기 피드백]\n${sizeLabel} — GTO 표준 오픈 사이즈입니다. 충분한 폴드 에쿼티를 확보하면서 헤즈업(HU) 팟을 유도하는 이상적인 크기입니다.${threeBetLine}`;
      } else if (chosenSize === "raise_allin") {
        coaching = `\n\n💡 [레이즈 크기 피드백]\n딥스택에서 프리플랍 RFI 올인 셔브는 상대에게 쉬운 폴드 결정을 안겨주어 밸류 팟을 스스로 포기하는 결과입니다. AA조차 100bb 올인 오픈에는 대부분이 폴드해 1.5bb(블라인드)만 수익으로 얻습니다.\n표준 2.5~3bb 오픈으로 상대를 게임에 참여시키는 것이 장기 EV를 극대화합니다.`;
      }
    } else if (scenario.type === "3bet") {
      if (chosenSize === "raise_1_3") {
        coaching = `\n\n💡 [레이즈 크기 피드백]\n소형 3-bet(${sizeLabel})은 오픈 레이저에게 압도적으로 유리한 콜 오즈를 제공합니다. 3-bet의 핵심 목적인 '폴드 유도'가 불가능해지며, 상대는 거의 모든 핸드를 수익성 있게 콜할 수 있습니다.\n최소 오픈 레이즈의 3배(3x) 이상 크기, 일반적으로 9bb~12bb(OOP) 또는 8bb~10bb(IP) 3-bet을 권장합니다.`;
      } else if (chosenSize === "raise_1_2") {
        coaching = `\n\n💡 [레이즈 크기 피드백]\n중형 3-bet(${sizeLabel})은 표준보다 작은 크기입니다. 상대가 여전히 좋은 팟 오즈로 콜할 수 있어 3-bet의 목적(폴드 유도 또는 팟 빌딩)을 충분히 달성하지 못합니다.\n표준 3-bet인 2/3 Pot(9~10bb) 이상으로 크기를 높여 상대의 콜·폴드 결정을 더 어렵게 만드세요.`;
      } else if (chosenSize === "raise_2_3" || chosenSize === "raise_pot") {
        const threeBetLine = insight.threeBetResponse
          ? `\n5-bet 대응: 상대가 4-bet으로 반격할 경우 — ${insight.threeBetResponse}`
          : "";
        coaching = `\n\n💡 [레이즈 크기 피드백]\n${sizeLabel} 3-bet — GTO 표준 크기입니다. 상대의 오픈을 무력화하고 팟을 컨트롤하는 이상적인 선택입니다.${threeBetLine}`;
      } else if (chosenSize === "raise_allin") {
        coaching = `\n\n💡 [레이즈 크기 피드백]\n100bb 딥스택에서의 3-bet 올인 셔브(Shove)는 극단적인 고위험 플레이입니다. 상대는 강한 핸드(QQ+, AK)만 콜하게 되어, 실제로 이기고 있는 경우 오히려 팟 사이즈를 극한으로 줄이고(폴드 유도), 지고 있는 경우 스택을 잃는 비효율이 발생합니다.\n표준 3-bet(9~12bb)으로 배팅 후 상대의 반응을 보고 4-bet/5-bet 전략을 세우세요.`;
      }
    }
    return baseExpl + coaching;
  }

  return baseExpl;
}

export function evaluateDecision(scenario: Scenario, chosenAction: Action, chosenSize?: string): EvaluationResult {
  const gtoActions = getGTOActions(scenario);
  let chosen = gtoActions.find(a => a.action === chosenAction) ?? {
    action: chosenAction,
    frequency: 0,
    label: chosenAction,
  };
  // Open-shoving at 50bb/100bb is never GTO — treat as 0% frequency action
  if (chosenSize === "raise_allin" && scenario.stackDepth !== "25bb") {
    chosen = { ...chosen, frequency: 0 };
  }
  // Small open raises at 25bb: GTO frequency is 0% (shove-or-fold), but direction is right → grade "ok"
  const is25bbSmallRaise = scenario.stackDepth === "25bb" && scenario.type === "rfi" &&
    chosenAction === "raise" && !!chosenSize && chosenSize !== "raise_allin";
  if (is25bbSmallRaise) {
    chosen = { ...chosen, frequency: 0 };
  }
  const optimal = getOptimalAction(gtoActions);
  const evLoss = calculateEvLoss(chosen, optimal, scenario);
  const grade = is25bbSmallRaise ? "ok" : getGrade(chosen.frequency, optimal.frequency);
  const explanation = buildExplanation(scenario, chosen, gtoActions, chosenSize);

  return {
    chosenAction,
    chosenFrequency: chosen.frequency,
    gtoActions,
    evLoss,
    isOptimal: chosen.frequency >= 0.5,
    grade,
    explanation,
    chosenSize,
  };
}

export interface ScenarioOptions {
  position?: Position;
  stackDepth?: string;
}

// ─── Weighted hand sampling ────────────────────────────────────────────────────
// Borderline decisions (freq 0.35–0.80) are most educational; clear opens/folds less so.
function trainingWeight(openFreq: number): number {
  if (openFreq >= 0.80) return 0.50;  // 명확한 오픈 — 학습 효과 낮음
  if (openFreq >= 0.35) return 1.00;  // 경계선 혼합 전략 — 가장 교육적
  if (openFreq >= 0.05) return 0.65;  // 폴드 경향이지만 일부 빈도 존재
  return 0.25;                         // 명확한 폴드 — 간간이 등장
}

function weightedRandomHand(hands: string[], weights: number[]): string {
  const total = weights.reduce((a, b) => a + b, 0);
  let r = Math.random() * total;
  for (let i = 0; i < hands.length; i++) {
    r -= weights[i];
    if (r <= 0) return hands[i];
  }
  return hands[hands.length - 1];
}

export function generateScenario(
  difficulty: Difficulty,
  tableSize: number = 6,
  type: ScenarioType = "rfi",
  options?: ScenarioOptions,
): Scenario {
  const clampedSize = Math.min(Math.max(Math.round(tableSize), 2), 9);
  const positions = HERO_POSITIONS_BY_TABLE_SIZE[clampedSize];
  const defaultStackDepths: Record<Difficulty, string[]> = {
    beginner: ["100bb"],
    intermediate: ["50bb", "100bb"],
    advanced: ["25bb", "50bb", "100bb"],
  };

  const allHands = [
    "AA", "KK", "QQ", "JJ", "TT", "99", "88", "77", "66", "55", "44", "33", "22",
    "AKs", "AQs", "AJs", "ATs", "A9s", "A8s", "A7s", "A6s", "A5s", "A4s", "A3s", "A2s",
    "AKo", "AQo", "AJo", "ATo", "A9o",
    "KQs", "KJs", "KTs", "K9s", "KQo", "KJo", "KTo",
    "QJs", "QTs", "Q9s", "QJo",
    "JTs", "J9s", "JTo",
    "T9s", "T8s",
    "98s", "97s", "87s", "86s", "76s", "75s", "65s", "54s",
  ];

  const position = options?.position ?? positions[Math.floor(Math.random() * positions.length)];
  const stackDepth = options?.stackDepth
    ?? defaultStackDepths[difficulty][Math.floor(Math.random() * defaultStackDepths[difficulty].length)];

  // 포지션 RFI 레인지 기반 가중 샘플링 — 경계선 핸드가 더 자주 등장
  let hand: string;
  if (type === "rfi" || type === "3bet") {
    type PosRangeMap = Record<string, Record<string, Record<string, { open: number }>>>;
    const posRanges = (rfiRanges.positions as unknown as PosRangeMap)[position];
    const stackData = posRanges?.[stackDepth] ?? posRanges?.["100bb"] ?? {};
    const weights = allHands.map(h => trainingWeight(stackData[h]?.open ?? 0));
    hand = weightedRandomHand(allHands, weights);
  } else {
    hand = allHands[Math.floor(Math.random() * allHands.length)];
  }

  return {
    id: `${type}-${position}-${hand}-${Date.now()}`,
    type,
    difficulty,
    position,
    hand,
    stackDepth,
    tableSize: clampedSize,
    actionHistory: ["액션 없음 (폴드 투 액션)"],
    questionText: `${clampedSize}인 테이블, ${position}에서 ${hand}를 들고 있습니다. (스택: ${stackDepth}, 폴드 투 유). 어떻게 행동하시겠습니까?`,
  };
}

// ═══════════════════════════════════════════════════════════════════
// POST-FLOP ENGINE
// ═══════════════════════════════════════════════════════════════════

const PF_SUITS = ["h", "d", "s", "c"] as const;
type PFSuit = typeof PF_SUITS[number];

function buildDeckExcluding(exclude: string[]): string[] {
  const ex = new Set(exclude);
  return ["A","K","Q","J","T","9","8","7","6","5","4","3","2"].flatMap(r =>
    PF_SUITS.map(s => r + s)
  ).filter(c => !ex.has(c));
}

function shuffleArr<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function assignHeroSuits(hand: string): [string, string] {
  const isPair = hand.length === 2;
  const isSuited = !isPair && hand[2] === "s";
  const r1 = hand[0];
  const r2 = isPair ? hand[0] : hand[1];
  const s1 = PF_SUITS[Math.floor(Math.random() * 4)];
  if (isPair) {
    const rest = PF_SUITS.filter(s => s !== s1);
    return [r1 + s1, r2 + rest[Math.floor(Math.random() * rest.length)]];
  }
  if (isSuited) return [r1 + s1, r2 + s1];
  const rest = PF_SUITS.filter(s => s !== s1);
  return [r1 + s1, r2 + rest[Math.floor(Math.random() * rest.length)]];
}

function evalHandOnBoard(heroCards: [string, string], board: string[]): { category: HandCategory; label: string } {
  const allCards = [...heroCards, ...board];
  const h1r = heroCards[0][0], h1s = heroCards[0][1];
  const h2r = heroCards[1][0], h2s = heroCards[1][1];
  const boardRanks = board.map(c => c[0]);
  const v = (r: string) => RANK_VALUE[r] ?? 0;

  const rc: Record<string, number> = {};
  for (const c of allCards) rc[c[0]] = (rc[c[0]] ?? 0) + 1;
  const cnts = Object.values(rc).sort((a, b) => b - a);

  if (cnts[0] === 4) return { category: "monster", label: "포카드!" };
  if (cnts[0] === 3 && (cnts[1] ?? 0) >= 2) return { category: "monster", label: "풀하우스!" };

  const sc: Record<string, string[]> = {};
  for (const c of allCards) { sc[c[1]] = sc[c[1]] ?? []; sc[c[1]].push(c[0]); }
  for (const sRanks of Object.values(sc)) {
    if (sRanks.length >= 5) {
      const sVals = [...new Set(sRanks.map(v))].sort((a, b) => a - b);
      let mx = 1, cu = 1;
      for (let i = 1; i < sVals.length; i++) { cu = sVals[i]-sVals[i-1]===1 ? cu+1 : 1; mx=Math.max(mx,cu); }
      return mx >= 5
        ? { category: "monster", label: "스트레이트 플러시!" }
        : { category: "monster", label: "플러시!" };
    }
  }

  const uVals = [...new Set(allCards.map(c => v(c[0])))].sort((a, b) => a - b);
  let stMx = 1, stCu = 1;
  for (let i = 1; i < uVals.length; i++) { stCu = uVals[i]-uVals[i-1]===1 ? stCu+1 : 1; stMx=Math.max(stMx,stCu); }
  if (stMx >= 5) return { category: "monster", label: "스트레이트!" };

  if (cnts[0] === 3) {
    const tripR = Object.keys(rc).find(r => rc[r] === 3)!;
    if (h1r === h2r && h1r === tripR) return { category: "monster", label: `셋 (${tripR} 트립스)` };
    return { category: "strong", label: `트립스 (${tripR})` };
  }

  const sortedBVals = boardRanks.map(v).sort((a, b) => b - a);
  const maxBV = sortedBVals[0] ?? 0;

  if (cnts[0] === 2 && (cnts[1] ?? 0) === 2) {
    const pairs = Object.keys(rc).filter(r => rc[r] === 2).sort((a, b) => v(b)-v(a));
    return (pairs.includes(h1r) || pairs.includes(h2r))
      ? { category: "strong", label: `투 페어 (${pairs[0]}+${pairs[1]})` }
      : { category: "medium", label: "투 페어 (보드)" };
  }

  if (cnts[0] === 2) {
    const pairR = Object.keys(rc).find(r => rc[r] === 2)!;
    const pV = v(pairR);
    const heroMade = h1r === pairR || h2r === pairR;
    if (!heroMade) return { category: "air", label: "오버카드 (보드 페어)" };
    if (h1r === h2r && h1r === pairR && pV > maxBV)
      return pV >= 11 ? { category: "strong", label: `오버페어 (${h1r}${h2r})` }
                      : { category: "medium", label: `오버페어 (${h1r}${h2r})` };
    if (pV === maxBV) {
      const kicker = h1r === pairR ? h2r : h1r;
      const kV = v(kicker);
      if (kV >= 11) return { category: "strong", label: `탑 페어 탑 키커 (${pairR}+${kicker})` };
      if (kV >= 7)  return { category: "medium", label: `탑 페어 (${pairR}+${kicker})` };
      return { category: "weak", label: `탑 페어 약한 키커 (${pairR})` };
    }
    return pV === sortedBVals[1]
      ? { category: "weak", label: `미들 페어 (${pairR})` }
      : { category: "weak", label: `바텀 페어 (${pairR})` };
  }

  // Flush draw detection — check each hero card independently
  const boardSC: Record<string, number> = {};
  for (const c of board) boardSC[c[1]] = (boardSC[c[1]] ?? 0) + 1;

  if (h1s === h2s) {
    // Suited hand: 2 hero cards of same suit + 2 board cards = 4 total → flush draw
    if ((boardSC[h1s] ?? 0) >= 2) return { category: "draw", label: "넛 플러시 드로우" };
  } else {
    // Offsuit: each card may independently create a flush draw
    for (const [hr, hs] of [[h1r, h1s], [h2r, h2s]] as [string, string][]) {
      if ((boardSC[hs] ?? 0) >= 2) {
        return { category: "draw", label: hr === "A" ? "넛 플러시 드로우" : "플러시 드로우" };
      }
    }
  }

  const heroVals = [v(h1r), v(h2r)];
  const combo = [...new Set([...heroVals, ...boardRanks.map(v)])].sort((a, b) => a - b);
  let best = 0;
  for (let i = 0; i < combo.length; i++)
    for (let j = i; j < combo.length; j++)
      if (combo[j] - combo[i] <= 4) best = Math.max(best, j - i + 1);
  if (best >= 4) return { category: "draw", label: "스트레이트 드로우" };

  return { category: "air", label: "노 페어 노 드로우 (미스)" };
}

function getPostFlopFacingBetGTOActions(
  cat: HandCategory,
  isIP: boolean,
  numPlayers: number,
  opponentBetSize?: string,
): GTOAction[] {
  // Facing all-in: only fold or call, no raise
  if (opponentBetSize === "bet_allin") {
    type AIEntry = [number, number]; // [fold, call]
    let e: AIEntry;
    switch (cat) {
      case "monster": e = [0.00, 1.00]; break;
      case "strong":  e = [0.20, 0.80]; break;
      case "medium":  e = [0.65, 0.35]; break;
      case "weak":    e = [0.90, 0.10]; break;
      case "draw":    e = [0.40, 0.60]; break;
      default:        e = [0.95, 0.05]; break;
    }
    return [
      { action: "fold" as Action, frequency: e[0], label: "폴드" },
      { action: "call" as Action, frequency: e[1], label: "콜" },
    ];
  }

  const isMultiway = numPlayers > 2;
  type FBEntry = [number, number, number]; // [fold, call, raise]
  let e: FBEntry;

  if (isMultiway) {
    switch (cat) {
      case "monster": e = [0.02, 0.23, 0.75]; break;
      case "strong":  e = [0.15, 0.70, 0.15]; break;
      case "medium":  e = [0.50, 0.48, 0.02]; break;
      case "weak":    e = [0.80, 0.20, 0.00]; break;
      case "draw":    e = [0.25, 0.55, 0.20]; break;
      default:        e = [0.90, 0.08, 0.02]; break;
    }
  } else if (isIP) {
    switch (cat) {
      case "monster": e = [0.02, 0.23, 0.75]; break;
      case "strong":  e = [0.08, 0.72, 0.20]; break;
      case "medium":  e = [0.30, 0.65, 0.05]; break;
      case "weak":    e = [0.60, 0.38, 0.02]; break;
      case "draw":    e = [0.20, 0.45, 0.35]; break;
      default:        e = [0.78, 0.12, 0.10]; break;
    }
  } else {
    switch (cat) {
      case "monster": e = [0.02, 0.28, 0.70]; break;
      case "strong":  e = [0.12, 0.73, 0.15]; break;
      case "medium":  e = [0.40, 0.57, 0.03]; break;
      case "weak":    e = [0.72, 0.27, 0.01]; break;
      case "draw":    e = [0.30, 0.50, 0.20]; break;
      default:        e = [0.85, 0.10, 0.05]; break;
    }
  }

  const [ff, cf, rf] = e;
  const actions: GTOAction[] = [
    { action: "fold" as Action, frequency: ff, label: "폴드" },
    { action: "call" as Action, frequency: cf, label: "콜" },
  ];
  if (rf > 0) actions.push({ action: "raise" as Action, frequency: rf, label: "레이즈" });
  return actions;
}

function getPostFlopGTOActions(
  cat: HandCategory,
  isIP: boolean,
  numPlayers: number,
  _street: ScenarioType,
  facingAction?: "bet",
  opponentBetSize?: string,
): GTOAction[] {
  if (facingAction === "bet") {
    return getPostFlopFacingBetGTOActions(cat, isIP, numPlayers, opponentBetSize);
  }
  const isMultiway = numPlayers > 2;
  type Entry = [number, number, string];
  let e: Entry;

  if (isMultiway) {
    switch (cat) {
      case "monster": e = [0.25, 0.75, "2/3 팟 ~ 풀팟"]; break;
      case "strong":  e = [0.30, 0.70, "2/3 팟"]; break;
      case "medium":  e = [0.85, 0.15, "1/3 팟"]; break;
      case "weak":    e = [0.95, 0.05, "1/3 팟"]; break;
      case "draw":    e = [0.50, 0.50, "1/2 팟"]; break;
      default:        e = [0.90, 0.10, "1/3 팟"]; break;
    }
  } else if (isIP) {
    switch (cat) {
      case "monster": e = [0.30, 0.70, "2/3 팟 ~ 풀팟"]; break;
      case "strong":  e = [0.20, 0.80, "1/2 ~ 2/3 팟"]; break;
      case "medium":  e = [0.60, 0.40, "1/3 팟"]; break;
      case "weak":    e = [0.80, 0.20, "1/3 팟"]; break;
      case "draw":    e = [0.30, 0.70, "1/2 ~ 2/3 팟"]; break;
      default:        e = [0.65, 0.35, "1/3 팟 (블러프)"]; break;
    }
  } else {
    switch (cat) {
      case "monster": e = [0.40, 0.60, "2/3 팟"]; break;
      case "strong":  e = [0.50, 0.50, "1/2 팟"]; break;
      case "medium":  e = [0.80, 0.20, "1/3 팟"]; break;
      case "weak":    e = [0.95, 0.05, "1/3 팟"]; break;
      case "draw":    e = [0.50, 0.50, "1/2 팟"]; break;
      default:        e = [0.88, 0.12, "1/3 팟 (블러프)"]; break;
    }
  }

  const [cf, bf, sizeHint] = e;
  const actions: GTOAction[] = [{ action: "check", frequency: cf, label: "체크" }];
  if (bf > 0) actions.push({ action: "bet", frequency: bf, label: `베팅 (권장: ${sizeHint})` });
  return actions;
}

function getBetSizingNote(cat: HandCategory, size: string, _isIP: boolean, _isMultiway: boolean): string {
  const isSmall = size === "bet_33";
  const isLarge = size === "bet_67" || size === "bet_100";
  if (cat === "monster") {
    if (isSmall) return "강한 핸드에 작은 베팅은 상대 드로우를 저렴하게 쫓게 합니다. 2/3 팟 이상으로 드로우를 차단하고 밸류를 극대화하세요.";
    return "훌륭한 사이즈입니다! 강한 핸드는 큰 베팅으로 팟을 키워 장기 EV를 높입니다.";
  }
  if (cat === "strong") {
    if (size === "bet_100") return "탑 페어·오버페어 강도에 풀팟 베팅은 약한 핸드를 모두 폴드시킵니다. 1/2 ~ 2/3 팟이 밸류 추출에 더 효과적입니다.";
    return "적절한 사이즈입니다. 1/2 ~ 2/3 팟 베팅으로 밸류와 보호를 동시에 달성합니다.";
  }
  if (cat === "medium") {
    if (isLarge) return "중간 강도 핸드에 큰 베팅은 강한 핸드에 대응하기 어렵게 만듭니다. 1/3 팟 소형 베팅이나 체크를 권장합니다.";
    return "중간 핸드에서 소형 베팅(1/3 팟)으로 팟을 컨트롤하는 좋은 선택입니다.";
  }
  if (cat === "draw") {
    if (isSmall) return "세미-블러프에서 1/3 팟은 상대에게 좋은 팟 오즈를 줍니다. 1/2 ~ 2/3 팟이 폴드 에쿼티 확보에 더 효과적입니다.";
    return "드로우 세미-블러프에 적절한 사이즈입니다. 폴드 에쿼티와 드로우 에쿼티를 동시에 활용합니다.";
  }
  if (isLarge) return "블러프에 큰 사이즈는 강한 핸드에 쉽게 노출됩니다. 1/3 팟 소형 블러프나 체크를 권장합니다.";
  return "이 상황에서는 체크 또는 소형 배팅(1/3 팟)이 GTO에 더 가깝습니다.";
}

function buildFacingBetExplanation(
  scenario: Scenario,
  chosen: GTOAction,
  gtoActions: GTOAction[],
  chosenSize?: string,
): string {
  const cat = scenario.handCategory ?? "air";
  const label = scenario.handStrengthLabel ?? "노 페어";
  const isIP = scenario.isInPosition ?? true;
  const isMultiway = (scenario.numPlayers ?? 2) > 2;
  const streetLabel = scenario.type === "flop" ? "플랍" : scenario.type === "turn" ? "턴" : "리버";
  const posLabel = isIP ? "IP" : "OOP";
  const ctxLabel = isMultiway ? "멀티웨이" : "헤즈업";
  const isAllin = scenario.opponentBetSize === "bet_allin";
  const betSizeLabel = isAllin ? "올인" : scenario.opponentBetSize === "bet_67" ? "2/3 팟" : "1/2 팟";

  const foldPct = Math.round((gtoActions.find(a => a.action === "fold")?.frequency ?? 0) * 100);
  const callPct = Math.round((gtoActions.find(a => a.action === "call")?.frequency ?? 0) * 100);
  const raisePct = Math.round((gtoActions.find(a => a.action === "raise")?.frequency ?? 0) * 100);

  const catDescs: Record<HandCategory, string> = {
    monster: isAllin ? "매우 강한 핸드입니다. 상대 올인에 콜해서 팟을 가져오세요." : "매우 강한 핸드입니다. 레이즈로 팟을 키워 밸류를 극대화하세요.",
    strong:  isAllin ? "강한 핸드입니다. 상대 올인에 콜할 수 있는 충분한 에쿼티가 있습니다." : "강한 핸드입니다. 주로 콜하며 일부 레이즈로 팟을 키웁니다.",
    medium:  isAllin ? "중간 강도의 핸드입니다. 올인 팟 오즈를 확인하고 폴드/콜을 결정하세요." : "중간 강도의 핸드입니다. 팟 오즈를 고려해 콜, 불리하면 폴드합니다.",
    weak:    isAllin ? "약한 핸드입니다. 올인에 대한 에쿼티가 부족하므로 폴드가 최적입니다." : "약한 핸드입니다. 상대 베팅에 팟 오즈가 충분하지 않으면 폴드가 최적입니다.",
    draw:    isAllin ? "드로우 핸드입니다. 에쿼티와 팟 오즈를 비교해 콜 여부를 결정하세요." : "드로우 핸드입니다. 세미-블러프 레이즈 또는 팟 오즈에 맞는 콜이 유효합니다.",
    air:     isAllin ? "미스 핸드입니다. 올인에 대응할 에쿼티가 없으므로 폴드하세요." : "미스 핸드입니다. 대부분의 경우 폴드가 GTO에 가깝습니다.",
  };

  const ipNote = isIP
    ? "IP에서 콜하면 포지션 이점을 유지하며 넘어갑니다. 레이즈로 블러프를 막을 수도 있습니다."
    : "OOP에서 콜하면 이후 스트릿에서도 먼저 액션해야 합니다. 강한 핸드라면 레이즈로 이니셔티브를 되찾으세요.";
  const multiNote = isMultiway
    ? "멀티웨이에서 상대의 베팅은 강한 핸드일 가능성이 높습니다. 콜·레이즈 기준을 높이세요."
    : ipNote;
  const allinNote = "올인 상황에서는 폴드 또는 콜만 가능합니다. 에쿼티와 팟 오즈를 비교해 결정하세요.";

  const gtoLine = isAllin
    ? `GTO 기준: 폴드 ${foldPct}% / 콜 ${callPct}%`
    : `GTO 기준: 폴드 ${foldPct}% / 콜 ${callPct}% / 레이즈 ${raisePct}%`;

  let base = `[${streetLabel} · ${ctxLabel} · ${posLabel}] 상대 ${betSizeLabel} 베팅 대응\n내 핸드: ${label}\n${catDescs[cat]}\n\n${gtoLine}\n${isAllin ? allinNote : multiNote}`;

  // ── 팁: 드로우·공기 핸드 개념 블록 ─────────────────────────────────────────
  if (cat === "draw" && !isAllin) {
    base += `\n\n💡 [세미-블러프 대응]\n드로우를 들고 상대 베팅을 맞았을 때 두 가지 선택지가 있습니다.\n① 콜: 팟 오즈가 드로우 완성 확률보다 유리하면 콜이 수익적입니다.\n② 레이즈(세미-블러프): 폴드 에쿼티를 추가로 얻으면서 드로우를 계속 추구합니다.\n플러시 드로우: ~35% 완성 확률 / 오픈엔드 스트레이트: ~32% 완성 확률`;
  } else if (cat === "air" && !isAllin && chosen.action === "call") {
    base += `\n\n💡 [블러프 캐처 개념]\n약한 핸드(공기)로 상대 베팅을 콜하는 것은 '블러프 캐처(Bluff Catcher)' 전략입니다. 상대의 블러프 빈도가 팟 오즈보다 높을 때 수익이 발생합니다. GTO 기준으로는 대부분의 공기 핸드는 폴드가 최적입니다.`;
  }

  // ── 레이즈 크기 피드백 ───────────────────────────────────────────────────
  if (!isAllin && chosen.action === "raise" && chosenSize) {
    const raiseSizeNotes: Record<string, string> = {
      raise_min: "최소 레이즈(2x)는 상대에게 매우 좋은 팟 오즈를 줍니다. 표준 레이즈(3x) 이상이 더 효과적인 압박이 됩니다.",
      raise_std: "표준 레이즈(3x) — 상대의 약한 핸드를 폴드시키면서 밸류를 추출하는 균형 잡힌 사이즈입니다.",
      raise_pot: (cat === "monster" || cat === "draw")
        ? "팟 레이즈로 강한 압박을 가했습니다. 강한 핸드와 세미-블러프에서 폴드 에쿼티 극대화에 적합합니다."
        : "팟 레이즈는 중간 강도 핸드에서는 지나치게 공격적입니다. 표준 레이즈(3x)로 팟 컨트롤을 유지하세요.",
    };
    base += `\n\n💡 [레이즈 크기 피드백]\n${raiseSizeNotes[chosenSize] ?? ""}`;
  }

  return base;
}

function buildPostFlopExplanation(
  scenario: Scenario,
  chosen: GTOAction,
  gtoActions: GTOAction[],
  chosenSize?: string,
): string {
  if (scenario.facingAction === "bet") {
    return buildFacingBetExplanation(scenario, chosen, gtoActions, chosenSize);
  }
  const cat = scenario.handCategory ?? "air";
  const label = scenario.handStrengthLabel ?? "노 페어";
  const isIP = scenario.isInPosition ?? true;
  const isMultiway = (scenario.numPlayers ?? 2) > 2;
  const streetLabel = scenario.type === "flop" ? "플랍" : scenario.type === "turn" ? "턴" : "리버";
  const posLabel = isIP ? "IP" : "OOP";
  const ctxLabel = isMultiway ? "멀티웨이" : "헤즈업";
  const betAction = gtoActions.find(a => a.action === "bet");
  const betPct = betAction ? Math.round(betAction.frequency * 100) : 0;
  const checkPct = Math.round((gtoActions.find(a => a.action === "check")?.frequency ?? 0) * 100);

  // ── 판정: 핸드 카테고리별 상황 설명 ────────────────────────────────────────
  const catDescs: Record<HandCategory, string> = {
    monster: "매우 강한 핸드입니다. 밸류를 극대화하기 위해 적극적으로 베팅해야 합니다.",
    strong:  "강한 핸드입니다. 얇은 밸류(Thin Value)를 꾸준히 추구하며 베팅 압박을 유지하세요.",
    medium:  "중간 강도의 핸드입니다. 팟 컨트롤이 핵심 — 체크로 팟 사이즈를 관리하고 쇼다운 밸류를 지키세요.",
    weak:    "약한 핸드입니다. 주로 체크하고 상대 베팅에는 팟 오즈와 핸드 강도를 고려해 대응합니다.",
    draw:    "드로우 핸드입니다. 세미-블러프로 폴드 에쿼티와 드로우 에쿼티를 동시에 활용할 수 있습니다.",
    air:     "미스 핸드입니다. 블러프 베팅은 상대 레인지가 약한 보드에서 선택적으로 사용합니다.",
  };

  // ── 이유: 포지션 & 멀티웨이 맥락 ─────────────────────────────────────────
  const ipNote = isIP
    ? "포지션 이점이 있어 체크 후 상대 액션을 보고 결정할 수 있습니다."
    : "OOP에서는 먼저 액션해야 하므로 베팅 빈도를 IP보다 낮게 유지하는 것이 GTO에 가깝습니다.";
  const multiNote = isMultiway
    ? "멀티웨이 팟에서는 핸드 기준이 더 엄격해집니다. 두 명 이상의 상대 중 누군가는 강한 핸드를 가질 확률이 높습니다."
    : ipNote;

  let base = `[${streetLabel} · ${ctxLabel} · ${posLabel}] 내 핸드: ${label}\n${catDescs[cat]}\n\nGTO 기준: 체크 ${checkPct}% / 베팅 ${betPct}%\n${multiNote}`;

  // ── 팁: 카테고리별 핵심 개념 블록 ─────────────────────────────────────────
  if (cat === "draw") {
    base += `\n\n💡 [세미-블러프 개념]\n세미-블러프는 완성되지 않은 드로우를 들고 베팅해 두 가지 수익 경로를 만드는 전략입니다.\n① 상대 폴드 시 즉각 팟 획득 (폴드 에쿼티)\n② 드로우 완성 시 강한 밸류 핸드로 전환 (리얼라이제이션 에쿼티)\n플러시/스트레이트 드로우는 1/3~1/2 팟 크기 세미-블러프가 GTO 표준입니다.`;
  } else if (cat === "air") {
    const bluffNote = isIP
      ? "IP에서 공기 핸드 블러프는 보드가 상대 레인지에 불리할 때 선택적으로 사용합니다."
      : "OOP에서 공기 핸드 블러프는 더 조심스럽게 — 상대가 쉽게 콜하거나 레이즈할 수 있습니다.";
    base += `\n\n💡 [블러프 개념]\n블러프는 약한 핸드로 상대를 폴드시켜 팟을 가져오는 전략입니다.\n효과적인 블러프 조건:\n① 보드 텍스처가 상대 레인지보다 내 레인지에 유리한 경우\n② 백도어 드로우나 블로커 카드 보유 시 (추가 에쿼티 확보)\n③ 상대가 약한 핸드를 많이 보유한 것으로 예상되는 경우\n${bluffNote}`;
  } else if (cat === "medium" && chosen.action === "bet") {
    base += `\n\n💡 [팟 컨트롤 개념]\n중간 강도 핸드를 베팅하면 상대의 강한 핸드에 크게 잃을 위험이 있습니다. 체크로 팟 사이즈를 통제하고 쇼다운에서 자연스럽게 밸류를 실현하는 것이 장기 EV에 유리합니다.`;
  }

  // ── 베팅 크기 피드백 ────────────────────────────────────────────────────────
  if (chosen.action === "bet" && chosenSize) {
    const sizeMap: Record<string, string> = {
      bet_33: "1/3 팟", bet_50: "1/2 팟", bet_67: "2/3 팟", bet_100: "풀팟",
    };
    const optBetLabel = betAction?.label.match(/권장: (.+)\)/)?.[1] ?? "1/2 팟";
    base += `\n\n💡 [베팅 크기 피드백]\n선택: ${sizeMap[chosenSize] ?? chosenSize} · 권장: ${optBetLabel}\n${getBetSizingNote(cat, chosenSize, isIP, isMultiway)}`;
  }

  return base;
}

function buildStreetHistory(
  street: "flop" | "turn" | "river",
  position: Position,
  opponents: Position[],
  isInPosition: boolean,
  potType: "srp" | "3bet_pot",
  board: string[],
): StreetLog[] {
  const logs: StreetLog[] = [];
  const mainOpp   = opponents[0] ?? ("BB" as Position);
  const extraOpps = opponents.slice(1);
  const ipPos  = isInPosition ? position : mainOpp;
  const oopPos = isInPosition ? mainOpp  : position;

  // ── Preflop ──────────────────────────────────────────────────────────────
  const pfActions: StreetAction[] = [];
  if (potType === "srp") {
    pfActions.push({ pos: ipPos,  desc: "오픈 레이즈 (+2.5bb)", isHero: ipPos  === position });
    pfActions.push({ pos: oopPos, desc: "콜",                    isHero: oopPos === position });
    if (extraOpps.length > 0)
      pfActions.push({ pos: extraOpps.join("/"), desc: "폴드" });
  } else {
    // OOP opens → IP 3bets → OOP calls
    pfActions.push({ pos: oopPos, desc: "오픈 레이즈 (+2.5bb)", isHero: oopPos === position });
    pfActions.push({ pos: ipPos,  desc: "3bet (+9bb)",            isHero: ipPos  === position });
    pfActions.push({ pos: oopPos, desc: "콜",                     isHero: oopPos === position });
    if (extraOpps.length > 0)
      pfActions.push({ pos: extraOpps.join("/"), desc: "폴드" });
  }
  logs.push({ street: "프리플랍", actions: pfActions });

  // ── Flop (if current is turn or river) ───────────────────────────────────
  if (street === "turn" || street === "river") {
    const flopActions: StreetAction[] = [];
    const betHappened = Math.random() < 0.5;
    flopActions.push({ pos: oopPos, desc: "체크", isHero: oopPos === position });
    if (betHappened) {
      flopActions.push({ pos: ipPos,  desc: "베팅 (1/2 팟)", isHero: ipPos  === position });
      flopActions.push({ pos: oopPos, desc: "콜",             isHero: oopPos === position });
    } else {
      flopActions.push({ pos: ipPos, desc: "체크", isHero: ipPos === position });
    }
    logs.push({ street: "플랍", board: board.slice(0, 3), actions: flopActions });
  }

  // ── Turn (if current is river) ────────────────────────────────────────────
  if (street === "river") {
    const turnActions: StreetAction[] = [];
    const betHappened = Math.random() < 0.45;
    turnActions.push({ pos: oopPos, desc: "체크", isHero: oopPos === position });
    if (betHappened) {
      turnActions.push({ pos: ipPos,  desc: "베팅 (2/3 팟)", isHero: ipPos  === position });
      turnActions.push({ pos: oopPos, desc: "콜",              isHero: oopPos === position });
    } else {
      turnActions.push({ pos: ipPos, desc: "체크", isHero: ipPos === position });
    }
    logs.push({ street: "턴", board: [board[3]], actions: turnActions });
  }

  return logs;
}

export interface PostFlopOptions {
  isInPosition?: boolean;
  numPlayers?: 2 | 3;
  potType?: "srp" | "3bet_pot";
}

export function generatePostFlopScenario(
  difficulty: Difficulty,
  street: "flop" | "turn" | "river",
  tableSize: number = 6,
  options: PostFlopOptions = {},
): Scenario {
  const clampedSize = Math.min(Math.max(Math.round(tableSize), 2), 9);
  const numPlayers: 2 | 3 = options.numPlayers ?? (Math.random() < 0.6 ? 2 : 3);
  const potType = options.potType ?? (Math.random() < 0.75 ? "srp" : "3bet_pot");
  const isInPosition = options.isInPosition ?? Math.random() < 0.5;

  const ipPositions: Position[] = ["BTN", "CO"];
  const oopPositions: Position[] = ["UTG", "HJ", "SB"];
  const position = isInPosition
    ? ipPositions[Math.floor(Math.random() * ipPositions.length)]
    : oopPositions[Math.floor(Math.random() * oopPositions.length)];

  const effectiveStack = potType === "3bet_pot" ? 85 : 92;
  const potSize = potType === "3bet_pot" ? 18 : 7;

  const allHands = [
    "AA","KK","QQ","JJ","TT","99","88","77","66","55","44","33","22",
    "AKs","AQs","AJs","ATs","A9s","A8s","A7s","A6s","A5s","A4s","A3s","A2s",
    "AKo","AQo","AJo","ATo",
    "KQs","KJs","KTs","K9s","KQo","KJo",
    "QJs","QTs","QJo","JTs","J9s","T9s","T8s","98s","97s","87s","76s","65s","54s",
  ];

  // Filter to hands that are in the GTO opening range for this position at 100bb
  const posRangeData = (rfiRanges.positions as Record<string, Record<string, Record<string, { open: number }>>>)[position];
  const stackRangeData = posRangeData?.["100bb"] ?? posRangeData?.["50bb"] ?? {};
  const rangeHands = allHands.filter(h => (stackRangeData[h]?.open ?? 0) >= 0.05);
  const handPool = rangeHands.length >= 5 ? rangeHands : allHands;
  const hand = handPool[Math.floor(Math.random() * handPool.length)];
  const heroCards = assignHeroSuits(hand);
  const deck = shuffleArr(buildDeckExcluding(heroCards));
  const totalBoardCards = street === "flop" ? 3 : street === "turn" ? 4 : 5;
  const board = deck.slice(0, totalBoardCards);

  const { category: handCategory, label: handStrengthLabel } = evalHandOnBoard(heroCards, board);

  // Determine which opponent positions are in the pot
  const priorityOpponents: Record<Position, Position[]> = {
    BTN: ["BB", "SB", "UTG", "HJ", "CO"],
    CO:  ["BB", "BTN", "SB", "UTG", "HJ"],
    HJ:  ["BB", "BTN", "CO", "SB", "UTG"],
    UTG: ["BB", "BTN", "CO", "HJ", "SB"],
    SB:  ["BB", "BTN", "CO", "HJ", "UTG"],
    BB:  ["BTN", "CO", "SB", "HJ", "UTG"],
  };
  const allTablePositions = HERO_POSITIONS_BY_TABLE_SIZE[clampedSize];
  const available = allTablePositions.filter(p => p !== position);
  const ordered = (priorityOpponents[position] ?? available).filter(p => available.includes(p));
  const opponents = ordered.slice(0, numPlayers - 1);
  const activeSeatPositions: Position[] = [position, ...opponents];

  // Priority 1 & 2: Precompute range percentile + Monte Carlo equity.
  // Stored in Scenario so evaluateDecision() reuses them without re-running Monte Carlo.
  const oppRangesForGen = opponents.map(p => buildOpponentRange(p, "100bb"));
  const primaryOppRange = oppRangesForGen[0] ?? buildOpponentRange("BB", "100bb");
  const narrowedForGen = oppRangesForGen.map(range => {
    let r = range;
    if (street === "turn" || street === "river") {
      r = narrowRangeByAction(r, board.slice(0, 3), "check");
      r = narrowRangeByAction(r, board.slice(0, 3), "call");
    }
    if (street === "river") r = narrowRangeByAction(r, board.slice(0, 4), "check");
    return r;
  });
  const heroEquity       = estimateMultiwayEquity(heroCards, board, narrowedForGen, 300);
  const rangePercentile  = handPercentileInRange(hand, primaryOppRange, board);

  // 35% chance: hero faces opponent's bet
  const facingBet = Math.random() < 0.35;
  const _betRand = Math.random();
  const opponentBetSize = facingBet
    ? (_betRand < 0.43 ? "bet_50" : _betRand < 0.82 ? "bet_67" : "bet_allin")
    : undefined;
  const bettorPosition: Position | undefined = facingBet && opponents.length > 0
    ? opponents[0]
    : undefined;
  const OPP_BET_LABELS: Record<string, string> = { bet_50: "1/2 팟", bet_67: "2/3 팟", bet_allin: "올인" };

  const streetKo = street === "flop" ? "플랍" : street === "turn" ? "턴" : "리버";
  const ctxKo = numPlayers === 2 ? "헤즈업" : "멀티웨이";
  const posKo = isInPosition ? "IP" : "OOP";
  const oppBetKo = opponentBetSize ? ` | 상대 ${OPP_BET_LABELS[opponentBetSize]} 베팅` : "";

  return {
    id: `${street}-${position}-${hand}-${Date.now()}`,
    type: street,
    difficulty,
    position,
    hand,
    stackDepth: "100bb",
    tableSize: clampedSize,
    actionHistory: [],
    questionText: `${streetKo} · ${ctxKo} · ${posKo}${oppBetKo} | 보드: ${board.join(" ")} | ${hand} (${handStrengthLabel}) | 팟: ${potSize}bb · 스택: ${effectiveStack}bb`,
    board,
    heroCards,
    potSize,
    effectiveStack,
    isInPosition,
    numPlayers,
    potType,
    handStrengthLabel,
    handCategory,
    activeSeatPositions,
    facingAction: facingBet ? ("bet" as const) : undefined,
    opponentBetSize,
    bettorPosition,
    streetHistory: buildStreetHistory(street, position, opponents, isInPosition, potType, board),
    heroEquity,
    rangePercentile,
  };
}
