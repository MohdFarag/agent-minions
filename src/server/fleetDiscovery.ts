import { execFile } from "node:child_process";
import { accessSync, constants as fsConstants, existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import type { AgentInfo, FleetLane } from "../shared/types.js";

const execFileAsync = promisify(execFile);

export interface AgentCatalogSpec {
  id: string;
  name: string;
  binaries: string[];
  versionArgs: string[];
  versionMode?: "first-line" | "colon-prefix";
  authProbe:
    | null
    | {
        args: string[];
        jsonField?: string;
        successPattern?: RegExp;
        failPattern?: RegExp;
        missMeansFalse?: boolean;
        exitCodeAuth?: boolean;
      };
  color: string;
  accentColor: string;
  role: string;
  optional?: boolean;
}

export const AGENT_CATALOG: readonly AgentCatalogSpec[] = [
  {
    id: "claude",
    name: "Claude Code",
    binaries: ["claude"],
    versionArgs: ["--version"],
    authProbe: { args: ["auth", "status"], jsonField: "loggedIn" },
    color: "#C95D3A",
    accentColor: "#E49576",
    role: "Architect & Reasoning",
  },
  {
    id: "codex",
    name: "Codex CLI",
    binaries: ["codex"],
    versionArgs: ["--version"],
    authProbe: {
      args: ["login", "status"],
      successPattern: /logged in/i,
      failPattern: /not logged in/i,
    },
    color: "#3D7A52",
    accentColor: "#72B086",
    role: "Feature & Test Worker",
  },
  {
    id: "agy",
    name: "Antigravity",
    binaries: ["agy"],
    versionArgs: ["changelog"],
    versionMode: "colon-prefix",
    authProbe: null,
    color: "#3A6EA5",
    accentColor: "#7AB0E2",
    role: "Orchestrator & UI",
  },
  {
    id: "opencode",
    name: "OpenCode",
    binaries: ["opencode"],
    versionArgs: ["--version"],
    authProbe: {
      args: ["auth", "list"],
      successPattern: /^●\s|\sstored\s*$/m,
      missMeansFalse: true,
    },
    color: "#7B5294",
    accentColor: "#B388CE",
    role: "Multi-Model Runner",
  },
  {
    id: "kiro",
    name: "Kiro CLI",
    binaries: ["kiro-cli", "kiro"],
    versionArgs: ["--version"],
    authProbe: {
      args: ["whoami"],
      exitCodeAuth: true,
    },
    color: "#C7882A",
    accentColor: "#E5B567",
    role: "Spec & Code Worker",
  },
  {
    id: "copilot",
    name: "Copilot CLI",
    binaries: ["copilot"],
    versionArgs: ["version"],
    authProbe: null,
    color: "#4E7AA8",
    accentColor: "#8AB4DF",
    role: "GitHub Assistant",
  },
  {
    id: "cursor",
    name: "Cursor Agent",
    binaries: ["cursor-agent"],
    versionArgs: ["--version"],
    authProbe: {
      args: ["status"],
      successPattern: /logged in as/i,
      failPattern: /not logged in/i,
    },
    color: "#14b8a6",
    accentColor: "#99f6e4",
    role: "IDE Agent",
    optional: true,
  },
  {
    id: "aider",
    name: "Aider",
    binaries: ["aider"],
    versionArgs: ["--version"],
    authProbe: null,
    color: "#ec4899",
    accentColor: "#fbcfe8",
    role: "Pair Programmer",
    optional: true,
  },
  {
    id: "grok",
    name: "Grok CLI",
    binaries: ["grok"],
    versionArgs: ["--version"],
    authProbe: null,
    color: "#f43f5e",
    accentColor: "#fecdd3",
    role: "Fast Worker",
    optional: true,
  },
];

const EXTRA_BIN_DIRS = [
  ".local/bin",
  ".bun/bin",
  ".opencode/bin",
  ".gemini/bin",
  ".cargo/bin",
  "bin",
];

function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, fsConstants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function getHostHome(): string {
  return process.env.AGENT_MINIONS_HOST_HOME || homedir();
}

function getHostBinDirs(): string[] {
  return (process.env.AGENT_MINIONS_HOST_BIN_DIRS || "")
    .split(":")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function resolveBinary(names: string[]): Promise<string | null> {
  const home = getHostHome();
  const hostBinDirs = getHostBinDirs();

  for (const name of names) {
    try {
      const { stdout } = await execFileAsync("which", [name], { timeout: 1500 });
      const resolved = stdout.trim().split(/\r?\n/)[0];
      if (resolved && existsSync(resolved)) {
        return resolved;
      }
    } catch {
      // Fallback to common user bin directories
    }

    for (const rel of EXTRA_BIN_DIRS) {
      const candidate = join(home, rel, name);
      if (existsSync(candidate) && isExecutable(candidate)) {
        return candidate;
      }
    }

    for (const dir of hostBinDirs) {
      const candidate = join(dir, name);
      if (existsSync(candidate) && isExecutable(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

async function runCli(
  binPath: string,
  args: string[],
  timeoutMs = 3500,
): Promise<{
  ok: boolean;
  stdout: string;
  stderr: string;
  exitCode: number | null;
  /** The CLI never gave an answer (timed out, killed, or could not start). */
  inconclusive: boolean;
}> {
  try {
    const { stdout, stderr } = await execFileAsync(binPath, args, {
      timeout: timeoutMs,
      maxBuffer: 1024 * 512,
      env: { ...process.env, NO_COLOR: "1" },
    });
    return {
      ok: true,
      stdout: String(stdout || ""),
      stderr: String(stderr || ""),
      exitCode: 0,
      inconclusive: false,
    };
  } catch (err: unknown) {
    const e = err as {
      stdout?: string;
      stderr?: string;
      code?: number | string;
      killed?: boolean;
      signal?: string | null;
    };
    return {
      ok: false,
      stdout: String(e?.stdout || ""),
      stderr: String(e?.stderr || ""),
      exitCode: typeof e?.code === "number" ? e.code : 1,
      inconclusive: Boolean(e?.killed || e?.signal || typeof e?.code === "string"),
    };
  }
}

const ERROR_LINE_RE = /\b(error|exception|failed|fatal|denied|panic|traceback)\b|^at\s/i;

/**
 * First line that looks like a version: it has a digit and is not an error. A CLI that fails
 * to start (e.g. cannot write its log on a read-only home) prints an error, not a version.
 */
export function parseVersion(raw: string, mode?: "first-line" | "colon-prefix"): string | null {
  const line = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find((l) => l && /\d/.test(l) && !ERROR_LINE_RE.test(l));
  if (!line) return null;
  if (mode === "colon-prefix") {
    const idx = line.indexOf(":");
    return (idx > 0 ? line.slice(0, idx) : line).trim();
  }
  return line.slice(0, 80);
}

export function loadFleetLanes(cwd?: string): FleetLane[] {
  const lanesMap = new Map<string, FleetLane>();
  const globalPath = join(getHostHome(), ".config", "delegate-skills", "config.json");

  const readConfig = (filePath: string, source: "global" | "project") => {
    if (!existsSync(filePath)) return;
    try {
      const raw = JSON.parse(readFileSync(filePath, "utf8")) as {
        lanes?: Record<string, Record<string, unknown>>;
      };
      if (!raw || typeof raw.lanes !== "object" || !raw.lanes) return;
      for (const [name, cfg] of Object.entries(raw.lanes)) {
        if (!cfg || typeof cfg.implementer !== "string") continue;
        lanesMap.set(name, {
          name,
          implementer: cfg.implementer,
          model: typeof cfg.model === "string" ? cfg.model : undefined,
          effort: typeof cfg.effort === "string" ? cfg.effort : undefined,
          variant: typeof cfg.variant === "string" ? cfg.variant : undefined,
          readOnly: typeof cfg.readOnly === "boolean" ? cfg.readOnly : undefined,
          source,
        });
      }
    } catch {
      // Ignore malformed user config safely
    }
  };

  readConfig(globalPath, "global");
  if (cwd) {
    readConfig(resolve(cwd, ".delegate-skills", "config.json"), "project");
  }

  return Array.from(lanesMap.values());
}

/**
 * Version and auth probes start each CLI twice, which is slow and shows up as process noise.
 * Their answers rarely change, so reuse them until the binary changes or the TTL passes.
 */
const PROBE_TTL_MS = 10 * 60_000;
const probeCache = new Map<
  string,
  { at: number; version: string | null; authenticated: boolean | null }
>();

function probeCacheKey(specId: string, binPath: string): string {
  let mtime = 0;
  try {
    mtime = statSync(binPath).mtimeMs;
  } catch {
    // keep 0
  }
  return `${specId}:${binPath}:${mtime}`;
}

/** force: re-run the version/auth probes (e.g. the user pressed Refresh). */
export async function discoverFleet(
  cwd?: string,
  options: { force?: boolean } = {},
): Promise<{
  agents: AgentInfo[];
  lanes: FleetLane[];
}> {
  const lanes = loadFleetLanes(cwd);

  const probeAgent = async (spec: AgentCatalogSpec): Promise<AgentInfo | null> => {
    const binPath = await resolveBinary(spec.binaries);
    if (!binPath && spec.optional) {
      return null;
    }

    let version: string | null = null;
    let authenticated: boolean | null = null;

    const cacheKey = binPath ? probeCacheKey(spec.id, binPath) : null;
    const cached = cacheKey ? probeCache.get(cacheKey) : undefined;
    let probeFailed = false;
    const useCache = Boolean(cached && !options.force && Date.now() - cached.at < PROBE_TTL_MS);
    if (cached && useCache) {
      version = cached.version;
      authenticated = cached.authenticated;
    } else if (binPath) {
      const verRes = await runCli(binPath, spec.versionArgs);
      probeFailed = verRes.inconclusive;
      const combinedVer = `${verRes.stdout}\n${verRes.stderr}`;
      if (verRes.ok || combinedVer.trim()) {
        version = parseVersion(combinedVer, spec.versionMode);
      }

      if (spec.authProbe) {
        const authRes = await runCli(binPath, spec.authProbe.args);
        probeFailed ||= authRes.inconclusive;
        const combined = `${authRes.stdout}\n${authRes.stderr}`;
        if (spec.authProbe.jsonField) {
          try {
            const parsed = JSON.parse(authRes.stdout.trim()) as Record<string, unknown>;
            if (typeof parsed[spec.authProbe.jsonField] === "boolean") {
              authenticated = parsed[spec.authProbe.jsonField] as boolean;
            }
          } catch {
            authenticated = null;
          }
        } else if (spec.authProbe.exitCodeAuth) {
          // A timeout says nothing about sign-in; only a real exit code does.
          authenticated = authRes.inconclusive ? null : authRes.ok;
        } else {
          if (spec.authProbe.failPattern?.test(combined)) {
            authenticated = false;
          } else if (spec.authProbe.successPattern?.test(combined)) {
            authenticated = true;
          } else if (spec.authProbe.missMeansFalse && authRes.ok) {
            authenticated = false;
          }
        }
      }
    }

    // Never cache a probe that timed out: it would pin a wrong answer for the whole TTL.
    if (cacheKey && !useCache && !probeFailed) {
      probeCache.set(cacheKey, { at: Date.now(), version, authenticated });
    }

    const agentLanes = lanes.filter((l) => l.implementer === spec.id).map((l) => l.name);

    return {
      id: spec.id,
      name: spec.name,
      binary: spec.binaries[0],
      installed: Boolean(binPath),
      authenticated,
      version,
      path: binPath,
      color: spec.color,
      accentColor: spec.accentColor,
      role: spec.role,
      lanes: agentLanes,
      state: binPath ? "idle" : "offline",
      activity: "idle",
      statusText: binPath ? "Standing by" : "Not installed",
      currentTaskId: null,
      activePids: [],
      lastSeenAt: null,
      stats: {
        completed: 0,
        failed: 0,
        timedOut: 0,
        active: 0,
      },
      quota: null,
    };
  };

  const results = await Promise.all(AGENT_CATALOG.map(probeAgent));
  const agents = results.filter((a): a is AgentInfo => a !== null);

  return { agents, lanes };
}
