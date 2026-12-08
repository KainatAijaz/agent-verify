import { seedKeywords } from "./seed.js";
import type { ChangeEvent, Keyword } from "./types.js";

/** A clock we can control in tests. Real time by default. */
export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };

/**
 * The fake platform's state: keywords and their change history.
 * Pure in-memory, no I/O, so it can be tested without starting a server.
 */
export class FakeAdsStore {
  private keywords = new Map<string, Keyword>();
  private history: ChangeEvent[] = [];

  constructor(private readonly clock: Clock = systemClock) {
    this.reset();
  }

  /** Back to the seed data with an empty history. */
  reset(): void {
    const now = this.clock.now().toISOString();
    this.keywords = new Map(seedKeywords(now).map((k) => [k.id, k]));
    this.history = [];
  }

  getKeyword(id: string): Keyword | undefined {
    const k = this.keywords.get(id);
    return k ? { ...k } : undefined;
  }

  listKeywords(): Keyword[] {
    return [...this.keywords.values()].map((k) => ({ ...k }));
  }

  /** Apply a bid change and record it in the platform's history. */
  setBid(id: string, bid: number, actor: string): Keyword {
    const k = this.keywords.get(id);
    if (!k) throw new NotFoundError(id);
    if (!Number.isFinite(bid) || bid <= 0) throw new ValidationError(`bid must be a positive number, got ${bid}`);
    const at = this.clock.now().toISOString();
    const rounded = Math.round(bid * 100) / 100;
    this.history.push({ keywordId: id, field: "bid", oldValue: k.bid, newValue: rounded, actor, at });
    k.bid = rounded;
    k.updatedAt = at;
    return { ...k };
  }

  getHistory(id: string): ChangeEvent[] {
    return this.history.filter((e) => e.keywordId === id).map((e) => ({ ...e }));
  }
}

export class NotFoundError extends Error {
  constructor(id: string) {
    super(`keyword ${id} not found`);
  }
}

export class ValidationError extends Error {}
