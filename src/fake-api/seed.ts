import type { Keyword } from "./types.js";

/**
 * Made-up sample data. Invented products, invented campaigns, invented bids.
 * Kept small on purpose so every test can reason about exact values.
 */
export function seedKeywords(now: string): Keyword[] {
  return [
    { id: "kw-101", text: "blue water bottle", campaign: "Bottles - Exact", bid: 0.5, updatedAt: now },
    { id: "kw-102", text: "insulated water bottle", campaign: "Bottles - Exact", bid: 0.75, updatedAt: now },
    { id: "kw-201", text: "bamboo lunch box", campaign: "Lunch Boxes - Phrase", bid: 0.4, updatedAt: now },
    { id: "kw-202", text: "kids lunch box", campaign: "Lunch Boxes - Phrase", bid: 0.6, updatedAt: now },
    { id: "kw-301", text: "yoga mat thick", campaign: "Yoga - Broad", bid: 1.1, updatedAt: now },
  ];
}
