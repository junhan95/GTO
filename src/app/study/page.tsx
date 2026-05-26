import { StudyClient } from "./StudyClient";
import type { Difficulty, StreetMode } from "@/lib/gto/evaluator";

const VALID_DIFFICULTIES: Difficulty[] = ["beginner", "intermediate", "advanced"];
const VALID_POSITIONS = ["UTG", "UTG1", "UTG2", "LJ", "HJ", "CO", "BTN", "SB", "BB"];
const VALID_STREET_MODES: StreetMode[] = ["preflop", "flop", "turn", "river", "all"];

interface PageProps {
  searchParams: Promise<{
    difficulty?: string;
    players?: string;
    position?: string;
    focusType?: string;
  }>;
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

  const rawPosition = params.position?.toUpperCase() ?? "";
  const initialPosition = VALID_POSITIONS.includes(rawPosition) ? rawPosition : undefined;

  const rawFocusType = params.focusType as StreetMode;
  const initialStreetMode = VALID_STREET_MODES.includes(rawFocusType) ? rawFocusType : undefined;

  return (
    <StudyClient
      difficulty={resolvedDifficulty}
      initialTableSize={initialTableSize}
      initialPosition={initialPosition}
      initialStreetMode={initialStreetMode}
    />
  );
}
