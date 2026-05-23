import rfiRanges from "@/data/ranges/rfi.json";
import threeBetRanges from "@/data/ranges/3bet.json";

export type Action = "fold" | "call" | "raise" | "threebet" | "open";
export type Position = "UTG" | "HJ" | "CO" | "BTN" | "SB" | "BB";
export type ScenarioType = "rfi" | "3bet" | "blind_defense";
export type Difficulty = "beginner" | "intermediate" | "advanced";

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
}

export interface Scenario {
  id: string;
  type: ScenarioType;
  difficulty: Difficulty;
  position: Position;
  hand: string;
  stackDepth: string;
  villainPosition?: Position;
  actionHistory: string[];
  questionText: string;
}

function getGTOActions(scenario: Scenario): GTOAction[] {
  if (scenario.type === "rfi") {
    const positionRanges = (rfiRanges.positions as Record<string, Record<string, { open: number; fold: number }>>)[scenario.position];
    if (!positionRanges) return [];

    const handData = positionRanges[scenario.hand];
    if (!handData) {
      return [
        { action: "fold", frequency: 1.0, label: "폴드" },
        { action: "raise", frequency: 0.0, label: "오픈 레이즈" },
      ];
    }

    return ([
      { action: "raise" as Action, frequency: handData.open, label: "오픈 레이즈 (2.5bb)" },
      { action: "fold" as Action, frequency: handData.fold, label: "폴드" },
    ] as GTOAction[]).filter(a => a.frequency > 0);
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

    return ([
      { action: "threebet" as Action, frequency: handData.threebet, label: "3bet" },
      { action: "call" as Action, frequency: handData.call, label: "콜" },
      { action: "fold" as Action, frequency: handData.fold, label: "폴드" },
    ] as GTOAction[]).filter(a => a.frequency > 0);
  }

  return [];
}

function getOptimalAction(gtoActions: GTOAction[]): GTOAction {
  return gtoActions.reduce((best, cur) => (cur.frequency > best.frequency ? cur : best), gtoActions[0]);
}

function calculateEvLoss(chosen: GTOAction, optimal: GTOAction, stackDepth: string): number {
  const stackBB = parseInt(stackDepth.replace("bb", "")) || 100;
  const baseDifference = optimal.frequency - chosen.frequency;
  // EV loss estimate: max ~2bb per significant mistake at 100bb
  return Math.round(baseDifference * (stackBB / 50) * 10) / 10;
}

function getGrade(chosenFreq: number, optimalFreq: number): EvaluationResult["grade"] {
  const ratio = optimalFreq > 0 ? chosenFreq / optimalFreq : 0;
  if (chosenFreq >= 0.7) return "excellent";
  if (chosenFreq >= 0.4) return "good";
  if (chosenFreq >= 0.2) return "ok";
  return "mistake";
}

function buildExplanation(scenario: Scenario, chosen: GTOAction, gtoActions: GTOAction[]): string {
  const optimal = getOptimalAction(gtoActions);
  const hand = scenario.hand;
  const pos = scenario.position;

  if (chosen.action === optimal.action && chosen.frequency >= 0.5) {
    return `${hand}은 ${pos}에서 GTO 기준으로 ${optimal.label}이 최적입니다 (빈도 ${Math.round(optimal.frequency * 100)}%). 정확한 판단입니다.`;
  }

  if (optimal.action === "raise" && chosen.action === "fold") {
    return `${hand}은 ${pos}에서 오픈 레이즈해야 합니다 (GTO 빈도 ${Math.round(optimal.frequency * 100)}%). 이 핸드는 충분한 에쿼티와 플레이어빌리티가 있습니다.`;
  }

  if (optimal.action === "fold" && (chosen.action === "raise" || chosen.action === "call")) {
    return `${hand}은 ${pos}에서 폴드해야 합니다. ${pos} 포지션에서 이 핸드를 오픈하기엔 포지션 이점이 부족하고 레인지 압박에 취약합니다.`;
  }

  return `GTO 기준으로 ${optimal.label} (${Math.round(optimal.frequency * 100)}%)이 최적 선택입니다. 혼합 전략이 필요한 상황입니다.`;
}

export function evaluateDecision(scenario: Scenario, chosenAction: Action): EvaluationResult {
  const gtoActions = getGTOActions(scenario);
  const chosen = gtoActions.find(a => a.action === chosenAction) ?? {
    action: chosenAction,
    frequency: 0,
    label: chosenAction,
  };
  const optimal = getOptimalAction(gtoActions);
  const evLoss = calculateEvLoss(chosen, optimal, scenario.stackDepth);
  const grade = getGrade(chosen.frequency, optimal.frequency);
  const explanation = buildExplanation(scenario, chosen, gtoActions);

  return {
    chosenAction,
    chosenFrequency: chosen.frequency,
    gtoActions,
    evLoss,
    isOptimal: chosen.frequency >= 0.5,
    grade,
    explanation,
  };
}

export function generateScenario(difficulty: Difficulty, type: ScenarioType = "rfi"): Scenario {
  const positions: Position[] = ["UTG", "HJ", "CO", "BTN", "SB"];
  const stackDepths: Record<Difficulty, string[]> = {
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

  const hand = allHands[Math.floor(Math.random() * allHands.length)];
  const position = positions[Math.floor(Math.random() * positions.length)];
  const stackDepth = stackDepths[difficulty][Math.floor(Math.random() * stackDepths[difficulty].length)];

  return {
    id: `${type}-${position}-${hand}-${Date.now()}`,
    type,
    difficulty,
    position,
    hand,
    stackDepth,
    actionHistory: ["액션 없음 (폴드 투 액션)"],
    questionText: `${position}에서 ${hand}를 들고 있습니다. (스택: ${stackDepth}, 폴드 투 유). 어떻게 행동하시겠습니까?`,
  };
}
