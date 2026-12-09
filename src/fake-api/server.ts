import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { FakeAdsStore, GhostTimeoutError, NotFoundError, ValidationError } from "./store.js";
import { isMode, MODES } from "./types.js";

/**
 * A tiny HTTP wrapper around FakeAdsStore. Plain node:http, no framework,
 * so the whole fake platform is easy to read in one sitting.
 *
 *   GET  /keywords            list keywords
 *   GET  /keywords/:id        one keyword
 *   PUT  /keywords/:id/bid    body {"bid": 0.55, "actor": "agent"}
 *   GET  /history/:id         the platform's change history for a keyword
 *   POST /_reset              back to seed data and normal mode (test helper)
 *   GET  /_mode               current misbehaviour mode (test helper)
 *   POST /_mode               body {"mode": "ghost-success"} (test helper)
 */
export function createFakeApi(store = new FakeAdsStore()): Server {
  return createServer(async (req, res) => {
    try {
      await route(store, req, res);
    } catch (err) {
      if (err instanceof NotFoundError) return send(res, 404, { error: err.message });
      if (err instanceof GhostTimeoutError) return send(res, 504, { error: err.message });
      if (err instanceof ValidationError || err instanceof SyntaxError) return send(res, 400, { error: err.message });
      send(res, 500, { error: "internal error" });
    }
  });
}

async function route(store: FakeAdsStore, req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const parts = url.pathname.split("/").filter(Boolean);
  const method = req.method ?? "GET";

  if (method === "GET" && parts.length === 1 && parts[0] === "keywords") {
    return send(res, 200, store.listKeywords());
  }
  if (method === "GET" && parts.length === 2 && parts[0] === "keywords") {
    const k = store.getKeyword(parts[1]!);
    if (!k) throw new NotFoundError(parts[1]!);
    return send(res, 200, k);
  }
  if (method === "PUT" && parts.length === 3 && parts[0] === "keywords" && parts[2] === "bid") {
    const body = (await readJson(req)) as { bid?: unknown; actor?: unknown };
    if (typeof body.bid !== "number") throw new ValidationError("body.bid must be a number");
    const actor = typeof body.actor === "string" && body.actor ? body.actor : "unknown";
    return send(res, 200, store.setBid(parts[1]!, body.bid, actor));
  }
  if (method === "GET" && parts.length === 2 && parts[0] === "history") {
    if (!store.has(parts[1]!)) throw new NotFoundError(parts[1]!);
    return send(res, 200, store.getHistory(parts[1]!));
  }
  if (method === "POST" && parts.length === 1 && parts[0] === "_reset") {
    store.reset();
    return send(res, 204);
  }
  if (parts.length === 1 && parts[0] === "_mode") {
    if (method === "GET") return send(res, 200, { mode: store.getMode() });
    if (method === "POST") {
      const body = (await readJson(req)) as { mode?: unknown };
      if (!isMode(body.mode)) throw new ValidationError(`mode must be one of: ${MODES.join(", ")}`);
      store.setMode(body.mode);
      return send(res, 200, { mode: store.getMode() });
    }
  }
  send(res, 404, { error: `no route for ${method} ${url.pathname}` });
}

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  return text ? JSON.parse(text) : {};
}

function send(res: ServerResponse, status: number, body?: unknown): void {
  res.writeHead(status, body === undefined ? {} : { "content-type": "application/json" });
  res.end(body === undefined ? undefined : JSON.stringify(body));
}

/** Start on a free port (port 0) and return the base URL. Used by tests and the demo. */
export async function startFakeApi(store = new FakeAdsStore(), port = 0): Promise<{ server: Server; url: string; store: FakeAdsStore }> {
  const server = createFakeApi(store);
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  const { port: actual } = server.address() as AddressInfo;
  return { server, url: `http://127.0.0.1:${actual}`, store };
}
