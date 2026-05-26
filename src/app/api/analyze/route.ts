import OpenAI from "openai";
import { NextRequest } from "next/server";
import { Scenario, EvaluationResult } from "@/lib/gto/evaluator";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

const STREET_LABELS: Record<string, string> = {
  rfi: "프리플랍 (RFI)",
  "3bet": "프리플랍 (3-bet 대응)",
  blind_defense: "프리플랍 (블라인드 디펜스)",
  flop: "플랍",
  turn: "턴",
  river: "리버",
};

const STACK_LABELS: Record<string, string> = {
  "100bb": "100bb (딥스택)",
  "50bb": "50bb (미드스택)",
  "25bb": "25bb (숏스택)",
};

function buildPrompt(scenario: Scenario, result: EvaluationResult): string {
  const gtoLines = result.gtoActions
    .map((a) => `  - ${a.label}: ${Math.round(a.frequency * 100)}%`)
    .join("\n");

  const boardStr = scenario.board?.join(" ") ?? "없음";
  const heroCardsStr = scenario.heroCards ? scenario.heroCards.join(" ") : scenario.hand;
  const streetLabel = STREET_LABELS[scenario.type] ?? scenario.type;
  const stackLabel = STACK_LABELS[scenario.stackDepth] ?? scenario.stackDepth;

  const facingDesc = scenario.facingAction === "bet"
    ? scenario.opponentBetSize === "bet_allin"
      ? "상대 올인 대응"
      : scenario.opponentBetSize === "bet_67"
      ? "상대 2/3 팟 베팅 대응"
      : "상대 1/2 팟 베팅 대응"
    : scenario.type === "rfi"
    ? "폴드 투 히어로 (오픈 기회)"
    : "이니셔티브 (C-bet 또는 체크)";

  const chosenActionDesc = (() => {
    if (result.chosenSize === "raise_allin") return "올인 (셔브)";
    if (result.chosenAction === "fold" && scenario.position === "BB" && !scenario.facingAction)
      return "체크 (무료 진입)";
    if (result.chosenAction === "call" && scenario.opponentBetSize === "bet_allin")
      return "콜 (올인)";
    const map: Record<string, string> = {
      fold: "폴드", call: "콜", raise: "레이즈", check: "체크", bet: "베팅",
    };
    return map[result.chosenAction] ?? result.chosenAction;
  })();

  const postFlopCtx = scenario.board
    ? `\n보드: ${boardStr}
히어로 실제 카드: ${heroCardsStr}
핸드 강도: ${scenario.handStrengthLabel ?? "알 수 없음"}
팟: ${scenario.potSize}bb | 스택: ${scenario.effectiveStack}bb
포지션: ${scenario.isInPosition ? "IP (인포지션)" : "OOP (아웃포지션)"}
플레이어 수: ${(scenario.numPlayers ?? 2) > 2 ? "멀티웨이" : "헤즈업"}`
    : "";

  return `당신은 GTO 포커 코치입니다. 다음 핸드를 초보자도 이해할 수 있도록 한국어로 분석해 주세요.

## 핸드 정보
거리: ${streetLabel}
포지션: ${scenario.position}
핸드: ${scenario.hand}
스택: ${stackLabel}
테이블: ${scenario.tableSize}인 테이블
상황: ${facingDesc}${postFlopCtx}

## 플레이어 선택
선택한 액션: ${chosenActionDesc}
GTO 빈도: ${Math.round(result.chosenFrequency * 100)}%
EV 손실: ${result.evLoss > 0 ? `-${result.evLoss}bb` : "0bb"}
판정: ${result.grade === "excellent" ? "완벽" : result.grade === "good" ? "좋음" : result.grade === "ok" ? "아쉬움" : "실수"}

## GTO 최적 전략
${gtoLines}

## 분석 요청
위 핸드를 GTO 관점에서 다음 항목으로 분석해 주세요:
1. **핸드 강도 평가**: 이 보드/상황에서 해당 핸드의 위치
2. **GTO 수치 근거**: 왜 이런 비율이 나왔는지 설명
3. **히어로 선택 평가**: 선택의 장단점
4. **실전 팁**: 비슷한 상황에서 기억할 핵심 포인트 1~2가지

간결하고 명확하게 작성하되, 초보자가 이해할 수 있는 수준으로 설명해 주세요. 마크다운 헤딩(##, ###)은 사용하지 말고 **굵은 글씨**와 줄바꿈만 사용해 주세요.`;
}

export async function POST(request: NextRequest) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return new Response("OPENAI_API_KEY가 설정되지 않았습니다.", { status: 500 });
  }

  let scenario: Scenario;
  let result: EvaluationResult;
  try {
    ({ scenario, result } = await request.json());
  } catch {
    return new Response("잘못된 요청입니다.", { status: 400 });
  }

  const prompt = buildPrompt(scenario, result);

  const encoder = new TextEncoder();
  const readable = new ReadableStream({
    async start(controller) {
      try {
        const stream = await client.chat.completions.create({
          model: "gpt-4o-mini",
          max_tokens: 800,
          stream: true,
          messages: [{ role: "user", content: prompt }],
        });
        for await (const chunk of stream) {
          const text = chunk.choices[0]?.delta?.content ?? "";
          if (text) controller.enqueue(encoder.encode(text));
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });

  return new Response(readable, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache",
      "X-Accel-Buffering": "no",
    },
  });
}
