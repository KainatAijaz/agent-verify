import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startFakeApi } from "../src/fake-api/server.js";
import { FakeAdsStore, type Clock } from "../src/fake-api/store.js";

/** A clock the test moves by hand, so timestamps are predictable. */
class TestClock implements Clock {
  constructor(private t = Date.parse("2026-01-01T10:00:00Z")) {}
  now() {
    return new Date(this.t);
  }
  advance(minutes: number) {
    this.t += minutes * 60_000;
  }
}

describe("fake ads API (normal mode)", () => {
  const clock = new TestClock();
  let server: Server;
  let url: string;

  beforeAll(async () => {
    ({ server, url } = await startFakeApi(new FakeAdsStore(clock)));
  });
  afterAll(() => new Promise<void>((done) => server.close(() => done())));
  beforeEach(async () => {
    await fetch(`${url}/_reset`, { method: "POST" });
  });

  const putBid = (id: string, bid: unknown, actor = "agent") =>
    fetch(`${url}/keywords/${id}/bid`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ bid, actor }),
    });

  it("lists the made-up seed keywords", async () => {
    const res = await fetch(`${url}/keywords`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as unknown[];
    expect(body).toHaveLength(5);
  });

  it("returns one keyword with its current bid", async () => {
    const res = await fetch(`${url}/keywords/kw-101`);
    expect(await res.json()).toMatchObject({ id: "kw-101", text: "blue water bottle", bid: 0.5 });
  });

  it("applies a bid change and the next read shows the new value", async () => {
    clock.advance(5);
    const res = await putBid("kw-101", 0.55);
    expect(res.status).toBe(200);
    const after = await (await fetch(`${url}/keywords/kw-101`)).json();
    expect(after).toMatchObject({ bid: 0.55, updatedAt: clock.now().toISOString() });
  });

  it("records every change in the platform history with old value, new value and actor", async () => {
    await putBid("kw-101", 0.55, "agent");
    await putBid("kw-101", 0.6, "someone-else");
    const history = await (await fetch(`${url}/history/kw-101`)).json();
    expect(history).toEqual([
      expect.objectContaining({ oldValue: 0.5, newValue: 0.55, actor: "agent" }),
      expect.objectContaining({ oldValue: 0.55, newValue: 0.6, actor: "someone-else" }),
    ]);
  });

  it("rounds bids to two decimals, as ad platforms do", async () => {
    const res = await putBid("kw-201", 0.456);
    expect(await res.json()).toMatchObject({ bid: 0.46 });
  });

  it.each([
    ["zero", 0],
    ["negative", -0.1],
    ["not a number", "abc"],
  ])("rejects a %s bid with 400 and changes nothing", async (_label, bid) => {
    const res = await putBid("kw-101", bid);
    expect(res.status).toBe(400);
    const after = await (await fetch(`${url}/keywords/kw-101`)).json();
    expect(after).toMatchObject({ bid: 0.5 });
  });

  it("returns 404 for an unknown keyword", async () => {
    expect((await fetch(`${url}/keywords/kw-999`)).status).toBe(404);
    expect((await putBid("kw-999", 0.5)).status).toBe(404);
  });
});
