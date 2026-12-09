import type { Server } from "node:http";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startFakeApi } from "../src/fake-api/server.js";
import { FakeAdsStore, type Clock } from "../src/fake-api/store.js";
import type { Mode } from "../src/fake-api/types.js";

/**
 * One test per misbehaviour mode. Each proves the fake platform lies or
 * drifts in exactly the way the mode promises, so later tests can rely on it.
 * The platform's change history is the source of truth in every mode.
 */

class TestClock implements Clock {
  constructor(private t = Date.parse("2026-01-01T10:00:00Z")) {}
  now() {
    return new Date(this.t);
  }
  advance(minutes: number) {
    this.t += minutes * 60_000;
  }
}

describe("fake ads API misbehaviour modes", () => {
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

  const setMode = (mode: Mode | string) =>
    fetch(`${url}/_mode`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode }),
    });
  const putBid = (id: string, bid: number, actor = "agent") =>
    fetch(`${url}/keywords/${id}/bid`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ bid, actor }),
    });
  const read = async (id: string) => (await fetch(`${url}/keywords/${id}`)).json();
  const history = async (id: string) => (await fetch(`${url}/history/${id}`)).json() as Promise<unknown[]>;

  it("switches mode, reports it, and reset puts it back to normal", async () => {
    expect((await setMode("clamp")).status).toBe(200);
    expect(await (await fetch(`${url}/_mode`)).json()).toEqual({ mode: "clamp" });
    await fetch(`${url}/_reset`, { method: "POST" });
    expect(await (await fetch(`${url}/_mode`)).json()).toEqual({ mode: "normal" });
  });

  it("rejects an unknown mode with 400", async () => {
    expect((await setMode("chaos")).status).toBe(400);
  });

  it("ghost-success: reports a timeout, but the bid really changed", async () => {
    await setMode("ghost-success");
    const res = await putBid("kw-101", 0.55);
    expect(res.status).toBe(504); // the platform says it failed...
    expect(await read("kw-101")).toMatchObject({ bid: 0.55 }); // ...but the change is there
    expect(await history("kw-101")).toHaveLength(1); // and the platform recorded it
  });

  it("silent-drop: says OK, but nothing changed and nothing was recorded", async () => {
    await setMode("silent-drop");
    const res = await putBid("kw-101", 0.55);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ bid: 0.55 }); // the claim
    expect(await read("kw-101")).toMatchObject({ bid: 0.5 }); // the truth
    expect(await history("kw-101")).toEqual([]);
  });

  it("other-actor: someone else changes the bid right after the agent reads it", async () => {
    await setMode("other-actor");
    expect(await read("kw-101")).toMatchObject({ bid: 0.5 }); // what the agent saw
    expect(await read("kw-101")).toMatchObject({ bid: 0.55 }); // what is live now
    expect(await history("kw-101")).toEqual([
      expect.objectContaining({ oldValue: 0.5, newValue: 0.55, actor: "someone-else" }),
    ]);
  });

  it("slow-sync: the change is applied, but reads show the old value until the lag passes", async () => {
    await setMode("slow-sync");
    expect((await putBid("kw-101", 0.55)).status).toBe(200);
    expect(await read("kw-101")).toMatchObject({ bid: 0.5 }); // stale read
    expect(await history("kw-101")).toHaveLength(1); // but it did happen
    clock.advance(1);
    expect(await read("kw-101")).toMatchObject({ bid: 0.5 }); // still stale after 1 min
    clock.advance(1);
    expect(await read("kw-101")).toMatchObject({ bid: 0.55 }); // visible after 2 min
  });

  it("duplicate-accept: one request is recorded as two changes", async () => {
    await setMode("duplicate-accept");
    expect((await putBid("kw-101", 0.55)).status).toBe(200);
    expect(await read("kw-101")).toMatchObject({ bid: 0.55 });
    expect(await history("kw-101")).toHaveLength(2);
  });

  it.each([
    ["below the minimum", 0.03, 0.05],
    ["above the maximum", 1.5, 1.0],
  ])("clamp: a bid %s is stored at the limit, but the reply echoes what was asked", async (_label, asked, stored) => {
    await setMode("clamp");
    const res = await putBid("kw-101", asked);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ bid: asked }); // the claim
    expect(await read("kw-101")).toMatchObject({ bid: stored }); // the truth
    expect(await history("kw-101")).toEqual([expect.objectContaining({ newValue: stored })]);
  });
});
