import { redirect } from "next/navigation";
import { StudyClient } from "./StudyClient";
import type { Difficulty } from "@/lib/gto/evaluator";

const VALID_DIFFICULTIES: Difficulty[] = ["beginner", "intermediate", "advanced"];

interface PageProps {
  searchParams: Promise<{ difficulty?: string }>;
}

export default async function StudyPage({ searchParams }: PageProps) {
  const params = await searchParams;
  const difficulty = params.difficulty as Difficulty;

  if (!VALID_DIFFICULTIES.includes(difficulty)) {
    redirect("/level");
  }

  return <StudyClient difficulty={difficulty} />;
}
