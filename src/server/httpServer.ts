import { existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve, sep } from "node:path";
import { WebSocketServer, type WebSocket } from "ws";
import type { AgentQuota, NotificationAlert } from "../shared/types.js";
import type { DemoSimulator } from "./demoSimulator.js";
import type { MonitorStore, StarStatusPayload, StructuredEventPayload } from "./store.js";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  const body = JSON.stringify(data);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(body);
}

class HttpError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);

/**
 * Browsers always send Origin on cross-site POSTs. Allow requests with no Origin
 * (CLI hooks, curl), same-host origins, and loopback origins (e.g. the Vite dev server);
 * reject everything else so arbitrary web pages cannot drive the API.
 */
function isAllowedOrigin(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const o = new URL(origin);
    if (LOOPBACK_HOSTS.has(o.hostname)) return true;
    return Boolean(req.headers.host) && o.host === req.headers.host;
  } catch {
    return false;
  }
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const contentType = String(req.headers["content-type"] || "").toLowerCase();
  if (!contentType.startsWith("application/json")) {
    throw new HttpError(415, "Content-Type must be application/json");
  }
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 1024 * 512) {
      throw new HttpError(413, "Payload too large");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object") {
    throw new HttpError(400, "Expected JSON object");
  }
  return parsed as Record<string, unknown>;
}

async function forwardWebhook(webhookUrl: string, alert: NotificationAlert): Promise<void> {
  if (!webhookUrl) return;
  try {
    await fetch(webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...alert,
        text: `${alert.title}: ${alert.body}`,
      }),
      signal: AbortSignal.timeout(3000),
    });
  } catch {
    // non-fatal webhook error
  }
}

export interface ServerHandle {
  server: Server;
  wss: WebSocketServer;
  port: number;
  close: () => Promise<void>;
}

