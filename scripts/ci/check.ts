#!/usr/bin/env bun
/**
 * The one check command (docs/ops/ci.md). GitHub Actions does not run on its
 * own: checks run here, on a developer PC before a merge and inside the capped
 * server builder (docker/ci-check/Dockerfile) before a ship.
 *
 *   bun run ci                      profile light (bun scripts/ci/check.ts)
 *   bun run ci:full                 profile full (before a release)
 *   bun run ci:server               profile server (no database, no builds)
 *
 * Flags: --profile server|light|full, --only a,b, --skip a,b, --bail (stop at
 * the first failure), --list (print the steps of the profile), --report (post
 * a commit status `ci/<profile>` for HEAD; clean tree only), --dry-run (with
 * --report: print the status requests instead of sending them).
 *
 * Profiles nest: server (codegen, lint, types, hygiene, docs and the unit tests
 * that need no database) < light (adds the install check, the MongoDB suites and
 * the production builds of apps/web and apps/fumadocs) < full (adds the
 * dependency audit, the server, desktop and extension builds, the bundle
 * budget and the license notices).
 *
 * Test steps run one workspace at a time with a JUnit report, so the run can
 * print the 20 slowest tests and apply tests/quarantine.json: a listed test
 * still runs, its failure is reported loudly but does not fail the run; an
 * expired entry, a malformed list or more than 10 entries fails the run.
 *
 * Missing test variables get the non-secret values the old ci.yml used; a
 * variable that is already set is never overridden. TEST_MONGO_URL picks the
 * replica set of the database suites (default 127.0.0.1:27017, rs0).
 * CI_CONCURRENCY=<n> caps turbo's parallel tasks and CI_NODE_HEAP_MB=<n> the
 * Node heap of the type check and the builds (the server build sets both).
 * CI_JUNIT_DIR=<dir> keeps the JUnit files (default: a temporary folder).
 *
 * Every command is an argv array run without a shell, so the same steps run
 * on Windows (PowerShell, Git Bash) and Linux. Tested by scripts/ci/check.test.ts.
 */
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, spawnSync } from "bun";
import {
	ghToken,
	gitHead,
	gitOrigin,
	postStatus,
	resolveRepo,
	resolveToken,
} from "./commit-status";
import { heapEnv, SITE_URL, turbo, withDefaults } from "./env";
import type { TestCase } from "./junit";
import { parseJunit, slowest } from "./junit";
import type { Options } from "./options";
import { parseArgs, selectSteps } from "./options";
import type { QuarantineEntry } from "./quarantine";
import {
	checkQuarantine,
	judgeTestStep,
	QUARANTINE_FILE,
	quarantineEntries,
	readQuarantine,
	today,
} from "./quarantine";
import type { Executor } from "./run";
import { exitCodeOf, runSteps, statusOf, summary } from "./run";
import type { Step } from "./step";
import { ROOT } from "./step";
import type { Workspace } from "./workspaces";
import { codegenWorkspaces, testWorkspaces } from "./workspaces";

// The modules of the check command, re-exported so callers and tests import
// one place.
export * from "./env";
export * from "./junit";
export * from "./options";
export * from "./quarantine";
export * from "./run";
export * from "./step";
export * from "./workspaces";

/** Workspaces whose tests need MongoDB (`@hype/db/testing`, TEST_MONGO_URL). */
export const DB_TEST_PACKAGES = ["server", "@hype/db", "@hype/auth"];
/** Needs MariaDB too; no profile runs it (docs/ops/ci.md). */
export const EXCLUDED_TEST_PACKAGES: string[] = ["@hype/migrate"];
/** Production builds of `bun run ci`, one workspace at a time. */
export const LIGHT_BUILDS = ["apps/web", "apps/fumadocs"];

/** The extension manifests the old Build job grepped for. */
export function checkManifests(
	env: Record<string, string | undefined>,
	read: (path: string) => string = (path) =>
		readFileSync(join(ROOT, path), "utf8")
): string[] {
	const { origin } = new URL(env.WXT_PUBLIC_SITE_URL || SITE_URL);
	const problems: string[] = [];
	const chrome = "apps/extension/.output/chrome-mv3/manifest.json";
	const firefox = "apps/extension/.output/firefox-mv2/manifest.json";
	try {
		if (!read(chrome).includes(`"host_permissions":["${origin}/*"]`)) {
			problems.push(`${chrome}: host_permissions is not ["${origin}/*"]`);
		}
	} catch {
		problems.push(`${chrome}: missing (run the build step first)`);
	}
	try {
		if (!read(firefox).includes('"browser_specific_settings":{"gecko"')) {
			problems.push(`${firefox}: no browser_specific_settings.gecko`);
		}
	} catch {
		problems.push(`${firefox}: missing (run the extension-firefox step first)`);
	}
	return problems;
}

/**
 * One step per workspace with a `postinstall`: the server-side check installs
 * with --ignore-scripts, so the generated files the type check needs
 * (apps/extension/.wxt) come from here.
 */
