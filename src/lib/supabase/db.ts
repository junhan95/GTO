import { Scenario, EvaluationResult, Position } from "../gto/evaluator";

export interface PositionStat {
  total: number;
  optimal: number;
}

export interface ResultRecord {
  id: string;
  session_token: string;
  scenario_id: string;
  scenario_type: string;
  position: string;
  hand: string;
  chosen_action: string;
  gto_frequency: number;
  ev_loss: number;
  is_optimal: boolean;
  grade: string;
  created_at: string;
}

export interface UserStatsData {
  session_token: string;
  total_hands: number;
  optimal_count: number;
  total_ev_loss: number;
  streak_current: number;
  streak_best: number;
  position_stats: Record<string, PositionStat>;
  updated_at?: string;
}

// 1. 사용자 로컬 세션 생성 및 저장
export async function saveUserSession(sessionToken: string, userLevel: string): Promise<boolean> {
  try {
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionToken, userLevel }),
    });
    if (!res.ok) throw new Error(`HTTP Error ${res.status}`);
    const result = await res.json();
    return result.success;
  } catch (err) {
    console.warn("로컬 세션 저장 에러 발생:", err);
    return false;
  }
}

// 2. 사용자의 개별 퀴즈 판단 결과를 로컬 파일에 저장
export async function saveUserResult(
  sessionToken: string,
  scenario: Scenario,
  evaluation: EvaluationResult
): Promise<boolean> {
  try {
    const res = await fetch("/api/results", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        session_token: sessionToken,
        scenario_id: scenario.id,
        scenario_type: scenario.type,
        position: scenario.position,
        hand: scenario.hand,
        chosen_action: evaluation.chosenAction,
        gto_frequency: evaluation.chosenFrequency,
        ev_loss: evaluation.evLoss,
        is_optimal: evaluation.isOptimal,
        grade: evaluation.grade,
      }),
    });
    if (!res.ok) throw new Error(`HTTP Error ${res.status}`);
    const result = await res.json();
    return result.success;
  } catch (err) {
    console.warn("로컬 퀴즈 결과 저장 에러 발생:", err);
    return false;
  }
}

// 3. 누적 사용자 로컬 통계를 업데이트
export async function updateUserStats(
  sessionToken: string,
  isOptimal: boolean,
  evLoss: number,
  position: Position
): Promise<boolean> {
  try {
    const res = await fetch("/api/stats", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionToken, isOptimal, evLoss, position }),
    });
    if (!res.ok) throw new Error(`HTTP Error ${res.status}`);
    const result = await res.json();
    return result.success;
  } catch (err) {
    console.warn("로컬 통계 데이터 업데이트 에러 발생:", err);
    return false;
  }
}

// 4. 특정 세션의 로컬 통계 요약 조회
export async function fetchUserStats(sessionToken: string): Promise<UserStatsData | null> {
  try {
    const res = await fetch(`/api/stats?token=${sessionToken}`);
    if (!res.ok) throw new Error(`HTTP Error ${res.status}`);
    const result = await res.json();
    if (result.success) {
      return result.data;
    }
    return null;
  } catch (err) {
    console.warn("로컬 통계 데이터 로딩 에러:", err);
    return null;
  }
}

// 5. 최근 로컬 퀴즈 풀이 이력 목록 조회
export async function fetchUserResults(sessionToken: string, limit = 50): Promise<ResultRecord[]> {
  try {
    const res = await fetch(`/api/results?token=${sessionToken}&limit=${limit}`);
    if (!res.ok) throw new Error(`HTTP Error ${res.status}`);
    const result = await res.json();
    if (result.success) {
      return result.data || [];
    }
    return [];
  } catch (err) {
    console.warn("로컬 퀴즈 목록 로딩 에러:", err);
    return [];
  }
}