export async function startHttpServer(options: {
  store: MonitorStore;
  demo: DemoSimulator;
  onRefreshFleet: () => Promise<void>;
  clientDistDir?: string;
  host?: string;
  port?: number;
  notifyWebhookUrl?: string;
}): Promise<ServerHandle> {
  const { store, demo, onRefreshFleet, clientDistDir } = options;
  const host = options.host || "127.0.0.1";
  const requestedPort = options.port ?? 4747;
  const webhookUrl =
    options.notifyWebhookUrl ?? process.env.AGENT_MINIONS_NOTIFY_WEBHOOK ?? "";

  const server = createServer(async (req, res) => {
    const url = new URL(req.url || "/", `http://${req.headers.host || "127.0.0.1"}`);
    const pathname = url.pathname;

    if (pathname.startsWith("/api/") && !isAllowedOrigin(req)) {
      sendJson(res, 403, { error: "Cross-origin requests are not allowed" });
      return;
    }
    if (req.method === "OPTIONS") {
      res.writeHead(204);
      res.end();
      return;
    }

    try {
      if (req.method === "GET" && pathname === "/api/health") {
        sendJson(res, 200, { ok: true, demoMode: store.isDemoMode() });
        return;
      }

      if (req.method === "GET" && pathname === "/api/snapshot") {
        sendJson(res, 200, store.getSnapshot());
        return;
      }

      if (req.method === "POST" && pathname === "/api/fleet/refresh") {
        try {
          await onRefreshFleet();
        } catch (err) {
          throw new HttpError(500, err instanceof Error ? err.message : "Fleet refresh failed");
        }
        sendJson(res, 200, store.getSnapshot());
        return;
      }

      if (req.method === "POST" && pathname === "/api/quota") {
        const body = await readJsonBody(req);
        if (body.quotas && typeof body.quotas === "object") {
          store.upsertPushedQuotas(body.quotas as Record<string, AgentQuota>);
          sendJson(res, 200, { ok: true });
          return;
        }
        if (typeof body.agentId === "string" && body.quota && typeof body.quota === "object") {
          store.upsertPushedQuotas({ [body.agentId]: body.quota as AgentQuota });
          sendJson(res, 200, { ok: true });
          return;
        }
        sendJson(res, 400, { error: "Expected { quotas } or { agentId, quota }" });
        return;
      }

      if (req.method === "POST" && pathname === "/api/notifications/test") {
        const alert = store.emitTestNotification();
        sendJson(res, 200, { ok: true, alert });
        return;
      }

      if (req.method === "POST" && pathname === "/api/status") {
        const body = await readJsonBody(req);
        if (typeof body.state !== "string") {
          sendJson(res, 400, { error: "Missing required field: state" });
          return;
        }
        const result = store.applyStarStatus(body as unknown as StarStatusPayload);
        sendJson(res, 200, result);
        return;
      }

      if (req.method === "POST" && pathname === "/api/events") {
        const body = await readJsonBody(req);
        if (typeof body.type !== "string" || typeof body.agentId !== "string") {
          sendJson(res, 400, { error: "Missing required fields: type, agentId" });
          return;
        }
        const task = store.applyStructuredEvent(body as unknown as StructuredEventPayload);
        sendJson(res, 200, { ok: true, task });
        return;
      }

      if (req.method === "POST" && pathname === "/api/demo/toggle") {
        const body = await readJsonBody(req);
        const next = typeof body.enabled === "boolean" ? body.enabled : !store.isDemoMode();
        store.setDemoMode(next);
        if (next) demo.start();
        else demo.stop();
        sendJson(res, 200, { demoMode: store.isDemoMode(), snapshot: store.getSnapshot() });
        return;
      }

      if (req.method === "POST" && pathname === "/api/demo/trigger") {
        const body = await readJsonBody(req);
        const scenario =
          body.scenario === "failure" || body.scenario === "chain" ? body.scenario : "success";
        demo.triggerScenario(scenario);
        sendJson(res, 200, { ok: true, snapshot: store.getSnapshot() });
        return;
      }

      if (pathname.startsWith("/api/")) {
        sendJson(res, 404, { error: "Not found" });
        return;
      }

      if (clientDistDir && existsSync(clientDistDir)) {
        let decoded = pathname;
        try {
          decoded = decodeURIComponent(pathname);
        } catch {
          // keep raw pathname if it is not valid percent-encoding
        }
        const rel = decoded === "/" ? "index.html" : decoded.replace(/^\/+/, "");
        const safeRel = normalize(rel).replace(/^(\.\.(\/|\\|$))+/, "");
        let target = join(clientDistDir, safeRel);
        const root = resolve(clientDistDir);
        if (
          !resolve(target).startsWith(root + sep) ||
          !existsSync(target) ||
          statSync(target).isDirectory()
        ) {
          target = join(clientDistDir, "index.html");
        }
        if (existsSync(target)) {
          const ext = extname(target);
          res.writeHead(200, {
            "Content-Type": MIME_TYPES[ext] || "application/octet-stream",
          });
          res.end(readFileSync(target));
          return;
        }
      }

      res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Agent Minions API server running. Build frontend with `npm run build` or run `npm run dev`.");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Bad request";
      const status = err instanceof HttpError ? err.statusCode : err instanceof SyntaxError ? 400 : 500;
      sendJson(res, status, { error: message });
    }
  });

  const wss = new WebSocketServer({
    server,
    path: "/ws",
    verifyClient: ({ req }: { req: IncomingMessage }) => isAllowedOrigin(req),
  });
  const clients = new Set<WebSocket>();

  wss.on("connection", (ws) => {
    clients.add(ws);
    ws.send(JSON.stringify({ type: "snapshot", payload: store.getSnapshot() }));
    ws.on("close", () => clients.delete(ws));
    ws.on("error", () => clients.delete(ws));
  });

  const broadcast = (msg: string) => {
    for (const ws of clients) {
      if (ws.readyState === ws.OPEN) {
        ws.send(msg);
      }
    }
  };

  const onUpdate = (snapshot: ReturnType<MonitorStore["getSnapshot"]>) => {
    broadcast(JSON.stringify({ type: "snapshot", payload: snapshot }));
  };

  const onNotification = (alert: NotificationAlert) => {
    broadcast(JSON.stringify({ type: "notification", payload: alert }));
    if (webhookUrl) {
      void forwardWebhook(webhookUrl, alert);
    }
  };

  store.on("update", onUpdate);
  store.on("notification", onNotification);

  await new Promise<void>((resolveListen, rejectListen) => {
    server.once("error", rejectListen);
    server.listen(requestedPort, host, () => {
      server.removeListener("error", rejectListen);
      resolveListen();
    });
  });

  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : requestedPort;

  const close = async () => {
    store.removeListener("update", onUpdate);
    store.removeListener("notification", onNotification);
    for (const ws of clients) {
      ws.close();
    }
    await new Promise<void>((resolveClose) => wss.close(() => resolveClose()));
    await new Promise<void>((resolveClose) => server.close(() => resolveClose()));
  };

  return { server, wss, port, close };
}
