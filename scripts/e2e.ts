#!/usr/bin/env bun
import { type ChildProcess, spawn } from "node:child_process";
/**
 * End-to-end run: build server + web, seed a fresh demo database, start the
 * API (production bundle), the demo heartbeat loop and `next start`, run
 * Playwright (apps/web/e2e), merge the crawl records and stop everything.
 *
 *   bun run test:e2e                         # everything (crawl + flows)
 *   bun run test:e2e -- --project flows      # extra args go to `playwright test`
 *   bun run test:e2e -- --skip-build         # reuse dist/ and .next/
 *   bun run test:e2e -- --keep               # keep the DB afterwards
 *   bun run test:e2e -- --skip-build --serve # just seed + serve (debug with
 *                                            # `bunx playwright test` in apps/web)
 *   E2E_ROUTES='^/forum' bun run test:e2e -- --grep crawl
 *
 * Env (all optional): E2E_DATABASE_URL (default mongodb://127.0.0.1:27017/
 * hype_e2e?replicaSet=rs0 — dropped and reseeded), E2E_SERVER_PORT (3100),
 * E2E_WEB_PORT (3101), E2E_ASSETS_DIR (legacy assets folder served at
 * /assets; defaults to /home/user/Website/assets when present), E2E_WORKERS,
 * E2E_RESULTS_OUT (merged crawl JSON; default apps/web/e2e/.results/crawl-results.json).
 *
 * The API's stdout (its production wide events) is also written to
 * apps/web/e2e/.logs/api-events.jsonl and audited by scripts/log-audit.ts
 * after Playwright: PII that survived redaction fails the run.
 */
import { createHash } from "node:crypto";
import {
	appendFileSync,
	createWriteStream,
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
} from "node:fs";
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import {
	type CrawlVisit,
	findingLines,
	groupFindings,
} from "../apps/web/e2e/findings";
import { runPasses } from "./e2e-passes";
import { pushEnv } from "./e2e-push";
import { auditFailures, auditLines } from "./log-audit";

const ROOT = resolve(import.meta.dirname, "..");
const SERVER = join(ROOT, "apps/server");
const WEB = join(ROOT, "apps/web");
const E2E = join(WEB, "e2e");

const argv = process.argv.slice(2);
const flag = (name: string) => {
	const i = argv.indexOf(name);
	if (i === -1) {
		return false;
	}
	argv.splice(i, 1);
	return true;
};
const skipBuild = flag("--skip-build");
const keep = flag("--keep");
const skipSeed = flag("--skip-seed");
const serveOnly = flag("--serve");
const mergeOnly = flag("--merge-only");

const serverPort = Number(process.env.E2E_SERVER_PORT ?? 3100);
const webPort = Number(process.env.E2E_WEB_PORT ?? 3101);
const webOrigin = `http://localhost:${webPort}`;
const serverUrl = `http://localhost:${serverPort}`;
// The address visitors type, when a proxy stands before the site
// (scripts/release/android/stage.sh).
const siteOrigin = process.env.E2E_SITE_ORIGIN ?? webOrigin;
const databaseUrl =
	process.env.E2E_DATABASE_URL ??
	"mongodb://127.0.0.1:27017/hype_e2e?replicaSet=rs0";
const assetsDir =
	process.env.E2E_ASSETS_DIR ??
	(existsSync("/home/user/Website/assets") ? "/home/user/Website/assets" : "");
const seedIds = join(E2E, ".auth", "seed-ids.json");
const resultsDir = join(E2E, ".results");
const apiEventsFile = join(E2E, ".logs", "api-events.jsonl");
const resultsOut =
	process.env.E2E_RESULTS_OUT ?? join(resultsDir, "crawl-results.json");

/** Demo trade-bot credentials (the heartbeat loop signs bot heartbeats). */
const botToken = "e2e-trade-bot-token-0123456789abcdef";

/**
 * Not a real key. Long on purpose: the API refuses an answer that contains a
 * secret, and a short one turns up by chance in a random link.
 */
const mailKey = "e2e-only-mail-key-0123456789abcdefghijklmnop";

