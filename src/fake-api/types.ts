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
