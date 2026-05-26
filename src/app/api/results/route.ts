import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import type { ResultRecord } from "@/lib/supabase/db";

const DATA_DIR = path.join(process.cwd(), "user_data");
const FILE_PATH = path.join(DATA_DIR, "results.json");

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
    await fs.writeFile(FILE_PATH, JSON.stringify([], null, 2), "utf-8");
  }
}

// 1. 결과 조회 (GET) - 특정 세션의 퀴즈 이력 반환
export async function GET(request: Request) {
  try {
    await ensureFile();
    const { searchParams } = new URL(request.url);
    const token = searchParams.get("token");
    const limitStr = searchParams.get("limit");
    const limit = limitStr ? parseInt(limitStr, 10) : 50;

    if (!token) {
      return NextResponse.json({ success: false, error: "세션 토큰이 누락되었습니다." }, { status: 400 });
    }

    const data = await fs.readFile(FILE_PATH, "utf-8");
    const results: ResultRecord[] = JSON.parse(data);

    // 해당 세션 토큰에 필터링 및 오름차순(시간 흐름 순) 정렬된 목록 최근 limit개 반환
    const userResults = results
      .filter((r) => r.session_token === token)
      .slice(-limit); // 최근 N개 가져옴

    return NextResponse.json({ success: true, data: userResults });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("Results GET API Error:", err);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

// 2. 결과 기록 (POST)
export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  return withWriteLock(async () => {
    try {
      await ensureFile();
      const {
        session_token, scenario_id, scenario_type,
        position, hand, chosen_action,
        gto_frequency, ev_loss, is_optimal, grade,
      } = body ?? {};

      if (!session_token) {
        return NextResponse.json({ success: false, error: "세션 토큰이 필요합니다." }, { status: 400 });
      }

      const data = await fs.readFile(FILE_PATH, "utf-8");
      const results: ResultRecord[] = JSON.parse(data);

      const newResult: ResultRecord = {
        id: `res_${Date.now()}_${Math.random().toString(36).slice(2)}`,
        session_token, scenario_id, scenario_type,
        position, hand, chosen_action,
        gto_frequency: Number(gto_frequency),
        ev_loss: Number(ev_loss),
        is_optimal: Boolean(is_optimal),
        grade,
        created_at: new Date().toISOString(),
      };

      results.push(newResult);
      await fs.writeFile(FILE_PATH, JSON.stringify(results, null, 2), "utf-8");

      return NextResponse.json({ success: true, data: newResult });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error("Results POST API Error:", err);
      return NextResponse.json({ success: false, error: message }, { status: 500 });
    }
  });
}