/** One environment for every process (seed, API, web, Playwright, sessions). */
const env: Record<string, string> = {
	...(process.env as Record<string, string>),
	BETTER_AUTH_SECRET:
		process.env.E2E_AUTH_SECRET ?? "e2e-only-secret-0123456789abcdefghijklmnop",
	BETTER_AUTH_URL: siteOrigin,
	CORS_ORIGIN: siteOrigin,
	DATABASE_URL: databaseUrl,
	E2E_API_EVENTS: apiEventsFile,
	E2E_BASE_URL: webOrigin,
	E2E_SEED_IDS: seedIds,
	// The API runs NODE_ENV=production on plain http://localhost (no TLS edge
	// setting X-Forwarded-Proto): let the Game API's staff and plugin routes
	// answer instead of 403 HTTPS_REQUIRED.
	GAME_API_ALLOW_HTTP: "true",
	HYPE_TEST_SESSIONS: "true",
	JOBS_ENABLED: "false",
	NEXT_PUBLIC_APP_URL: siteOrigin,
	// Not the caller's NODE_ENV (CI exports test): under test the server's
	// services.ts empties its database on import, so the seed would refuse
	// hype_e2e (not a hype_test_* name) and the heartbeats would wipe the
	// seeded data (#1314). The API and `next start` still pin production.
	NODE_ENV: "development",
	POLAR_SUCCESS_URL: `${siteOrigin}/success?checkout_id={CHECKOUT_ID}`,
	PUSH_ENABLED: "false",
	SERVER_URL: serverUrl,
	TRADEBOT_API_TOKEN_SHA256: createHash("sha256")
		.update(botToken)
		.digest("hex"),
	TRADEBOT_BOT_STEAMID: "76561198000000001",
	TRADEBOT_ENABLED: "true",
	TRADEBOT_HMAC_SECRET: "e2e-tradebot-hmac-secret-0123456789",
	TRADEBOT_TRADE_URL:
		"https://steamcommunity.com/tradeoffer/new/?partner=39734273&token=e2eDemo",
	TRUSTED_ORIGINS: serverUrl,
	// No edge proxy in front of `next start`: production requires it explicitly.
	TRUSTED_PROXY_HOPS: "1",
	...(assetsDir ? { ASSETS_DIR: assetsDir } : {}),
	// Staff setup asks for a code by email (#484). Nothing listens there: the
	// mail stays in the outbox, where the walk reads the code.
	...(process.env.E2E_TWO_STEP === "1"
		? {
				EMAIL_FROM: "Titan <no-reply@mail.example>",
				USESEND_API_KEY: mailKey,
				USESEND_URL: "http://127.0.0.1:9",
			}
		: {}),
	// The card walk (#1566) reads the receipt: polar.spec.ts listens there.
	...(process.env.E2E_POLAR === "1"
		? {
				EMAIL_FROM: "Titan <no-reply@mail.example>",
				USESEND_API_KEY: mailKey,
				USESEND_URL: "http://127.0.0.1:3199",
			}
		: {}),
	// Saving TF2 items needs the game's item list (#2031), which this site does
	// not have: the live site's, the same one the walks give the page.
	...(process.env.E2E_DESIGN_PROOF === "1"
		? { TF2_CATALOG_URL: "https://titan.tf/assets/tf" }
		: {}),
	// Settings > Connections offers both accounts, as on the live site. Nothing
	// signs in with these.
	DISCORD_CLIENT_ID: "e2e-discord",
	DISCORD_CLIENT_SECRET: "e2e-discord-secret",
	GITHUB_CLIENT_ID: "e2e-github",
	GITHUB_CLIENT_SECRET: "e2e-github-secret",
	// Real browser notifications (#1532), for push-proof.yml.
	...(process.env.E2E_PUSH === "1" ? await pushEnv() : {}),
};

/**
 * The seed and the heartbeats run as development, which the server refuses
 * under an https address: they always use the copy's own one.
 */
const seedEnv = { BETTER_AUTH_URL: webOrigin, CORS_ORIGIN: webOrigin };

const children: ChildProcess[] = [];
function stopAll() {
	for (const child of children) {
		if (child.exitCode === null && !child.killed) {
			child.kill("SIGTERM");
		}
	}
}
for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.on(signal, () => {
		stopAll();
		// A run cut off by its time limit still reports what it found.
		reportOnce()
			.catch((error: unknown) => console.error((error as Error).message))
			.finally(() => process.exit(130));
	});
}

function launch(
	cmd: string[],
	cwd: string,
	extra: Record<string, string>,
	stdin: "inherit" | "ignore",
	stdoutFile?: string
) {
	const [bin = "bun", ...rest] = cmd;
	const child = spawn(bin, rest, {
		cwd,
		env: { ...env, ...extra },
		stdio: [stdin, stdoutFile ? "pipe" : "inherit", "inherit"],
	});
	if (stdoutFile && child.stdout) {
		// Tee: the console still shows the output, the file keeps it for audits.
		mkdirSync(join(stdoutFile, ".."), { recursive: true });
		const file = createWriteStream(stdoutFile);
		child.stdout.on("data", (chunk: Buffer) => {
			process.stdout.write(chunk);
			file.write(chunk);
		});
		child.stdout.on("end", () => file.end());
	}
	return child;
}

