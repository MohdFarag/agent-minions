import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { scanRelayArtifacts } from "./artifactWatcher.js";
import { DemoSimulator } from "./demoSimulator.js";
import { discoverFleet } from "./fleetDiscovery.js";
import { startHttpServer } from "./httpServer.js";
import { scanProcesses } from "./processScanner.js";
import { collectAllQuotas } from "./quotaCollector.js";
import { MonitorStore } from "./store.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function resolveClientDistDir(): string | undefined {
  const candidates = [
    resolve(__dirname, "..", "client"),
    resolve(__dirname, "..", "..", "dist", "client"),
  ];
  return candidates.find((p) => existsSync(join(p, "index.html")));
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      port: { type: "string" },
      host: { type: "string" },
      demo: { type: "boolean", default: false },
      "data-dir": { type: "string" },
      cwd: { type: "string" },
      watch: { type: "string", multiple: true },
      help: { type: "boolean", short: "h" },
    },
    allowPositionals: true,
  });

  if (values.help) {
    console.log(`Agent Minions — 2D pixel-art virtual office & AI delegation monitor

Usage:
  agent-minions [--port 4747] [--host 127.0.0.1] [--demo] [--data-dir PATH] [--watch DIR]
`);
    return;
  }

  const port = Number(values.port ?? process.env.PORT ?? 4747);
  const host = values.host ?? process.env.HOST ?? "127.0.0.1";
  const workCwd = values.cwd || process.cwd();

  const envWatches = (process.env.AGENT_MINIONS_WATCH_DIRS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const cliWatches = (values.watch || [])
    .flatMap((s) => s.split(","))
    .map((s) => s.trim())
    .filter(Boolean);
  const staticWatchDirs = Array.from(new Set([...envWatches, ...cliWatches, workCwd]));

  const store = new MonitorStore({
    dataDir: values["data-dir"],
    demoMode: Boolean(values.demo),
  });
  const demo = new DemoSimulator(store);

  /** Runs fn at most once at a time; callers during a run share its promise. */
  const singleFlight = <A extends unknown[]>(fn: (...args: A) => Promise<void>) => {
    let inFlight: Promise<void> | null = null;
    return (...args: A): Promise<void> => {
      if (!inFlight) {
        inFlight = fn(...args).finally(() => {
          inFlight = null;
        });
      }
      return inFlight;
    };
  };

  const refreshQuotas = singleFlight(async () => {
    const quotas = await collectAllQuotas({
      agents: store.getFleetAgents(),
      tasks: store.getTasksForQuota(),
      pushedQuotas: store.getPushedQuotas(),
    });
    store.setQuotas(quotas);
  });

  const refreshFleet = singleFlight(async (force: boolean = false) => {
    const { agents, lanes } = await discoverFleet(workCwd, { force });
    store.setFleet(agents, lanes);
    // Quotas have their own 60s timer; re-reading them on every 30s fleet check ran
    // `agy usage` about every 20s. Only a manual Refresh re-reads them here.
    if (force) await refreshQuotas();
  });

  await refreshFleet();
  if (values.demo) {
    demo.start();
  }

  let scanning = false;
  const pollNow = async () => {
    if (scanning) return;
    scanning = true;
    try {
      const procRes = await scanProcesses();
      // A failed `ps` must not look like every agent stopped at once.
      if (!procRes) return;
      const extraDirs = procRes.relays
        .map((r) => r.outDir)
        .filter((d): d is string => Boolean(d));
      const allWorkspaceDirs = Array.from(new Set([...procRes.workspaceDirs, ...staticWatchDirs]));
      const artifacts = scanRelayArtifacts(undefined, extraDirs, undefined, allWorkspaceDirs);
      store.updateProcessesAndArtifacts(procRes, artifacts);
    } catch (err) {
      console.error("[agent-minions] scan failed:", err);
    } finally {
      scanning = false;
    }
  };

  await pollNow();
  await refreshQuotas();

  // Timer callbacks must never reject: an unhandled rejection would exit the process.
  const safely = (label: string, fn: () => Promise<void>) => () => {
    fn().catch((err) => console.error(`[agent-minions] ${label} failed:`, err));
  };
  const pollTimer = setInterval(safely("scan", pollNow), 1500);
  const fleetTimer = setInterval(safely("fleet refresh", () => refreshFleet()), 30_000);
  const quotaTimer = setInterval(safely("quota refresh", refreshQuotas), 60_000);

  const handle = await startHttpServer({
    store,
    demo,
    // The Refresh button re-runs the version/auth probes instead of using the cache.
    onRefreshFleet: () => refreshFleet(true),
    clientDistDir: resolveClientDistDir(),
    host,
    port,
  });

  console.log(`Agent Minions listening on http://${host}:${handle.port}`);

  const shutdown = async () => {
    clearInterval(pollTimer);
    clearInterval(fleetTimer);
    clearInterval(quotaTimer);
    demo.stop();
    await handle.close();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("Fatal error starting Agent Minions:", err);
  process.exit(1);
});