function codegenSteps(workspaces: Workspace[]): Step[] {
	return workspaces.map(
		(ws): Step => ({
			cmd: ["bun", "run", "postinstall"],
			cwd: ws.dir,
			name: `codegen:${ws.name}`,
			tier: "server",
			title: `Generated files of ${ws.dir} (its postinstall)`,
		})
	);
}

/** One step per workspace: no database first, then the MongoDB suites. */
function testSteps(workspaces: Workspace[]): Step[] {
	const steps = workspaces
		.filter((ws) => !EXCLUDED_TEST_PACKAGES.includes(ws.name))
		.map(
			(ws): Step => ({
				cmd: ["bun", "run", "test"],
				cwd: ws.dir,
				junit: true,
				name: `test:${ws.name}`,
				tier: DB_TEST_PACKAGES.includes(ws.name) ? "light" : "server",
				title: DB_TEST_PACKAGES.includes(ws.name)
					? `Tests of ${ws.dir} (MongoDB)`
					: `Tests of ${ws.dir}`,
			})
		);
	return [
		...steps.filter((s) => s.tier === "server"),
		...steps.filter((s) => s.tier !== "server"),
	];
}

/** Every step, in run order. Commands mirror the old .github/workflows/ci.yml. */
export function allSteps(
	env: Record<string, string | undefined>,
	workspaces: Workspace[] = testWorkspaces(),
	codegen: Workspace[] = codegenWorkspaces()
): Step[] {
	const heap = heapEnv(env);
	const production = { NODE_ENV: "production", ...heap };
	return [
		{
			// Lockfile and manifests agree; nothing is written (--dry-run).
			cmd: [
				"bun",
				"install",
				"--frozen-lockfile",
				"--dry-run",
				"--ignore-scripts",
			],
			name: "install",
			tier: "light",
			title: "Install check (bun.lock matches every package.json)",
		},
		{
			cmd: ["bun", "run", "env:generate"],
			name: "codegen",
			tier: "server",
			title: "varlock env types (the root postinstall codegen)",
		},
		...codegenSteps(codegen),
		{
			cmd: ["bun", "x", "ultracite", "check"],
			name: "lint",
			tier: "server",
			title: "Ultracite (Biome)",
		},
		{
			cmd: turbo(["run", "check-types"], env),
			env: heap,
			name: "types",
			tier: "server",
			title: "Type check (turbo check-types)",
		},
		{
			cmd: ["bun", "run", "check:hygiene"],
			junit: true,
			name: "hygiene",
			tier: "server",
			title: "Repository hygiene (scripts/hygiene)",
		},
		{
			cmd: ["bun", "test", "scripts/ci"],
			junit: true,
			name: "ci-tests",
			tier: "server",
			title: "This check command's own tests (scripts/ci)",
		},
		{
			cmd: ["bun", "run", "game:test"],
			junit: true,
			name: "game",
			tier: "server",
			title: "Game scripts and plugin pins (scripts/game)",
		},
		{
			cmd: ["bun", "run", "docs:check"],
			name: "docs",
			tier: "server",
			title: "Generated game references are current",
		},
		{
			fn: () => checkQuarantine(readQuarantine(), today()),
			name: "quarantine",
			tier: "server",
			title: `Quarantine list (${QUARANTINE_FILE})`,
		},
		...testSteps(workspaces),
		...LIGHT_BUILDS.map(
			(dir): Step => ({
				cmd: ["bun", "run", "build"],
				cwd: dir,
				env: production,
				name: `build:${dir.split("/").at(-1)}`,
				tier: "light",
				title: `Production build of ${dir}`,
			})
		),
		{
			cmd: ["bun", "run", "audit:deps"],
			name: "audit",
			tier: "full",
			title: "Dependency audit (bun audit + allowlist, network)",
		},
		{
			cmd: turbo(
				[
					"run",
					"build",
					"--filter=server",
					"--filter=desktop",
					"--filter=extension",
				],
				env
			),
			env: production,
			name: "build",
			tier: "full",
			title: "Build server, the desktop UI and the extension",
		},
		{
			cmd: ["bun", "run", "check:bundle"],
			name: "bundle",
			tier: "full",
			title: "Web bundle budget (needs build:web)",
		},
		{
			cmd: ["bun", "run", "--cwd", "apps/extension", "build:firefox"],
			name: "extension-firefox",
			tier: "full",
			title: "Extension Firefox build",
		},
		{
			fn: (stepEnv) => checkManifests(stepEnv),
			name: "manifests",
			tier: "full",
			title: "Extension manifests (Chrome + Firefox)",
		},
		{
			cmd: ["bun", "run", "check:notices"],
			name: "notices",
			tier: "full",
			title: "License notices in the desktop UI and extension builds",
		},
	];
}

function resolveCmd(cmd: string[]): string[] {
	const [head, ...rest] = cmd;
	// The running Bun binary: no PATH or .exe/.cmd shim lookup on Windows.
	return head === "bun" ? [process.execPath, ...rest] : cmd;
}

