// Test-suite hygiene (`bun run check:hygiene`): the rules that keep the
// MongoDB-backed suites fast and independent of each other (docs/TESTING.md
// "Test databases").
// - Bun 1.4 ignores `[test] timeout` in bunfig.toml: the default stays 5 s,
//   so every DB-backed `bun test` script passes `--timeout` and the server
//   preload calls setDefaultTimeout().
// - Test databases are per process (`@hype/db/testing`): no suite connects
//   to a fixed `hype_test_*` name that concurrent runs or --parallel workers
//   would drop under each other.
// - Server suites share one reset (never dropped) database; only suites
//   with their own `testDatabaseUrl()` / `testDatabaseName()` drop theirs.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Glob, spawnSync, TOML } from "bun";

const ROOT = join(import.meta.dir, "..", "..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

const TRACKED = (() => {
	const out = spawnSync(["git", "ls-files", "-z"], { cwd: ROOT });
	if (out.exitCode !== 0) {
		throw new Error(out.stderr.toString());
	}
	return out.stdout
		.toString()
		.split("\0")
		.filter((path) => path && existsSync(join(ROOT, path)));
})();

const WORKSPACES = ["apps", "packages"].flatMap((dir) =>
	readdirSync(join(ROOT, dir))
		.map((name) => `${dir}/${name}`)
		.filter((ws) => existsSync(join(ROOT, ws, "package.json")))
);
const TEST_FILE = /\.test\.tsx?$/u;
const USES_MONGO =
	/createDb\(|mongoose\.connect\(|testDatabaseUrl\(|setupGameTests\(/u;
const BUN_TEST = /\bbun test\b/u;
const TIMEOUT_FLAG = /--timeout[ =](?<timeout>\d+)/u;
const FIXED_TEST_DB = /mongodb:\/\/[^"'`\s]*\/hype_test_[A-Za-z0-9_-]*/u;
const DROP = /\.dropDatabase\(\)/u;
const OWN_DB = /testDatabaseUrl\(|testDatabaseName\(/u;
const TS_SOURCE = /\.(?:ts|tsx)$/u;
/** Test files and their shared setup (helpers, game test bootstrap). */
const TEST_SOURCE = /\.test\.tsx?$|test-helpers\.ts$|\/testing\/[^/]+\.ts$/u;

const sourceFiles = (ws: string) =>
	TRACKED.filter((path) => path.startsWith(`${ws}/`) && TS_SOURCE.test(path));
const mongoWorkspaces = WORKSPACES.filter((ws) =>
	sourceFiles(ws).some(
		(path) => TEST_FILE.test(path) && USES_MONGO.test(read(path))
	)
);
/** Code lines only: `// Run: TEST_DATABASE_URL=…` style comments are docs. */
const code = (path: string) =>
	read(path)
		.split("\n")
		.map((line, i) => ({ line: i + 1, text: line }))
		.filter(({ text }) => !text.trimStart().startsWith("//"));

describe("bun test timeouts", () => {
	test("MongoDB suites are found", () => {
		expect(mongoWorkspaces).toEqual(
			expect.arrayContaining(["apps/server", "packages/auth", "packages/db"])
		);
	});

	test("every bun test script of a MongoDB suite passes --timeout ≥ 30 s", () => {
		const offenders: string[] = [];
		for (const ws of mongoWorkspaces) {
			const { scripts = {} } = JSON.parse(read(`${ws}/package.json`)) as {
				scripts?: Record<string, string>;
			};
			for (const [name, script] of Object.entries(scripts)) {
				if (!BUN_TEST.test(script)) {
					continue;
				}
				const timeout = Number(TIMEOUT_FLAG.exec(script)?.[1] ?? 0);
				if (timeout < 30_000) {
					offenders.push(`${ws} ${name}: ${script}`);
				}
			}
		}
		expect(offenders).toEqual([]);
	});

	test("no bunfig.toml relies on the ignored [test] timeout key", () => {
		const offenders = TRACKED.filter((path) =>
			path.endsWith("bunfig.toml")
		).filter((path) => {
			const parsed = TOML.parse(read(path)) as { test?: { timeout?: unknown } };
			return parsed.test?.timeout !== undefined;
		});
		expect(offenders).toEqual([]);
	});

	test("the server preload sets the default timeout", () => {
		expect(read("apps/server/src/test-setup.ts")).toContain(
			"setDefaultTimeout(30_000)"
		);
	});
});

describe("test databases", () => {
	test("no suite connects to a fixed hype_test_* database name", () => {
		// The preload's URL-rewriting test and @hype/db/testing's override test
		// only compare strings.
		const allowed = new Set([
			"apps/server/src/test-setup.test.ts",
			"packages/db/src/testing.test.ts",
		]);
		const offenders: string[] = [];
		for (const ws of mongoWorkspaces) {
			for (const path of sourceFiles(ws)) {
				if (!TEST_SOURCE.test(path) || allowed.has(path)) {
					continue;
				}
				for (const { line, text } of code(path)) {
					if (FIXED_TEST_DB.test(text)) {
						offenders.push(`${path}:${line}`);
					}
				}
			}
		}
		expect(offenders).toEqual([]);
	});

	test("server suites drop only a database of their own", () => {
		const glob = new Glob("**/*.ts");
		const offenders = [...glob.scanSync({ cwd: join(ROOT, "apps/server/src") })]
			.map((path) => `apps/server/src/${path}`)
			.filter(
				(path) => TEST_FILE.test(path) || path.endsWith("test-helpers.ts")
			)
			.filter((path) => {
				const source = code(path)
					.map(({ text }) => text)
					.join("\n");
				return DROP.test(source) && !OWN_DB.test(source);
			});
		expect(offenders).toEqual([]);
	});
});
