import { execFile } from "node:child_process";
import { existsSync, readlinkSync, realpathSync } from "node:fs";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface ProcessEntry {
  pid: number;
  ppid: number;
  elapsedSec: number;
  comm: string;
  args: string;
  cwd?: string | null;
}

export interface DetectedRelay {
  pid: number;
  ppid: number;
  elapsedSec: number;
  agentId: string;
  parentAgentId: string | null;
  lane: string | null;
  workdir: string | null;
  model: string | null;
  effort: string | null;
  outDir: string | null;
  briefPath: string | null;
  readOnly: boolean;
  childPids: number[];
  args: string;
}

export interface DetectedStandalone {
  pid: number;
  ppid: number;
  elapsedSec: number;
  agentId: string;
  workdir: string | null;
  args: string;
}

export interface ProcessScanResult {
  relays: DetectedRelay[];
  standalone: DetectedStandalone[];
  workspaceDirs: string[];
}

const RELAY_PATH_RE = /([a-z0-9_-]+)-delegate\/scripts\/relay\.mjs/i;

const AGENT_BINARY_PATTERNS: Array<{ agentId: string; test: (comm: string, args: string) => boolean }> = [
  {
    agentId: "claude",
    test: (comm, args) =>
      comm === "claude" || /(?:^|\/|\s)claude(?:\s|$)/.test(args.split(/\s+/)[0] || ""),
  },
  {
    agentId: "codex",
    test: (comm, args) =>
      comm === "codex" || /(?:^|\/|\s)codex(?:\s|$)/.test(args.split(/\s+/)[0] || ""),
  },
  {
    agentId: "agy",
    test: (comm, args) =>
      comm === "agy" || /(?:^|\/|\s)agy(?:\s|$)/.test(args.split(/\s+/)[0] || ""),
  },
  {
    agentId: "opencode",
    test: (comm, args) =>
      comm === "opencode" || /(?:^|\/|\s)opencode(?:\s|$)/.test(args.split(/\s+/)[0] || ""),
  },
  {
    agentId: "kiro",
    test: (comm, args) =>
      comm === "kiro-cli" || /(?:^|\/|\s)kiro-cli(?:\s|$)/.test(args.split(/\s+/)[0] || ""),
  },
  {
    agentId: "copilot",
    test: (comm, args) =>
      comm === "copilot" || /(?:^|\/|\s)copilot(?:\s|$)/.test(args.split(/\s+/)[0] || ""),
  },
  {
    agentId: "cursor",
    test: (comm, args) =>
      comm === "cursor-agent" || /(?:^|\/|\s)cursor-agent(?:\s|$)/.test(args.split(/\s+/)[0] || ""),
  },
  {
    agentId: "aider",
    test: (comm, args) =>
      comm === "aider" || /(?:^|\/|\s)aider(?:\s|$)/.test(args.split(/\s+/)[0] || ""),
  },
];

const IGNORE_ARGS_RE =
  /(agent-minions|delegate-setup\/scripts\/discover\.mjs|\/proc\/|ps -eo|--version\b|auth status|login status|auth list|\bwhoami\b|\bchangelog\b|\bwhich\b|while\s+pgrep|\bpgrep\b|\bsleep\b)/i;

const ELECTRON_OR_IDE_RE =
  /(--type=(renderer|zygote|gpu-process|utility)|language_server|crashpad_handler|chrome-sandbox|\/opt\/kiro-ide\/|\/opt\/claude-desktop\/|antigravity-desktop|tsserver\.js|typingsInstaller\.js|jsonServerMain|serverWorkerMain|--node-ipc\b|--clientProcessId=|\bapp-server\b|\/\.kiro\/extensions\/|\/\.vscode\/extensions\/|\b--hub\b|--hub-port=|opencode-cli\s+serve|opencode-pty\s+daemon|cowork-linux-helper|chrome-native-host)/i;

export function parseProcessTable(stdout: string): ProcessEntry[] {
  const entries: ProcessEntry[] = [];
  for (const rawLine of stdout.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const match = line.match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/);
    if (!match) continue;
    entries.push({
      pid: Number(match[1]),
      ppid: Number(match[2]),
      elapsedSec: Number(match[3]),
      comm: match[4],
      args: match[5],
    });
  }
  return entries;
}

export function tokenizeArgs(argsStr: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: "'" | '"' | null = null;
  for (let i = 0; i < argsStr.length; i++) {
    const ch = argsStr[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }
    if (ch === "'" || ch === '"') {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = "";
      }
    } else {
      current += ch;
    }
  }
  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

