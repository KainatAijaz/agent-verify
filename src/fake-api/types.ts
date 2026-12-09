/** A made-up ad keyword. Nothing here comes from a real account. */
export interface Keyword {
  id: string;
  text: string;
  campaign: string;
  bid: number;
  updatedAt: string;
}

/** One entry in the platform's own change history for a keyword. */
export interface ChangeEvent {
  keywordId: string;
  field: "bid";
  oldValue: number;
  newValue: number;
  actor: string;
  at: string;
}

/**
 * How the fake platform behaves. "normal" is honest; every other mode
 * misbehaves on purpose, in one specific way real platforms sometimes do.
 */
export const MODES = [
  "normal", // applies the change and says so
  "ghost-success", // applies the change, then reports a timeout
  "silent-drop", // says OK, but never applies the change
  "other-actor", // someone else edits the bid right after the agent reads it
  "slow-sync", // the change is applied, but reads show the old value for a while
  "duplicate-accept", // applies the change and records it twice
  "clamp", // stores a different value than asked (min/max), says OK anyway
] as const;

export type Mode = (typeof MODES)[number];

export function isMode(value: unknown): value is Mode {
  return typeof value === "string" && (MODES as readonly string[]).includes(value);
}
