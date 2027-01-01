// Repository hygiene gate (`bun run check:hygiene`, CI job "Lint & audit").
// Each test pins a fix from the hygiene review: no committed credentials or
// vendored binaries, checksummed game vendor pins, plugin provenance,
// SHA-pinned actions behind one aggregated required check, Dependabot
// coverage, private workspaces and pinned MCP servers. docs/ops/ci.md.
// Supply-chain pins (trusted install scripts, cooldowns, desktop release
// split, cargo-deny, digest-pinned images): supply-chain.test.ts.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { Glob, spawnSync, TOML, YAML } from "bun";

const ROOT = join(import.meta.dir, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

function trackedFiles(): string[] {
	const out = spawnSync(["git", "ls-files", "-z"], { cwd: ROOT });
	if (out.exitCode !== 0) {
		throw new Error(out.stderr.toString());
	}
	return out.stdout
		.toString()
		.split("\0")
		.filter((path) => path && existsSync(join(ROOT, path)));
}

const TRACKED = trackedFiles();
const SHA256_HEX = /^[0-9a-f]{64}$/;
const BINARY_EXT = /\.(mmdb|so|dll|exe)$/i;
const RE2_FLAGS = /^\(\?([a-z]+)\)/;
const RE2_FLAGS_PREFIX = /^\(\?[a-z]+\)/;
const GITLEAKS_VERSION = /GITLEAKS_VERSION: \d+\.\d+\.\d+/;
const GITLEAKS_SHA = /GITLEAKS_SHA256: [0-9a-f]{64}/;
const CURL_PIPE_TAR = /curl[^\n]*\|\s*tar/;
const USES_LINE = /uses:\s*([^\s#]+)(.*)$/gm;
const SHA_REF = /@[0-9a-f]{40}$/;
const TAG_COMMENT = /#\s*\S+/;
const WORKSPACE_MANIFEST = /^(apps|packages)\/[^/]+\/package\.json$/;
const GAME_TEST_CODE = /^scripts\/game\/[^/]+\.ts$/;
const OUTSIDE_IMPORT = /from "\.\.\/\.\.\/((?:apps|packages)\/[^"]+)"/g;
const EXACT_VERSION = /^\d+\.\d+\.\d+$/;
const SM = "game/tf/addons/sourcemod";
const AUTO_UPDATE_OFF = /^\s*"DisableAutoUpdate"\s+"yes"/mu;
const CP_INTO_TF = /\bcp\b[^\n]*"\$tf\//u;
const SM_OWN_GAMEDATA =
	/^game\/tf\/addons\/sourcemod\/gamedata\/(?:sm-tf2\.games\.txt|funcommands\.games\.txt|(?:core|sdktools|sdkhooks)\.games(?:\/|\.txt$))/u;

describe("no credentials or vendored binaries are committed", () => {
	test("server-local credential files are not tracked", () => {
		// The FTP demo-upload plugins and their example config are gone (NFO
		// dropped, 2026-12-04); the real file must still never come back.
		expect(TRACKED).not.toContain(`${SM}/configs/RemoteTargets.cfg`);
		expect(TRACKED).not.toContain(`${SM}/configs/RemoteTargets.example.cfg`);
	});

	test("no GeoLite database, native libraries or Windows executables", () => {
		const offenders = TRACKED.filter((path) => BINARY_EXT.test(path));
		expect(offenders).toEqual([]);
	});

	test("compiled plugins exist only as the vendored third-party set", () => {
		const smx = TRACKED.filter((path) => path.endsWith(".smx"));
		const outside = smx.filter((path) => !path.startsWith(`${SM}/plugins/`));
		expect(outside).toEqual([]);
	});

	test("the legacy build/package pipeline is gone", () => {
		for (const path of [
			"game/scripts/install.sh",
			"game/scripts/build.sh",
			"game/scripts/package.sh",
			"game/scripts/content.sh",
			"game/scripts/version.sh",
		]) {
			expect(TRACKED).not.toContain(path);
		}
		expect(
			TRACKED.some((path) => path.startsWith("game/.github-legacy/"))
		).toBe(false);
	});

	test("no tracked file is over 5 MB", () => {
		const MB = 1024 * 1024;
		// The generated API list is text that grows with every route, so it has
		// its own limit.
		const limits = new Map([["apps/fumadocs/openapi.json", 8 * MB]]);
		const big = TRACKED.filter(
			(path) => statSync(join(ROOT, path)).size > (limits.get(path) ?? 5 * MB)
		);
		expect(big).toEqual([]);
	});
});

describe("secret scanning", () => {
	interface Rule {
		id: string;
		regex: string;
		secretGroup?: number;
	}
	const config = TOML.parse(read(".gitleaks.toml")) as {
		extend?: { useDefault?: boolean };
		rules: Rule[];
	};
	// Go RE2 inline flags (?i)/(?im) → JS flags.
	const jsRegex = (source: string) => {
		const flags = source.match(RE2_FLAGS)?.[1] ?? "";
		return new RegExp(source.replace(RE2_FLAGS_PREFIX, ""), flags);
	};

	test("extends the default gitleaks rules", () => {
		expect(config.extend?.useDefault).toBe(true);
	});

	test("the KeyValues rule catches a committed FTP password, not empty examples", () => {
		const rule = config.rules.find(
			(r) => r.id === "sourcemod-keyvalues-password"
		);
		expect(rule).toBeDefined();
		const regex = jsRegex(rule?.regex ?? "");
		expect(regex.test('\t\t"password"\t"hunter2secret"')).toBe(true);
		expect(regex.test('"Password"  "abcd1234"')).toBe(true);
		expect(regex.test('\t\t"password"\t""')).toBe(false);
	});

	test("the legacy PHP key rule catches quoted keys, not redacted ones", () => {
		const rule = config.rules.find((r) => r.id === "legacy-php-script-key");
		expect(rule).toBeDefined();
		const regex = jsRegex(rule?.regex ?? "");
		// Fake values shaped like the ones the default rules missed (^ and *).
		expect(regex.test("(GET key == 'Ab3^xY*9qZ1w')")).toBe(true);
		expect(regex.test("GET key=='plainKey123'")).toBe(true);
		expect(regex.test("GET key == '<redacted>'")).toBe(false);
	});

	test("CI runs a pinned, checksummed gitleaks", () => {
		const ci = read(".github/workflows/ci.yml");
		expect(ci).toMatch(GITLEAKS_VERSION);
		expect(ci).toMatch(GITLEAKS_SHA);
		expect(ci).toContain("sha256sum -c");
	});
});

describe("game vendor pins", () => {
	interface Artifact {
		file: string;
		sha256: string;
		urls: string[];
		version: string;
	}
	const lock = JSON.parse(read("game/vendor/lock.json")) as {
		artifacts: Record<string, Artifact>;
	};

	test("every artifact is pinned by version, file, https URLs and sha256", () => {
		for (const name of [
			"compiler",
			"sourcemod",
			"metamod",
			"ripext",
			"tf2items",
		]) {
			const artifact = lock.artifacts[name];
			expect(artifact).toBeDefined();
			if (!artifact) {
				continue;
			}
			expect(artifact.sha256).toMatch(SHA256_HEX);
			expect(artifact.file).toContain(artifact.version);
			// Upstream URLs; a mirror copy comes from the VENDOR_MIRROR setting.
			expect(artifact.urls.length).toBeGreaterThanOrEqual(1);
			for (const url of artifact.urls) {
				expect(url.startsWith("https://")).toBe(true);
				expect(url.endsWith(`/${artifact.file}`)).toBe(true);
			}
		}
	});

	test("game.yml takes SourceMod from the lock (no unverified curl | tar)", () => {
		const game = read(".github/workflows/game.yml");
		expect(game).toContain("game/scripts/vendor.sh fetch compiler");
		expect(game).not.toMatch(CURL_PIPE_TAR);
		const vendor = read("game/scripts/vendor.sh");
		expect(vendor).toContain("sha256sum -c");
	});

	test("the servers run the SourceMod build the plugins are compiled with", () => {
		const { compiler, sourcemod } = lock.artifacts;
		expect(sourcemod.version).toBe(compiler.version);
		expect(sourcemod.file).toBe(compiler.file);
		expect(sourcemod.sha256).toBe(compiler.sha256);
	});

	test("the live tests' Windows builds are the locked versions", () => {
		const win = JSON.parse(read("game/vendor/local-windows.json")) as {
			artifacts: Record<string, Artifact & { lock: string }>;
		};
		for (const artifact of Object.values(win.artifacts)) {
			expect(artifact.version).toBe(lock.artifacts[artifact.lock]?.version);
			expect(artifact.file).toContain(artifact.version);
			expect(artifact.sha256).toMatch(SHA256_HEX);
		}
	});

	// SourceMod's own gamedata must match its build: it comes only from the pinned
	// tarball (lock.json install), and the updater that would replace it with
	// upstream's newest stays off (13 Dec 2026 crash, docs/game/VENDOR.md).
	test("SourceMod's own gamedata comes only from the pinned build", () => {
		const { install } = lock.artifacts.sourcemod as Artifact & {
			install: string[];
		};
		expect(install).toContain("addons/sourcemod/gamedata/sm-tf2.games.txt");
		expect(install).toContain("addons/sourcemod/gamedata/sdktools.games");
		expect(install).toContain("addons/sourcemod/gamedata/core.games");
		expect(TRACKED.filter((path) => SM_OWN_GAMEDATA.test(path))).toEqual([]);
	});

	test("SourceMod's gamedata auto-update stays off", () => {
		expect(read(`${SM}/configs/core.cfg`)).toMatch(AUTO_UPDATE_OFF);
		const setup = read("game/server/setup.sh");
		expect(setup).toContain('"DisableAutoUpdate"');
		expect(setup).toContain('tf2_write "$CORE" 644');
	});

	// A running server maps the runtime .so files: rewriting one in place crashed
	// the 64-bit server (12-13 Dec 2026). vendor.sh renames changed files into
	// place; setup.sh stops the game before a runtime change or leaves it pending.
	test("the runtime is never rewritten under a running server", () => {
		const vendor = read("game/scripts/vendor.sh");
		expect(vendor).not.toMatch(CP_INTO_TF);
		expect(vendor).toContain('mv -f "$tmp" "$tf/$rel"');
		const setup = read("game/server/setup.sh");
		expect(setup).toContain("vendor check");
		expect(setup).toContain("systemctl stop titan-tf2.service");
		expect(setup.indexOf("systemctl stop titan-tf2.service")).toBeLessThan(
			setup.indexOf("vendor install")
		);
	});
});

describe("CI workflows", () => {
	const dir = join(ROOT, ".github/workflows");
	const workflows = readdirSync(dir)
		.filter((f) => f.endsWith(".yml"))
		.map((f) => ({ file: f, text: readFileSync(join(dir, f), "utf8") }));

	test("every third-party action is pinned to a commit SHA with its tag", () => {
		const unpinned: string[] = [];
		for (const { file, text } of workflows) {
			for (const match of text.matchAll(USES_LINE)) {
				const ref = match[1] ?? "";
				if (ref.startsWith("./")) {
					continue;
				}
				if (!(SHA_REF.test(ref) && TAG_COMMENT.test(match[2] ?? ""))) {
					unpinned.push(`${file}: ${ref}`);
				}
			}
		}
		expect(unpinned).toEqual([]);
	});

	interface Job {
		if?: string;
		needs?: string | string[];
		"timeout-minutes"?: number;
		uses?: string;
	}
	const parse = (text: string) =>
		YAML.parse(text) as {
			jobs: Record<string, Job>;
			on: Record<string, unknown>;
		};

	test("every job that runs steps has a timeout", () => {
		const missing: string[] = [];
		for (const { file, text } of workflows) {
			for (const [id, job] of Object.entries(parse(text).jobs)) {
				if (!(job.uses || job["timeout-minutes"])) {
					missing.push(`${file}:${id}`);
				}
			}
		}
		expect(missing).toEqual([]);
	});

	test("no workflow filters pull requests by path (the aggregator would hang)", () => {
		for (const { file, text } of workflows) {
			const pr = parse(text).on.pull_request as
				| { paths?: unknown }
				| null
				| undefined;
			expect(pr?.paths, file).toBeUndefined();
		}
	});

	test("CI OK needs every other ci.yml job and runs always", () => {
		const ci = parse(read(".github/workflows/ci.yml"));
		const gate = ci.jobs["ci-ok"];
		expect(gate).toBeDefined();
		expect(gate.if).toBe("always()");
		const needs = new Set([gate.needs ?? []].flat());
		// `ship-ok` only sums up jobs that `ci-ok` reads itself: waiting for it
		// would hold the next push up for a second machine (#966).
		const others = Object.keys(ci.jobs).filter(
			(id) => id !== "ci-ok" && id !== "ship-ok"
		);
		expect([...needs].sort()).toEqual(others.sort());
		const summedUp = [ci.jobs["ship-ok"].needs ?? []].flat();
		expect(summedUp.length).toBeGreaterThan(0);
		expect(summedUp.filter((id) => !needs.has(id))).toEqual([]);
	});

	test("Suites OK needs every other suites.yml job and runs always", () => {
		const suites = parse(read(".github/workflows/suites.yml"));
		const gate = suites.jobs["suites-ok"];
		expect(gate).toBeDefined();
		expect(gate.if).toBe("always()");
		const needs = new Set([gate.needs ?? []].flat());
		const others = Object.keys(suites.jobs).filter((id) => id !== "suites-ok");
		expect([...needs].sort()).toEqual(others.sort());
	});

	test("a push starts the suites for every path of the path filter", () => {
		const push = parse(read(".github/workflows/suites.yml")).on.push as {
			paths: string[];
		};
		const filters = YAML.parse(read(".github/paths-filter.yml")) as Record<
			string,
			string[]
		>;
		const wanted = new Set(Object.values(filters).flat());
		expect([...push.paths].sort()).toEqual([...wanted].sort());
	});

	// A file they import without a filter breaks them while main is green (#6592).
	test("the game suite runs for every file its tests import", () => {
		const { game } = YAML.parse(read(".github/paths-filter.yml")) as {
			game: string[];
		};
		const globs = game.map((pattern) => new Glob(pattern));
		const missed = TRACKED.filter((path) => GAME_TEST_CODE.test(path))
			.flatMap((path) => [...read(path).matchAll(OUTSIDE_IMPORT)])
			.map(([, path = ""]) => path)
			.filter(
				(path) =>
					!["", ".ts", ".tsx", "/index.ts"].some((end) =>
						globs.some((glob) => glob.match(`${path}${end}`))
					)
			);
		expect([...new Set(missed)]).toEqual([]);
	});

	// The game and desktop suites run beside CI in suites.yml, so the CI run
	// autoship reads ends with the gate jobs (#991).
	test("every reusable workflow suite is reachable from ci.yml or suites.yml", () => {
		const called = [".github/workflows/ci.yml", ".github/workflows/suites.yml"]
			.flatMap((file) => Object.values(parse(read(file)).jobs))
			.map((job) => job.uses)
			.filter(Boolean);
		expect(called.sort()).toEqual([
			"./.github/workflows/ci-full.yml",
			"./.github/workflows/desktop-check.yml",
			"./.github/workflows/game.yml",
			"./.github/workflows/release-images.yml",
		]);
	});

	test("the Build job builds the extension", () => {
		expect(read(".github/workflows/ci.yml")).toContain("--filter=extension");
	});
});

describe("dependency update coverage", () => {
	const config = YAML.parse(read(".github/dependabot.yml")) as {
		updates: {
			"package-ecosystem": string;
			directory?: string;
			directories?: string[];
			groups?: Record<string, unknown>;
			"rebase-strategy"?: string;
		}[];
	};
	const ecosystems = (name: string) =>
		config.updates.filter((u) => u["package-ecosystem"] === name);

	test("no update pull request rebases itself on every push to main", () => {
		for (const update of config.updates) {
			expect(update["rebase-strategy"]).toBe("disabled");
		}
	});

	test("bun, grouped actions, cargo and every Dockerfile are covered", () => {
		// The workspaces (/) and the MCP servers' own lockfile (/tools/mcp).
		expect(
			ecosystems("bun")
				.map((u) => u.directory)
				.sort()
		).toEqual(["/", "/scripts/release/signer", "/tools/mcp"]);
		expect(ecosystems("github-actions")[0]?.groups).toBeDefined();
		expect(ecosystems("cargo")[0]?.directory).toBe("/apps/desktop/src-tauri");
		const dockerDirs = ecosystems("docker").flatMap(
			(u) => u.directories ?? [u.directory ?? ""]
		);
		const dockerfiles = TRACKED.filter((path) =>
			path.endsWith("/Dockerfile")
		).map((path) => `/${path.slice(0, -"/Dockerfile".length)}`);
		expect(dockerDirs.sort()).toEqual(dockerfiles.sort());
	});
});

describe("workspaces and local tooling", () => {
	test("every workspace package is private", () => {
		const manifests = TRACKED.filter((path) => WORKSPACE_MANIFEST.test(path));
		expect(manifests.length).toBeGreaterThan(10);
		for (const path of manifests) {
			expect(JSON.parse(read(path)).private, path).toBe(true);
		}
	});

	test("stdio MCP servers run from tools/mcp (exact pins, own lockfile, cooldown)", () => {
		const tools = JSON.parse(read("tools/mcp/package.json")) as {
			dependencies: Record<string, string>;
			scripts: Record<string, string>;
			trustedDependencies?: string[];
		};
		for (const [name, version] of Object.entries(tools.dependencies)) {
			expect(version, name).toMatch(EXACT_VERSION);
		}
		expect(tools.trustedDependencies).toEqual([]);
		expect(existsSync(join(ROOT, "tools/mcp/bun.lock"))).toBe(true);
		expect(read("tools/mcp/bunfig.toml")).toContain(
			"minimumReleaseAge = 1209600"
		);
		const configs = [".mcp.json"].map(
			(path) =>
				[
					path,
					(
						JSON.parse(read(path)) as {
							mcpServers: Record<
								string,
								{
									args?: string[];
									command?: string;
									type?: string;
									url?: string;
								}
							>;
						}
					).mcpServers,
				] as const
		);
		for (const [path, servers] of configs) {
			for (const [name, server] of Object.entries(servers)) {
				if (!server.command) {
					// Remote (trusted) HTTP servers.
					expect(server.url, `${path} ${name}`).toStartWith("https://");
					continue;
				}
				expect(server.command, `${path} ${name}`).toBe("bun");
				const [run, silent, cwd, dir, script = ""] = server.args ?? [];
				expect([run, silent, cwd, dir], `${path} ${name}`).toEqual([
					"run",
					"--silent",
					"--cwd",
					"tools/mcp",
				]);
				expect(tools.scripts[script], `${path} ${name}`).toBeDefined();
			}
		}
		const deps = YAML.parse(read(".github/dependabot.yml")) as {
			updates: { directory?: string; "package-ecosystem": string }[];
		};
		expect(
			deps.updates.some(
				(u) => u["package-ecosystem"] === "bun" && u.directory === "/tools/mcp"
			)
		).toBe(true);
		expect(read("scripts/supply/audit-gate.ts")).toContain('"tools/mcp"');
	});

	test("security policy and license exist", () => {
		expect(existsSync(join(ROOT, "SECURITY.md"))).toBe(true);
		expect(existsSync(join(ROOT, "LICENSE"))).toBe(true);
	});
});
