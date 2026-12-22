import { chmodSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { discoverFleet, loadFleetLanes } from "../src/server/fleetDiscovery.js";

const tempRoots: string[] = [];
const prevHostHome = process.env.AGENT_MINIONS_HOST_HOME;
const prevHostBins = process.env.AGENT_MINIONS_HOST_BIN_DIRS;
const prevPath = process.env.PATH;

afterEach(() => {
  if (prevHostHome === undefined) delete process.env.AGENT_MINIONS_HOST_HOME;
  else process.env.AGENT_MINIONS_HOST_HOME = prevHostHome;

  if (prevHostBins === undefined) delete process.env.AGENT_MINIONS_HOST_BIN_DIRS;
  else process.env.AGENT_MINIONS_HOST_BIN_DIRS = prevHostBins;

  if (prevPath === undefined) delete process.env.PATH;
  else process.env.PATH = prevPath;

  while (tempRoots.length > 0) {
    rmSync(tempRoots.pop()!, { recursive: true, force: true });
  }
});

describe("fleetDiscovery Docker host overrides", () => {
  it("resolves host binaries and fleet lanes via AGENT_MINIONS_HOST_HOME and AGENT_MINIONS_HOST_BIN_DIRS", async () => {
    const root = mkdtempSync(join(tmpdir(), "am-fleet-test-"));
    tempRoots.push(root);

    const fakeHome = join(root, "home");
    const fakeHostBin = join(root, "host-usr-bin");
    const fakeLocalBin = join(fakeHome, ".local", "bin");
    const fakeConfigDir = join(fakeHome, ".config", "delegate-skills");

    mkdirSync(fakeHostBin, { recursive: true });
    mkdirSync(fakeLocalBin, { recursive: true });
    mkdirSync(fakeConfigDir, { recursive: true });

    const fakeKiro = join(fakeLocalBin, "kiro-cli");
    writeFileSync(
      fakeKiro,
      "#!/bin/sh\nif [ \"$1\" = \"--version\" ]; then echo \"kiro-cli 3.8.2\"; exit 0; fi\nif [ \"$1\" = \"whoami\" ]; then exit 0; fi\n",
      "utf8",
    );
    chmodSync(fakeKiro, 0o755);

    const fakeClaude = join(fakeHostBin, "claude");
    writeFileSync(
      fakeClaude,
      "#!/bin/sh\nif [ \"$1\" = \"--version\" ]; then echo \"2.1.332 (Claude Code)\"; exit 0; fi\nif [ \"$1\" = \"auth\" ]; then echo '{\"loggedIn\":true}'; exit 0; fi\n",
      "utf8",
    );
    chmodSync(fakeClaude, 0o755);

    writeFileSync(
      join(fakeConfigDir, "config.json"),
      JSON.stringify({
        lanes: {
          review: { implementer: "claude", readOnly: true },
          specs: { implementer: "kiro" },
        },
      }),
      "utf8",
    );

    process.env.AGENT_MINIONS_HOST_HOME = fakeHome;
    process.env.AGENT_MINIONS_HOST_BIN_DIRS = fakeHostBin;
    // Isolate PATH so real host CLIs are not spawned during the unit test
    process.env.PATH = `${fakeHostBin}:/bin:/usr/bin`;

    const lanes = loadFleetLanes();
    expect(lanes.map((l) => l.name)).toEqual(["review", "specs"]);

    const { agents } = await discoverFleet();
    const kiro = agents.find((a) => a.id === "kiro");
    expect(kiro?.installed).toBe(true);
    expect(kiro?.path).toBe(fakeKiro);
    expect(kiro?.version).toBe("kiro-cli 3.8.2");
    expect(kiro?.authenticated).toBe(true);
    expect(kiro?.lanes).toEqual(["specs"]);

    const claude = agents.find((a) => a.id === "claude");
    expect(claude?.installed).toBe(true);
    expect(claude?.lanes).toEqual(["review"]);
  }, 15_000);
});

describe("parseVersion", () => {
  it("ignores error output and keeps real version lines", async () => {
    const { parseVersion } = await import("../src/server/fleetDiscovery.js");
    expect(
      parseVersion(
        "PlatformError: Unknown: FileSystem.open (/home/u/.local/share/opencode/log/opencode.log)\n    at Np (/$bunfs/root/chunk.js:2:8606)",
      ),
    ).toBeNull();
    expect(parseVersion("opencode v2.4.3")).toBe("opencode v2.4.3");
    expect(parseVersion("\nGitHub Copilot CLI 1.0.121\n")).toBe("GitHub Copilot CLI 1.0.121");
    expect(parseVersion("1.5.25: notes", "colon-prefix")).toBe("1.5.25");
  });
});
