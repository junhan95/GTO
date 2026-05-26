import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

const DATA_DIR = path.join(process.cwd(), "user_data");
const FILE_PATH = path.join(DATA_DIR, "stats.json");

// 동시 쓰기 요청을 순서대로 처리하는 직렬화 큐
let writeQueue: Promise<void> = Promise.resolve();
function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeQueue.then(fn);
  writeQueue = next.then(() => undefined, () => undefined);
  return next;
}

async function ensureFile() {
  try {
    await fs.mkdir(DATA_DIR, { recursive: true });
  } catch {}
  try {
    await fs.access(FILE_PATH);
  } catch {
    await fs.writeFile(FILE_PATH, JSON.stringify({}, null, 2), "utf-8");
  }
}

// 1. 통계 요약 조회 (GET)
export async function GET(request: Request) {
  try {
    await ensureFile();
    const { searchParams } = new URL(request.url);
    const token = searchParams.get("token");

    if (!token) {
      return NextResponse.json({ success: false, error: "세션 토큰이 필요합니다." }, { status: 400 });
    }

    const data = await fs.readFile(FILE_PATH, "utf-8");
    const statsMap = JSON.parse(data);
    const userStats = statsMap[token] || null;

    return NextResponse.json({ success: true, data: userStats });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Stats GET API Error:", err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

// 2. 통계 요약 업데이트 및 점진 누적 (POST)
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  return withWriteLock(async () => {
  try {
    await ensureFile();
    const { sessionToken, isOptimal, evLoss, position } = body ?? {};

    if (!sessionToken) {
      return NextResponse.json({ success: false, error: "세션 토큰이 필요합니다." }, { status: 400 });
    }

    const data = await fs.readFile(FILE_PATH, "utf-8");
    const statsMap = JSON.parse(data);

    let existing = statsMap[sessionToken];
    const optimalInc = isOptimal ? 1 : 0;
    const lossInc = Number(evLoss) || 0;

    if (existing) {
      // 기존 통계 데이터 누적 및 갱신
      const currentStreak = isOptimal ? (existing.streak_current || 0) + 1 : 0;
      const bestStreak = Math.max(existing.streak_best || 0, currentStreak);

      const positionStats = { ...(existing.position_stats || {}) };
      if (!positionStats[position]) {
        positionStats[position] = { total: 0, optimal: 0 };
      }
      positionStats[position] = {
        total: positionStats[position].total + 1,
        optimal: positionStats[position].optimal + optimalInc,
      };

      statsMap[sessionToken] = {
        session_token: sessionToken,
        total_hands: (existing.total_hands || 0) + 1,
        optimal_count: (existing.optimal_count || 0) + optimalInc,
        total_ev_loss: Number((Number(existing.total_ev_loss || 0) + lossInc).toFixed(2)),
        streak_current: currentStreak,
        streak_best: bestStreak,
        position_stats: positionStats,
        updated_at: new Date().toISOString(),
      };
    } else {
      // 신규 통계 데이터 생성
      const positionStats = {
        [position]: { total: 1, optimal: optimalInc },
      };

      statsMap[sessionToken] = {
        session_token: sessionToken,
        total_hands: 1,
        optimal_count: optimalInc,
        total_ev_loss: Number(lossInc.toFixed(2)),
        streak_current: isOptimal ? 1 : 0,
        streak_best: isOptimal ? 1 : 0,
        position_stats: positionStats,
        updated_at: new Date().toISOString(),
      };
    }

    await fs.writeFile(FILE_PATH, JSON.stringify(statsMap, null, 2), "utf-8");

    return NextResponse.json({ success: true, data: statsMap[sessionToken] });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Stats POST API Error:", err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
  });
}