/** Audit the API's wide events from this run; returns false on findings. */
function auditApiEvents(): boolean {
	if (!existsSync(apiEventsFile)) {
		return true;
	}
	const report = auditLines(readFileSync(apiEventsFile, "utf8").split("\n"));
	const failures = auditFailures(report);
	console.log(
		`\nLog audit: ${report.events} API events, ${Object.keys(report.bareMutations).length} mutation routes without context${failures.length ? `, FINDINGS: ${failures.join(", ")} ${JSON.stringify(report.piiSamples)}` : ""}`
	);
	return failures.length === 0;
}

function run(
	label: string,
	cmd: string[],
	cwd: string,
	extra: Record<string, string> = {}
): Promise<void> {
	console.log(`\n▸ ${label}: ${cmd.join(" ")}`);
	const child = launch(cmd, cwd, extra, "inherit");
	return new Promise((resolveRun, reject) => {
		child.on("exit", (code) =>
			code === 0
				? resolveRun()
				: reject(new Error(`${label} failed (exit ${code})`))
		);
	});
}

function start(
	label: string,
	cmd: string[],
	cwd: string,
	extra: Record<string, string> = {},
	stdoutFile?: string
) {
	console.log(`\n▸ start ${label}: ${cmd.join(" ")}`);
	const child = launch(cmd, cwd, extra, "ignore", stdoutFile);
	children.push(child);
	return child;
}

async function waitFor(url: string, label: string, timeoutMs = 120_000) {
	const until = Date.now() + timeoutMs;
	while (Date.now() < until) {
		try {
			const res = await fetch(url);
			if (res.status < 500) {
				console.log(`✓ ${label} is up (${url})`);
				return;
			}
		} catch {
			// not yet
		}
		await sleep(1000);
	}
	throw new Error(`${label} did not come up at ${url}`);
}

/** Print the crawl's findings by cause, in the log and on the CI run's page. */
function printFindings(visits: readonly CrawlVisit[]) {
	const lines = findingLines(groupFindings(visits));
	if (lines.length === 0) {
		return;
	}
	console.log(`\nCrawl findings by cause (${lines.length}):`);
	for (const line of lines) {
		console.log(`  ${line}`);
	}
	const page = process.env.GITHUB_STEP_SUMMARY;
	if (page) {
		appendFileSync(
			page,
			`### Crawl findings by cause\n\n\`\`\`text\n${lines.join("\n")}\n\`\`\`\n`
		);
	}
}

/** Merge per-worker NDJSON crawl records into one JSON report. */
async function mergeResults() {
	if (!existsSync(resultsDir)) {
		return;
	}
	const visits = readdirSync(resultsDir)
		.filter((f) => f.endsWith(".ndjson"))
		.flatMap((f) =>
			readFileSync(join(resultsDir, f), "utf8")
				.split("\n")
				.filter(Boolean)
				.map((line) => JSON.parse(line) as Record<string, unknown>)
		)
		.sort((a, b) =>
			`${a.pattern}|${a.role}|${a.theme}|${a.viewport}`.localeCompare(
				`${b.pattern}|${b.role}|${b.theme}|${b.viewport}`
			)
		);
	// Re-derive the expected outcome from the current manifest, so access
	// rules fixed after a run apply to its records too.
	const { buildManifest, EXPECTED, loadSeedIds } = await import(
		"../apps/web/e2e/routes"
	);
	const access = new Map(
		existsSync(seedIds)
			? buildManifest(loadSeedIds()).map((r) => [r.pattern, r.access])
			: []
	);
	for (const v of visits) {
		const a = access.get(v.pattern as string);
		if (a) {
			const expected = EXPECTED[a][v.role as "user"];
			v.access = a;
			v.expectedOutcomes = expected;
			v.statusOk =
				(v.status as number) > 0 &&
				(v.status as number) < 500 &&
				expected.includes(v.outcome as "ok");
		}
	}
	if (visits.length === 0) {
		return;
	}
	const count = (pred: (v: Record<string, unknown>) => boolean) =>
		visits.filter(pred).length;
	const len = (v: unknown) => (Array.isArray(v) ? v.length : 0);
	const unexpectedRequests = (v: Record<string, unknown>) =>
		(v.requests as { expected: boolean }[]).filter((r) => !r.expected).length;
	const summary = {
		axeViolations: count((v) => len(v.axe) > 0),
		badStatus: count((v) => v.statusOk === false),
		consoleErrors: count(
			(v) =>
				(v.consoleErrors as { expected: boolean }[]).filter((e) => !e.expected)
					.length > 0
		),
		failedRequests: count((v) => unexpectedRequests(v) > 0),
		errorBoundary: count((v) => v.outcome === "error"),
		hydration: count((v) => len(v.hydration) > 0),
		overflow: count((v) => v.overflow !== null),
		serverRender: count((v) => len(v.serverRender) > 0),
		softNotFound: count((v) => v.softNotFound === true),
		visits: visits.length,
	};
	const report = {
		generatedAt: new Date().toISOString(),
		summary,
		visits,
	};
	await writeFile(resultsOut, `${JSON.stringify(report, null, 1)}\n`);
	console.log(`\nCrawl: ${JSON.stringify(summary)}\n→ ${resultsOut}`);
	printFindings(visits as unknown as CrawlVisit[]);
}