function junitDir(env: Record<string, string | undefined>): string {
	const kept = env.CI_JUNIT_DIR?.trim();
	if (kept) {
		mkdirSync(kept, { recursive: true });
		return kept;
	}
	return mkdtempSync(join(tmpdir(), "hype-ci-"));
}

function execStep(
	env: Record<string, string | undefined>,
	junit: { cases: TestCase[]; dir: string; entries: QuarantineEntry[] }
): Executor {
	return async (step) => {
		const stepEnv = { ...env, ...step.env };
		if (step.fn) {
			const problems = step.fn(stepEnv);
			for (const problem of problems) {
				console.error(problem);
			}
			return problems.length === 0 ? 0 : 1;
		}
		const report = step.junit
			? join(junit.dir, `${step.name.replace(/[^\w.-]+/gu, "_")}.xml`)
			: null;
		const argv = [
			...(step.cmd ?? []),
			...(report ? ["--reporter=junit", `--reporter-outfile=${report}`] : []),
		];
		console.log(`$ ${argv.join(" ")}${step.cwd ? ` (in ${step.cwd})` : ""}`);
		const child = spawn(resolveCmd(argv), {
			cwd: join(ROOT, step.cwd ?? "."),
			env: stepEnv,
			stderr: "inherit",
			stdin: "ignore",
			stdout: "inherit",
		});
		const exitCode = await child.exited;
		if (!report) {
			return exitCode;
		}
		let cases: TestCase[] = [];
		try {
			cases = parseJunit(readFileSync(report, "utf8"), step.cwd ?? ".");
		} catch {
			console.error(`${step.name}: no JUnit report at ${report}`);
		}
		junit.cases.push(...cases);
		return { exitCode, ...judgeTestStep(exitCode, cases, junit.entries) };
	};
}

function git(args: string[]): string | null {
	const out = spawnSync(["git", ...args], { cwd: ROOT, stderr: "pipe" });
	return out.exitCode === 0 ? out.stdout.toString().trim() : null;
}

async function main(argv: string[]): Promise<number> {
	let options: Options;
	try {
		options = parseArgs(argv);
	} catch (error) {
		console.error(`check: ${(error as Error).message}`);
		return 2;
	}
	const env = withDefaults(process.env);
	let steps: Step[];
	try {
		steps = selectSteps(
			allSteps(env),
			options.profile,
			options.only,
			options.skip
		);
	} catch (error) {
		console.error(`check: ${(error as Error).message}`);
		return 2;
	}
	if (options.list) {
		for (const step of steps) {
			console.log(
				`${step.name.padEnd(22)} ${step.tier.padEnd(7)} ${step.cmd ? `${step.cmd.join(" ")}${step.cwd ? ` (in ${step.cwd})` : ""}` : `(in process) ${step.title}`}`
			);
		}
		return 0;
	}
	if (steps.length === 0) {
		console.error("check: no step selected");
		return 2;
	}

	const context = `ci/${options.profile}`;
	let report: { repo: string; sha: string; token: string | null } | null = null;
	if (options.report) {
		const dirty = git(["status", "--porcelain"]);
		if (dirty === null || dirty !== "") {
			console.error(
				"check --report: the working tree is not clean (commit or remove the changes first): a status must describe a commit, not local edits"
			);
			return 2;
		}
		const sha = git(["rev-parse", "HEAD"]) ?? gitHead() ?? "";
		const repo = resolveRepo(process.env, gitOrigin);
		if (!repo) {
			console.error(
				"check --report: no repository (set GITHUB_REPOSITORY=owner/repo or add a GitHub origin remote)"
			);
			return 2;
		}
		const token = resolveToken(process.env, ghToken);
		if (!(token || options.dryRun)) {
			console.error(
				"check --report: no token (set GITHUB_TOKEN or sign in with `gh auth login`)"
			);
			return 2;
		}
		report = { repo, sha, token };
		try {
			await postStatus(
				{
					context,
					description: `running ${steps.length} steps`,
					repo,
					sha,
					state: "pending",
				},
				{ dryRun: options.dryRun, token }
			);
		} catch (error) {
			console.error((error as Error).message);
			return 1;
		}
	}

	const junit = {
		cases: [] as TestCase[],
		dir: junitDir(env),
		entries: quarantineEntries(readQuarantine()),
	};
	const results = await runSteps(steps, execStep(env, junit), {
		bail: options.bail,
	});
	console.log(slowest(junit.cases));
	console.log(summary(results, options.profile));
	let code = exitCodeOf(results);

	if (report) {
		let status = statusOf(results);
		if (git(["rev-parse", "HEAD"]) !== report.sha) {
			status = {
				description: "HEAD moved during the run; rerun on one commit",
				state: "error",
			};
		}
		try {
			await postStatus(
				{ ...status, context, repo: report.repo, sha: report.sha },
				{ dryRun: options.dryRun, token: report.token }
			);
		} catch (error) {
			console.error((error as Error).message);
			code = code || 1;
		}
	}
	return code;
}

if (import.meta.main) {
	process.exit(await main(process.argv.slice(2)));
}
