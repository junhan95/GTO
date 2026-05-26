import { StudyClient } from "./StudyClient";
import type { Difficulty } from "@/lib/gto/evaluator";

const VALID_DIFFICULTIES: Difficulty[] = ["beginner", "intermediate", "advanced"];

interface PageProps {
  searchParams: Promise<{ difficulty?: string; players?: string }>;
}

export default async function StudyPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const difficulty = params.difficulty as Difficulty;

  const resolvedDifficulty: Difficulty = VALID_DIFFICULTIES.includes(difficulty)
    ? difficulty
    : "intermediate";

  const rawPlayers = parseInt(params.players ?? "", 10);
  const initialTableSize = Number.isFinite(rawPlayers) && rawPlayers >= 2 && rawPlayers <= 9
    ? rawPlayers
    : 6;

  return <StudyClient difficulty={resolvedDifficulty} initialTableSize={initialTableSize} />;
}