let reporting: Promise<void> | undefined;
/** The report of this run, written once (at its end or when it is stopped). */
function reportOnce(): Promise<void> {
	reporting ??= mergeResults();
	return reporting;
}

if (mergeOnly) {
	await mergeResults();
	process.exit(0);
}

let exitCode = 0;
try {
	if (!skipBuild) {
		await run("build server", ["bun", "run", "build"], SERVER);
		// `next build` must see production even when the caller exports
		// another NODE_ENV (the seed and the sessions run as development).
		// The types jobs of ci.yml check the same code; here it took 3 to 6
		// minutes of every run (#2133).
		await run("build web", ["bun", "run", "build"], WEB, {
			NEXT_SKIP_TYPECHECK: "1",
			NODE_ENV: "production",
		});
	}
	if (!skipSeed) {
		// e2e/.auth is gitignored: a fresh checkout has no directory for the ids.
		mkdirSync(join(E2E, ".auth"), { recursive: true });
		await run(
			"seed demo data",
			["bun", "scripts/seed-demo.ts", "--reset", "--yes", "--ids-out", seedIds],
			ROOT,
			seedEnv
		);
	}
	rmSync(apiEventsFile, { force: true });
	start(
		"api",
		["bun", "dist/index.mjs"],
		SERVER,
		{
			NODE_ENV: "production",
			PORT: String(serverPort),
		},
		apiEventsFile
	);
	await waitFor(`${serverUrl}/`, "api");
	start(
		"heartbeats",
		["bun", "scripts/seed-demo.ts", "--heartbeat", "--bot-token", botToken],
		ROOT,
		seedEnv
	);
	// Same keep-alive as production (`bun run start`): with Node's 5 s default
	// a reused idle socket races the server closing it (ECONNRESET in flows).
	start(
		"web",
		[
			"bun",
			"x",
			"next",
			"start",
			"--port",
			String(webPort),
			"--keepAliveTimeout",
			"130000",
		],
		WEB,
		{
			NODE_ENV: "production",
		}
	);
	await waitFor(`${webOrigin}/terms`, "web");
	if (serveOnly) {
		console.log(
			`\nServing ${webOrigin} (API ${serverUrl}, DB ${databaseUrl}). Ctrl+C to stop.`
		);
		await new Promise(() => undefined);
	}
	rmSync(resultsDir, { force: true, recursive: true });
	rmSync(join(E2E, "__screenshots__"), { force: true, recursive: true });
	await runPasses(argv, (label, args) =>
		run(label, ["bun", "x", "playwright", "test", ...args], WEB)
	);
	// The signed-out, read-only smoke the cutover runs against production
	// (no seed, no sessions): keep it working against a real build.
	await run(
		"prod smoke",
		["bun", "e2e/prod-smoke.ts", "--base", webOrigin],
		WEB
	);
} catch (error) {
	console.error(`✗ ${(error as Error).message}`);
	exitCode = 1;
} finally {
	stopAll();
	await reportOnce();
	// Let the API flush its last events before the audit.
	await sleep(500);
	if (!auditApiEvents()) {
		exitCode = 1;
	}
	if (!keep) {
		// Drop the e2e database (mongodb is a dependency of apps/server).
		await run(
			"drop e2e database",
			[
				"bun",
				"-e",
				'const { MongoClient } = require("mongodb"); const c = new MongoClient(process.env.DATABASE_URL); await c.connect(); await c.db().dropDatabase(); await c.close();',
			],
			SERVER
		).catch((error: unknown) => console.error((error as Error).message));
	}
}
process.exit(exitCode);
