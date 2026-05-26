/**
 * replay.ts
 *
 * Shared types and constants for hand replay / review feature.
 * SavedHandRecord objects are serialized to localStorage after each AI game hand.
 */

export interface SerializedCard {
  rank: string;
  suit: string;
}

export interface ReplayPlayerState {
  id: number;
  isHero: boolean;
  position: string;
  chips: number;
  bet: number;
  folded: boolean;
  isAllIn: boolean;
  lastAction: string;
  holeCards: [SerializedCard, SerializedCard] | null;
}

/**
 * A single state snapshot captured after each log entry is added.
 * newLogLines contains the log entries that triggered this snapshot.
 */
export interface ReplayStep {
  street: string;
  community: SerializedCard[];
  pot: number;
  currentBet: number;
  players: ReplayPlayerState[];
  newLogLines: string[];
}

export interface SavedHandRecord {
  id: string;
  handNum: number;
  timestamp: string;
  gameType: "cash" | "tournament";
  bigBlind: number;
  numPlayers: number;
  steps: ReplayStep[];
  result: { winnerId: number; amount: number; handName: string }[];
}

export const HAND_HISTORY_KEY = "gto_hand_history";
export const MAX_SAVED_HANDS  = 20;
