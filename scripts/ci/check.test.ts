// scripts/ci/check.ts: arguments, the steps of each profile, step selection,
// the test environment and the extension manifests. The run, its summary, the
// JUnit reading and the quarantine list are in run.test.ts. No real gate runs
// here.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Step } from "./check";
import {
	allSteps,
	checkManifests,
	codegenWorkspaces,
	DB_TEST_PACKAGES,
	EXCLUDED_TEST_PACKAGES,
	parseArgs,
	selectSteps,
	testWorkspaces,
	withDefaults,
} from "./check";

const ROOT = join(import.meta.dir, "..", "..");
const WORKSPACES = [
	{ dir: "apps/server", name: "server" },
	{ dir: "apps/web", name: "web" },
	{ dir: "packages/migrate", name: "@hype/migrate" },
];
const CODEGEN = [{ dir: "apps/extension", name: "extension" }];
const STEPS = allSteps({}, WORKSPACES, CODEGEN);
const names = (steps: Step[]) => steps.map((step) => step.name);
const TEST_FILE = /\.test\.tsx?$/u;
// Same markers as scripts/hygiene/test-suites.test.ts.
const USES_MONGO =
	/createDb\(|mongoose\.connect\(|testDatabaseUrl\(|setupGameTests\(/u;
const SHELL_SYNTAX = /&&|\|\||[|;<>$`]/u;
const NOT_SOURCE = new Set([
	".git",
	".next",
	".output",
	".turbo",
	"dist",
	"node_modules",
	"target",
]);

/** Test files under `dir`, without installed or built trees. */
function testFiles(dir: string): string[] {
	const found: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		if (NOT_SOURCE.has(entry.name)) {
			continue;
		}
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			found.push(...testFiles(path));
		} else if (TEST_FILE.test(entry.name)) {
			found.push(path);
		}
	}
	return found;
}

describe("parseArgs", () => {
	test("defaults to the light profile, no bail, no report", () => {
		expect(parseArgs([])).toEqual({
			bail: false,
			dryRun: false,
			list: false,
			only: [],
			profile: "light",
			report: false,
			skip: [],
		});
	});

	test("reads every flag, with a space or an equals sign", () => {
		const options = parseArgs([
			"--profile=server",
			"--only",
			"lint, types",
			"--skip=hygiene",
			"--bail",
			"--list",
		]);
		expect(options.profile).toBe("server");
		expect(options.only).toEqual(["lint", "types"]);
		expect(options.skip).toEqual(["hygiene"]);
		expect(options.bail).toBe(true);
		expect(options.list).toBe(true);
	});

	test("refuses unknown arguments and profiles", () => {
		expect(() => parseArgs(["--fast"])).toThrow('unknown argument "--fast"');
		expect(() => parseArgs(["--profile", "huge"])).toThrow(
			'unknown profile "huge"'
		);
		expect(() => parseArgs(["--only"])).toThrow("--only needs a value");
	});

	test("--report describes a whole profile, so it refuses --only / --skip", () => {
		expect(parseArgs(["--report", "--dry-run"]).report).toBe(true);
		expect(() => parseArgs(["--report", "--only", "lint"])).toThrow("--report");
		expect(() => parseArgs(["--report", "--skip", "audit"])).toThrow(
			"--report"
		);
	});
});

describe("profiles", () => {
	const server = names(selectSteps(STEPS, "server", [], []));
	const light = names(selectSteps(STEPS, "light", [], []));
	const full = names(selectSteps(STEPS, "full", [], []));

	test("server: no database, no builds", () => {
		expect(server).toEqual([
			"codegen",
			"codegen:extension",
			"lint",
			"types",
			"hygiene",
			"ci-tests",
			"game",
			"docs",
			"quarantine",
			"test:web",
		]);
	});

	test("light (bun run ci) adds the install check, the MongoDB suites and the web and docs builds", () => {
		expect(light).toEqual([
			"install",
			...server,
			"test:server",
			"build:web",
			"build:fumadocs",
		]);
	});

	test("full adds the audit, the other builds, the bundle budget and the notices", () => {
		expect(full).toEqual([
			...light,
			"audit",
			"build",
			"bundle",
			"extension-firefox",
			"manifests",
			"notices",
		]);
		expect(full).toEqual(names(STEPS));
	});

	test("step names are unique", () => {
		const real = allSteps({});
		expect(new Set(names(real)).size).toBe(real.length);
	});

	test("one test step per workspace, run in its folder, the MariaDB suite left out", () => {
		const web = STEPS.find((s) => s.name === "test:web");
		expect(web).toMatchObject({
			cmd: ["bun", "run", "test"],
			cwd: "apps/web",
			junit: true,
			tier: "server",
		});
		expect(STEPS.find((s) => s.name === "test:server")?.tier).toBe("light");
		expect(names(STEPS)).not.toContain("test:@hype/migrate");
	});

	test("every workspace postinstall runs as a codegen step before the type check", () => {
		// The server-side check installs with --ignore-scripts
		// (docker/ci-check/Dockerfile), so nothing else creates these files.
		expect(STEPS.find((s) => s.name === "codegen:extension")).toMatchObject({
			cmd: ["bun", "run", "postinstall"],
			cwd: "apps/extension",
			tier: "server",
		});
		const found = codegenWorkspaces(ROOT).map((ws) => ws.name);
		// apps/extension/tsconfig.json extends .wxt/tsconfig.json (`wxt prepare`).
		expect(found).toContain("extension");
		const real = names(allSteps({}));
		for (const name of found) {
			expect(real).toContain(`codegen:${name}`);
			expect(real.indexOf(`codegen:${name}`)).toBeLessThan(
				real.indexOf("types")
			);
		}
	});

	test("the real workspace list has a test step for every test script", () => {
		const found = testWorkspaces(ROOT).map((ws) => ws.name);
		expect(found).toContain("web");
		expect(found).toContain("server");
		const real = names(allSteps({}));
		for (const name of found) {
			if (!EXCLUDED_TEST_PACKAGES.includes(name)) {
				expect(real).toContain(`test:${name}`);
			}
		}
	});

	test("DB_TEST_PACKAGES is exactly the workspaces whose tests open MongoDB", () => {
		// Same markers as scripts/hygiene/test-suites.test.ts: a new database
		// suite outside these packages would otherwise run in profile server
		// with no database.
		const usesMongo = USES_MONGO;
		const found: string[] = [];
		for (const dir of ["apps", "packages"]) {
			for (const ws of readdirSync(join(ROOT, dir))) {
				const manifest = join(ROOT, dir, ws, "package.json");
				if (!existsSync(manifest)) {
					continue;
				}
				const tests = testFiles(join(ROOT, dir, ws));
				const opens = tests.some((path) =>
					usesMongo.test(readFileSync(path, "utf8"))
				);
				if (opens) {
					found.push(JSON.parse(readFileSync(manifest, "utf8")).name);
				}
			}
		}
		expect(found.sort()).toEqual([...DB_TEST_PACKAGES].sort());
	});

	test("commands are argv arrays without shell syntax", () => {
		for (const step of STEPS) {
			expect(Boolean(step.cmd) !== Boolean(step.fn), step.name).toBe(true);
			for (const arg of step.cmd ?? []) {
				expect(arg, step.name).not.toMatch(SHELL_SYNTAX);
			}
		}
	});

	test("the install check writes nothing", () => {
		expect(STEPS.find((s) => s.name === "install")?.cmd).toEqual([
			"bun",
			"install",
			"--frozen-lockfile",
			"--dry-run",
			"--ignore-scripts",
		]);
	});

	test("CI_CONCURRENCY caps every turbo step", () => {
		const capped = allSteps({ CI_CONCURRENCY: "1" }, WORKSPACES);
		const turboSteps = capped.filter((s) => s.cmd?.includes("turbo"));
		expect(names(turboSteps)).toEqual(["types", "build"]);
		for (const step of turboSteps) {
			expect(step.cmd?.at(-1)).toBe("--concurrency=1");
		}
		expect(
			STEPS.some((s) => s.cmd?.some((a) => a.startsWith("--concurrency")))
		).toBe(false);
	});

	test("CI_NODE_HEAP_MB caps the heap of the type check and the builds only", () => {
		expect(STEPS.find((s) => s.name === "types")?.env).toBeUndefined();
		expect(STEPS.find((s) => s.name === "build:web")?.env).toEqual({
			NODE_ENV: "production",
		});
		const capped = allSteps(
			{ CI_NODE_HEAP_MB: "1280", NODE_OPTIONS: "--enable-source-maps" },
			WORKSPACES
		);
		const options = "--enable-source-maps --max-old-space-size=1280";
		for (const name of ["types", "build:web", "build:fumadocs", "build"]) {
			expect(capped.find((s) => s.name === name)?.env?.NODE_OPTIONS).toBe(
				options
			);
		}
		expect(capped.find((s) => s.name === "test:web")?.env).toBeUndefined();
	});
});

describe("selectSteps", () => {
	test("--only keeps the named steps in run order", () => {
		expect(names(selectSteps(STEPS, "light", ["hygiene", "lint"], []))).toEqual(
			["lint", "hygiene"]
		);
	});

	test("--only may pick a step of a bigger profile on purpose", () => {
		expect(names(selectSteps(STEPS, "server", ["build"], []))).toEqual([
			"build",
		]);
	});

	test("--skip removes steps from the profile", () => {
		const steps = names(selectSteps(STEPS, "light", [], ["build:web", "lint"]));
		expect(steps).not.toContain("build:web");
		expect(steps).not.toContain("lint");
		expect(steps).toContain("test:server");
	});

	test("an unknown step name is an error, not an empty run", () => {
		expect(() => selectSteps(STEPS, "light", ["lnt"], [])).toThrow(
			'unknown step "lnt"'
		);
		expect(() => selectSteps(STEPS, "light", [], ["tests"])).toThrow(
			'unknown step "tests"'
		);
	});
});

describe("test environment", () => {
	test("fills the missing CI values and never overrides a set one", () => {
		const env = withDefaults({
			BETTER_AUTH_URL: "http://example.test",
			CORS_ORIGIN: "",
			NODE_ENV: "development",
		});
		expect(env.NODE_ENV).toBe("development");
		expect(env.BETTER_AUTH_URL).toBe("http://example.test");
		expect(env.CORS_ORIGIN).toBe("http://localhost:3001");
		expect(env.JOBS_ENABLED).toBe("false");
		expect(env.WXT_PUBLIC_SITE_URL).toBe("https://titan.tf");
		expect(env.TEST_MONGO_URL).toBe(
			"mongodb://127.0.0.1:27017/?replicaSet=rs0"
		);
		expect(env.DATABASE_URL).toBe(
			"mongodb://127.0.0.1:27017/hype_ci?replicaSet=rs0"
		);
	});

	test("TEST_MONGO_URL picks the replica set of the database suites", () => {
		const env = withDefaults({
			TEST_MONGO_URL: "mongodb://127.0.0.1:27117/?replicaSet=rs0",
		});
		expect(env.DATABASE_URL).toBe(
			"mongodb://127.0.0.1:27117/hype_ci?replicaSet=rs0"
		);
		const set = withDefaults({
			DATABASE_URL: "mongodb://db.test/x",
			TEST_MONGO_URL: "mongodb://127.0.0.1:27117/?replicaSet=rs0",
		});
		expect(set.DATABASE_URL).toBe("mongodb://db.test/x");
	});
});

describe("extension manifests", () => {
	const files = (chrome: string, firefox: string) => (path: string) =>
		path.includes("chrome") ? chrome : firefox;

	test("pass with the site origin and the gecko settings", () => {
		expect(
			checkManifests(
				{},
				files(
					'{"host_permissions":["https://titan.tf/*"]}',
					'{"browser_specific_settings":{"gecko":{}}}'
				)
			)
		).toEqual([]);
	});

	test("name a wrong origin and a missing build", () => {
		const problems = checkManifests(
			{ WXT_PUBLIC_SITE_URL: "https://titan.tf" },
			(path) => {
				if (path.includes("firefox")) {
					throw new Error("ENOENT");
				}
				return '{"host_permissions":["http://localhost/*"]}';
			}
		);
		expect(problems).toHaveLength(2);
		expect(problems[0]).toContain("host_permissions");
		expect(problems[1]).toContain("missing");
	});
});
