# ♠ GTO Poker Trainer

> **텍사스 홀덤 GTO 전략 트레이닝 앱** — AI 가상게임, 핸드 복기, 레인지 연습을 한 곳에서.

---

## 주요 기능

### AI 가상게임
- **6~9인 멀티 AI 대전** — Easy / 보통 / 어려움 난이도
- **GTO 기반 AI 의사결정** — ICM 압박, 푸시폴드, 포지션 별 레인지 적용
- **쇼다운 애니메이션** — 히어로 카드 공개, 우승 핸드 카드 lift + 골드 하이라이트
- **승리 폭죽 효과** — 모달 주위 캔버스 파티클 애니메이션
- **SNG 토너먼트 모드** — 순위별 결과 모달 (1위 🏆 / 2위 🥈 / 3위 🥉)
- **AI 복기 (GPT 분석)** — 핸드 종료 후 GTO 관점 스트리밍 분석

### 핸드 복기
- **플레이 기록 저장** — 모든 핸드 자동 저장 (localStorage)
- **스트리트별 재생** — 프리플랍 / 플랍 / 턴 / 리버 단계별 확인
- **필터 & 정렬** — 승/패 필터, bb 획득순 정렬
- **AI 복기 분석** — 마크다운 컬러 렌더링, 섹션별 테마 스타일

### 레인지 연습 (Study)
- **RFI / 3-bet 시나리오** — 포지션별 오픈 레인지 드릴
- **즉시 피드백** — GTO 권장 액션과 비교, 정오답 설명
- **마일스톤 레슨** — 10핸드마다 전략 팁 제공

---

## 기술 스택

| 구분 | 기술 |
|------|------|
| Framework | Next.js 16 (App Router, Turbopack) |
| Language | TypeScript |
| Styling | Tailwind CSS v4 |
| AI 분석 | OpenAI GPT-4o (스트리밍) |
| 상태 관리 | React useState / useReducer / useRef |
| 데이터 저장 | localStorage (핸드 히스토리) |
| 포커 엔진 | 자체 구현 (eval.ts — 핸드 스트렝스, 에쿼티, ICM) |

---

## 프로젝트 구조

```
src/
├── app/
│   ├── ai-game/          # AI 가상게임 페이지
│   ├── hand-review/      # 핸드 복기 페이지
│   ├── study/            # 레인지 연습 페이지
│   ├── level/            # 블라인드 레벨 안내
│   └── api/
│       └── analyze-game/ # GPT 스트리밍 분석 API
├── components/poker/
│   ├── RangeGrid         # 13×13 핸드 레인지 그리드
│   ├── ActionHistoryPanel
│   ├── PostFlopActionPanel
│   └── RaiseSizingSlider
├── lib/
│   ├── poker/
│   │   ├── deck.ts       # 덱 생성, 카드 유틸
│   │   └── eval.ts       # 핸드 평가, 에쿼티, getBestHandCards
│   ├── gto/
│   │   └── icm.ts        # ICM 계산, 푸시폴드, 블라인드 구조
│   └── replay.ts         # 핸드 기록 저장/불러오기
└── data/
    └── ranges/
        └── rfi.json      # RFI 레인지 데이터
```

---

## 시작하기

```bash
# 의존성 설치
npm install

# 개발 서버 실행
npm run dev
```

[http://localhost:3000](http://localhost:3000) 에서 확인

### 환경 변수

`.env.local` 파일을 생성하고 다음을 설정하세요:

```env
OPENAI_API_KEY=your_openai_api_key
```

> AI 복기 기능을 사용하지 않을 경우 설정하지 않아도 됩니다.

---

## 게임 설정 옵션

| 옵션 | 선택지 |
|------|--------|
| AI 난이도 | 쉬움 / 보통 / 어려움 |
| 오픈 레이즈 크기 | 2bb / 2.5bb / 3bb |
| 앤티 | 없음 / 0.5bb / 1bb |
| 게임 타입 | 캐쉬 게임 / 토너먼트 |
| 상금 구조 | 위너 테이크 올 / SNG (50/30/20%) |
| 플레이어 수 | 2 / 4 / 6 / 9인 |
| 시작 스택 | 25 / 50 / 100 / 200bb |

---

## 라이선스

Private — All rights reserved.