function getFlagValue(tokens: string[], flag: string): string | null {
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === flag && i + 1 < tokens.length) {
      return tokens[i + 1];
    }
    if (t.startsWith(`${flag}=`)) {
      return t.slice(flag.length + 1);
    }
  }
  return null;
}

function getAllFlagValues(tokens: string[], flag: string): string[] {
  const values: string[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t === flag && i + 1 < tokens.length) {
      values.push(tokens[i + 1]);
    } else if (t.startsWith(`${flag}=`)) {
      values.push(t.slice(flag.length + 1));
    }
  }
  return values;
}

function isInteractiveClaudeWrapper(proc: ProcessEntry): boolean {
  return (
    proc.args.includes("--input-format stream-json") &&
    proc.args.includes("--permission-prompt-tool=stdio")
  );
}

function classifyAgentProcess(proc: ProcessEntry): string | null {
  if (IGNORE_ARGS_RE.test(proc.args)) return null;
  if (ELECTRON_OR_IDE_RE.test(proc.args)) return null;
  if (isInteractiveClaudeWrapper(proc)) return null;
  // Exclude shells running grep/wrappers unless it's the actual CLI binary
  if (
    proc.comm === "sh" ||
    proc.comm === "bash" ||
    proc.comm === "zsh" ||
    proc.comm === "timeout" ||
    proc.comm === "sleep" ||
    proc.comm === "pgrep"
  ) {
    return null;
  }

  for (const matcher of AGENT_BINARY_PATTERNS) {
    if (matcher.test(proc.comm, proc.args)) {
      return matcher.agentId;
    }
  }
  // Handle node-based CLI wrappers where comm is "node" and argv[1] is the CLI entrypoint
  if (proc.comm === "node") {
    const tokens = tokenizeArgs(proc.args);
    const script = tokens[1] || "";
    if (/(?:^|\/)claude(?:\.js|\.mjs)?$/i.test(script)) return "claude";
    if (/(?:^|\/)codex(?:\.js|\.mjs)?$/i.test(script)) return "codex";
    if (/(?:^|\/)opencode(?:\.js|\.mjs)?$/i.test(script)) return "opencode";
    if (/(?:^|\/)copilot(?:\.js|\.mjs)?$/i.test(script)) return "copilot";
  }
  return null;
}

function classifyAncestorIdeOrAgent(proc: ProcessEntry): string | null {
  if (
    /\/opt\/kiro-ide\/kiro\b|\.kiro\//i.test(proc.args) ||
    proc.comm === "kiro" ||
    proc.comm === "kiro-cli"
  ) {
    return "kiro";
  }
  if (/antigravity/i.test(proc.args) || /antigravity/i.test(proc.comm)) {
    return "agy";
  }
  if (/claude-desktop/i.test(proc.args) || proc.comm === "claude-desktop") {
    return "claude";
  }
  if (/opencode/i.test(proc.args) || proc.comm === "opencode-cli") {
    return "opencode";
  }
  return classifyAgentProcess(proc);
}

function findParentAgentId(
  startPid: number,
  byPid: Map<number, ProcessEntry>,
  selfPid?: number,
): string | null {
  let cursor = byPid.get(startPid);
  const visited = new Set<number>();
  while (cursor && !visited.has(cursor.pid)) {
    visited.add(cursor.pid);
    if (cursor.pid === selfPid) return null;
    const matched = classifyAncestorIdeOrAgent(cursor);
    if (matched) return matched;
    if (cursor.ppid <= 1) break;
    cursor = byPid.get(cursor.ppid);
  }
  return null;
}

function collectDescendants(rootPid: number, childrenByPpid: Map<number, number[]>): number[] {
  const out: number[] = [];
  const queue = [...(childrenByPpid.get(rootPid) || [])];
  const seen = new Set<number>([rootPid]);
  while (queue.length > 0) {
    const pid = queue.shift()!;
    if (seen.has(pid)) continue;
    seen.add(pid);
    out.push(pid);
    const kids = childrenByPpid.get(pid);
    if (kids) queue.push(...kids);
  }
  return out;
}

function isActualRelayNodeProcess(proc: ProcessEntry): boolean {
  if (IGNORE_ARGS_RE.test(proc.args)) return false;
  if (proc.comm === "timeout" || proc.comm === "bash" || proc.comm === "sh" || proc.comm === "zsh") {
    return false;
  }
  const tokens = tokenizeArgs(proc.args);
  const bin = tokens[0] || "";
  if (proc.comm === "node" || /(?:^|\/)node$/.test(bin)) {
    return RELAY_PATH_RE.test(proc.args);
  }
  return false;
}

function normalizeWorkspaceDir(dir: string): string {
  try {
    if (existsSync(dir)) {
      return realpathSync(dir);
    }
  } catch {
    // fallback
  }
  return dir;
}

