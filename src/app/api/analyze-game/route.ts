import OpenAI from "openai";
import { NextRequest } from "next/server";

const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

interface GameAnalysisRequest {
  heroCards: string[];
  heroPosition: string;
  community: string[];
  log: string[];
  heroWon: boolean;
  handName: string;
  totalPot: number;
  startStack: number;
}

function buildPrompt(req: GameAnalysisRequest): string {
  const heroCardsStr = req.heroCards.join(" ");
  const communityStr = req.community.length > 0 ? req.community.join(" ") : "없음 (프리플랍 종료)";

  const formattedLog = req.log
    .map(entry => {
      const m = entry.match(/^---(.+)---$/);
      return m ? `\n[${m[1]}]` : `  ${entry}`;
    })
    .join("\n");

  const resultStr = req.heroWon
    ? `히어로 승리 — ${req.handName} (${req.totalPot.toFixed(1)}bb 획득)`
    : `히어로 패배 — 상대 ${req.handName}으로 ${req.totalPot.toFixed(1)}bb 상실`;

  return `당신은 세계 최고 수준의 GTO 포커 코치입니다. 다음 텍사스 홀덤 핸드를 스트리트별로 깊이 있게 분석해 주세요.

## 핸드 정보
히어로: ${req.heroPosition} | ${heroCardsStr} | 스타팅 스택: ${req.startStack}bb
최종 커뮤니티 카드: ${communityStr}

## 핸드 진행 로그
${formattedLog}

## 결과
${resultStr}

---

아래 6개 섹션을 모두 빠짐없이 작성해 주세요. 각 섹션은 **굵은 글씨** 제목으로 시작하고, 내용은 구체적인 수치(에퀴티 %, 벳 사이즈 bb, MDF 등)를 포함해 주세요.

**[1] 핸드 특성 & 에퀴티 맵**
히어로 핸드를 분류하세요(넛 핸드 / 블러프 캐처 / 드로우 / 에어 등). 각 스트리트별로 상대의 예상 레인지 대비 히어로의 대략적인 에퀴티(%)와 핸드 카테고리 변화를 설명하세요. 보드 텍스처(드라이/웨트, 모노톤, 페어드, 커넥티드)도 평가해 주세요.

**[2] 프리플랍 평가**
히어로 포지션에서 해당 핸드의 GTO 플레이(오픈 레이즈 / 콜 / 폴드) 빈도를 평가하세요. 히어로가 선택한 액션의 적절성과, 대안 라인(예: 오픈 레이즈 vs 콜)의 EV 차이를 설명하세요. 포지션 어드밴티지가 포스트플랍에 어떤 영향을 주는지도 언급해 주세요.

**[3] 플랍 분석** (플랍이 없으면 생략)
① 보드 텍스처와 레인지 어드밴티지(히어로 vs 상대 중 누가 이 보드를 더 선호하는지) ② 히어로의 액션이 GTO 전략(C-bet 빈도, 체크 레이즈, 슬로우플레이 등)과 맞는지 ③ 최적 벳 사이즈(팟의 몇 %)와 그 이유를 설명하세요.

**[4] 턴 분석** (턴이 없으면 생략)
① 런아웃 카드가 양측 레인지에 미치는 영향(레인지 업데이트) ② 히어로의 액션 적절성과 대안 라인 비교 ③ 벳 사이징 평가 및 상대의 레이즈에 대한 올바른 대응 방법을 설명하세요.

**[5] 리버 분석** (리버가 없으면 생략)
① 최종 보드에서 상대의 레이즈/벳 레인지 구성(밸류 핸드 vs 블러프 비율) ② 히어로의 결정(폴드/콜/레이즈)에 대한 MDF(최소 방어 빈도) 계산: MDF = 1 - (벳/(벳+팟)) ③ 올인 결정이 EV가 양수인지 음수인지 평가하세요.

**[6] 핵심 교훈 & 개선점**
이 핸드에서 히어로가 범한 실수(또는 잘한 점) 3가지를 구체적으로 요약하고, 다음에 비슷한 상황에서 어떻게 다르게 플레이해야 하는지 실용적인 조언을 제시해 주세요.

마크다운 헤딩(##, ###)은 절대 사용하지 말고, **굵은 글씨**와 줄바꿈만 사용해 주세요. 한국어로 작성하세요.`;
}

export async function POST(request: NextRequest) {
  if (!process.env.OPENAI_API_KEY) {
    return new Response("OPENAI_API_KEY가 설정되지 않았습니다.", { status: 500 });
  }

  let req: GameAnalysisRequest;
  try {
    req = await request.json();
  } catch {
    return new Response("잘못된 요청입니다.", { status: 400 });
  }

  const prompt = buildPrompt(req);
  const encoder = new TextEncoder();

  const readable = new ReadableStream({
    async start(controller) {
      try {
        const stream = await client.chat.completions.create({
          model: "gpt-4o-mini",
          max_tokens: 2000,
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
