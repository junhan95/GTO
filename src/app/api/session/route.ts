import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";

const DATA_DIR = path.join(process.cwd(), "user_data");
const FILE_PATH = path.join(DATA_DIR, "sessions.json");

// 디렉토리 및 파일이 존재하지 않는 경우 보장하는 헬퍼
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

export async function POST(request: Request) {
  try {
    await ensureFile();
    const { sessionToken, userLevel } = await request.json();

    if (!sessionToken) {
      return NextResponse.json({ success: false, error: "토큰이 필요합니다." }, { status: 400 });
    }

    const data = await fs.readFile(FILE_PATH, "utf-8");
    const sessions: { token: string; level: string; created_at: string }[] = JSON.parse(data);

    const existingIndex = sessions.findIndex((s) => s.token === sessionToken);
    if (existingIndex > -1) {
      sessions[existingIndex].level = userLevel || sessions[existingIndex].level;
    } else {
      sessions.push({
        token: sessionToken,
        level: userLevel || "beginner",
        created_at: new Date().toISOString(),
      });
    }

    await fs.writeFile(FILE_PATH, JSON.stringify(sessions, null, 2), "utf-8");
    return NextResponse.json({ success: true });
  } catch (err: any) {
    console.error("Session API Error:", err);
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
