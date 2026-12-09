import { seedKeywords } from "./seed.js";
import type { ChangeEvent, Keyword, Mode } from "./types.js";

/** A clock we can control in tests. Real time by default. */
export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };

/** Knobs for the misbehaving modes. Defaults are small and easy to reason about. */
export interface StoreOptions {
  /** slow-sync: how long reads keep showing the old value. */
  syncLagMs: number;
  /** other-actor: who the "someone else" is, and how much they move the bid. */
  otherActor: string;
  otherActorStep: number;
  /** clamp: the platform's allowed bid range. */
  minBid: number;
  maxBid: number;
}

export const defaultOptions: StoreOptions = {
  syncLagMs: 2 * 60_000,
  otherActor: "someone-else",
  otherActorStep: 0.05,
  minBid: 0.05,
  maxBid: 1.0,
};

/** slow-sync bookkeeping: what reads should show until the lag passes. */
interface PendingSync {
  staleBid: number;
  staleUpdatedAt: string;
  visibleAt: number;
}

/**
 * The fake platform's state: keywords and their change history.
 * Pure in-memory, no I/O, so it can be tested without starting a server.
 */
export class FakeAdsStore {
  private keywords = new Map<string, Keyword>();
  private history: ChangeEvent[] = [];
  private mode: Mode = "normal";
  private pending = new Map<string, PendingSync>();
  private otherActorDone = new Set<string>();
  private readonly options: StoreOptions;

  constructor(
    private readonly clock: Clock = systemClock,
    options: Partial<StoreOptions> = {},
  ) {
    this.options = { ...defaultOptions, ...options };
    this.reset();
  }

  /** Back to the seed data, an empty history and normal mode. */
  reset(): void {
    const now = this.clock.now().toISOString();
    this.keywords = new Map(seedKeywords(now).map((k) => [k.id, k]));
    this.history = [];
    this.mode = "normal";
    this.pending.clear();
    this.otherActorDone.clear();
  }

  setMode(mode: Mode): void {
    this.mode = mode;
    this.otherActorDone.clear();
  }

  getMode(): Mode {
    return this.mode;
  }

  /** True if the keyword exists. Never triggers any misbehaviour. */
  has(id: string): boolean {
    return this.keywords.has(id);
  }

  /** What a client sees when it reads a keyword. Some modes bend this. */
  getKeyword(id: string): Keyword | undefined {
    const k = this.keywords.get(id);
    if (!k) return undefined;
    const seen = this.visible(k);

    if (this.mode === "other-actor" && !this.otherActorDone.has(id)) {
      // The agent gets the current value... and someone else changes it right after.
      this.otherActorDone.add(id);
      this.apply(k, k.bid + this.options.otherActorStep, this.options.otherActor);
    }
    return seen;
  }

  listKeywords(): Keyword[] {
    return [...this.keywords.values()].map((k) => this.visible(k));
  }

  /** Change a bid. What really happens depends on the mode. */
  setBid(id: string, bid: number, actor: string): Keyword {
    const k = this.keywords.get(id);
    if (!k) throw new NotFoundError(id);
    if (!Number.isFinite(bid) || bid <= 0) throw new ValidationError(`bid must be a positive number, got ${bid}`);
    const asked = round2(bid);

    switch (this.mode) {
      case "silent-drop":
        // Say it worked. Change nothing, record nothing.
        return { ...k, bid: asked, updatedAt: this.clock.now().toISOString() };

      case "ghost-success":
        // The change really happens... but the caller is told it failed.
        this.apply(k, asked, actor);
        throw new GhostTimeoutError("upstream timeout");

      case "duplicate-accept":
        // One request, two changes in the platform's history.
        this.apply(k, asked, actor);
        this.apply(k, asked, actor);
        return { ...k };

      case "clamp": {
        // Store a value inside the allowed range, but echo back what was asked.
        const stored = Math.min(this.options.maxBid, Math.max(this.options.minBid, asked));
        this.apply(k, stored, actor);
        return { ...k, bid: asked };
      }

      case "slow-sync": {
        const before = { staleBid: k.bid, staleUpdatedAt: k.updatedAt };
        this.apply(k, asked, actor);
        this.pending.set(id, { ...before, visibleAt: this.clock.now().getTime() + this.options.syncLagMs });
        return { ...k };
      }

      default:
        this.apply(k, asked, actor);
        return { ...k };
    }
  }

  /** The platform's own change history. Always the truth, in every mode. */
  getHistory(id: string): ChangeEvent[] {
    return this.history.filter((e) => e.keywordId === id).map((e) => ({ ...e }));
  }

  /** Really change the bid and record who did it. */
  private apply(k: Keyword, value: number, actor: string): void {
    const at = this.clock.now().toISOString();
    const newValue = round2(value);
    this.history.push({ keywordId: k.id, field: "bid", oldValue: k.bid, newValue, actor, at });
    k.bid = newValue;
    k.updatedAt = at;
  }

  /** A copy of the keyword as a reader sees it right now (slow-sync may show an old value). */
  private visible(k: Keyword): Keyword {
    const p = this.pending.get(k.id);
    if (p && this.clock.now().getTime() < p.visibleAt) {
      return { ...k, bid: p.staleBid, updatedAt: p.staleUpdatedAt };
    }
    if (p) this.pending.delete(k.id);
    return { ...k };
  }
}

/** Ad platforms work in cents. */
function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export class NotFoundError extends Error {
  constructor(id: string) {
    super(`keyword ${id} not found`);
  }
}

export class ValidationError extends Error {}

/** The platform applied the change but reported a failure. */
export class GhostTimeoutError extends Error {}