export function detectRunningAgents(
  processes: ProcessEntry[],
  options: { selfPid?: number; resolveCwd?: (pid: number) => string | null } = {},
): ProcessScanResult {
  const byPid = new Map<number, ProcessEntry>();
  const childrenByPpid = new Map<number, number[]>();

  for (const p of processes) {
    byPid.set(p.pid, p);
    const list = childrenByPpid.get(p.ppid) || [];
    list.push(p.pid);
    childrenByPpid.set(p.ppid, list);
  }

  const relays: DetectedRelay[] = [];
  const ownedPids = new Set<number>();
  const workspaceSet = new Set<string>();

  const addWorkspace = (dir: string | null | undefined) => {
    if (!dir || dir === "/" || dir === "/tmp") return;
    workspaceSet.add(normalizeWorkspaceDir(dir));
  };

  for (const proc of processes) {
    if (proc.pid === options.selfPid) continue;
    const tokens = tokenizeArgs(proc.args);

    for (const dir of getAllFlagValues(tokens, "--add-dir")) {
      addWorkspace(dir);
    }
    const cdFlag = getFlagValue(tokens, "--cd");
    if (cdFlag) {
      addWorkspace(cdFlag);
    }

    // Collect cwd of shells running under Kiro / Antigravity / Claude / OpenCode
    if (proc.comm === "zsh" || proc.comm === "bash" || proc.comm === "sh") {
      const parentIde = findParentAgentId(proc.ppid, byPid, options.selfPid);
      if (parentIde) {
        const shellCwd = proc.cwd ?? options.resolveCwd?.(proc.pid) ?? null;
        if (shellCwd) addWorkspace(shellCwd);
      }
    }

    if (!isActualRelayNodeProcess(proc)) continue;
    const relayMatch = proc.args.match(RELAY_PATH_RE);
    if (!relayMatch) continue;

    const agentId = relayMatch[1].toLowerCase();
    const parentAgentId = findParentAgentId(proc.ppid, byPid, options.selfPid);
    const childPids = collectDescendants(proc.pid, childrenByPpid);

    ownedPids.add(proc.pid);
    for (const cpid of childPids) {
      ownedPids.add(cpid);
    }

    const workdir = cdFlag ?? proc.cwd ?? options.resolveCwd?.(proc.pid) ?? null;
    if (workdir) addWorkspace(workdir);

    relays.push({
      pid: proc.pid,
      ppid: proc.ppid,
      elapsedSec: proc.elapsedSec,
      agentId,
      parentAgentId,
      lane: getFlagValue(tokens, "--lane"),
      workdir,
      model: getFlagValue(tokens, "--model"),
      effort: getFlagValue(tokens, "--effort") ?? getFlagValue(tokens, "--variant"),
      outDir: getFlagValue(tokens, "--out-dir"),
      briefPath: getFlagValue(tokens, "--brief"),
      readOnly: tokens.includes("--read-only"),
      childPids,
      args: proc.args,
    });
  }

  const standalone: DetectedStandalone[] = [];
  for (const proc of processes) {
    if (proc.pid === options.selfPid) continue;
    if (ownedPids.has(proc.pid)) continue;
    const agentId = classifyAgentProcess(proc);
    if (!agentId) continue;

    const parentProc = byPid.get(proc.ppid);
    if (parentProc && classifyAgentProcess(parentProc) === agentId) {
      continue;
    }

    const workdir = proc.cwd ?? options.resolveCwd?.(proc.pid) ?? null;
    if (workdir) addWorkspace(workdir);

    standalone.push({
      pid: proc.pid,
      ppid: proc.ppid,
      elapsedSec: proc.elapsedSec,
      agentId,
      workdir,
      args: proc.args,
    });
  }

  return {
    relays,
    standalone,
    workspaceDirs: Array.from(workspaceSet),
  };
}

function readLinuxProcCwd(pid: number): string | null {
  try {
    return readlinkSync(`/proc/${pid}/cwd`);
  } catch {
    return null;
  }
}

export async function scanProcesses(): Promise<ProcessScanResult> {
  try {
    const { stdout } = await execFileAsync("ps", ["-eo", "pid=,ppid=,etimes=,comm=,args="], {
      timeout: 2500,
      maxBuffer: 1024 * 1024 * 2,
    });
    const entries = parseProcessTable(stdout);
    return detectRunningAgents(entries, {
      selfPid: process.pid,
      resolveCwd: readLinuxProcCwd,
    });
  } catch {
    return { relays: [], standalone: [], workspaceDirs: [] };
  }
}
