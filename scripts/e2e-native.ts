#!/usr/bin/env bun
/**
 * Runtime probe of the Expo app (apps/native) through its web target: seed a
 * fresh demo database, start the API (dev, with test sessions), build the
 * app's static web export, serve it and run apps/web/e2e/native with
 * Playwright. See apps/web/e2e/native/README.md.
 *
 *   bun run test:e2e:native                     # everything
 *   bun run test:e2e:native -- --grep mutations # extra args → playwright test
 *   bun run test:e2e:native -- --skip-build     # reuse the export
 *   bun run test:e2e:native -- --keep           # keep the database
 *
 * Env (optional): NATIVE_E2E_DATABASE_URL (default mongodb://127.0.0.1:27017/
 * hype_e2e_native?replicaSet=rs0 — dropped and reseeded), NATIVE_E2E_API_PORT
 * (3300), NATIVE_E2E_WEB_PORT (3302), NATIVE_E2E_DIST (export dir; default
 * <tmp>/hype-native-web), E2E_CHROMIUM.
 */
import type { ChildProcess } from "node:child_process";
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = resolve(import.meta.dirname, "..");
const SERVER = join(ROOT, "apps/server");
const WEB = join(ROOT, "apps/web");
const PROBE = join(WEB, "e2e/native");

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

const apiPort = Number(process.env.NATIVE_E2E_API_PORT ?? 3300);
const webPort = Number(process.env.NATIVE_E2E_WEB_PORT ?? 3302);
const apiUrl = `http://localhost:${apiPort}`;
const appOrigin = `http://localhost:${webPort}`;
/** Site origin (Steam sign-in, /assets). Not served: images 404 harmlessly. */
const siteOrigin = "http://localhost:3301";
const databaseUrl =
	process.env.NATIVE_E2E_DATABASE_URL ??
	"mongodb://127.0.0.1:27017/hype_e2e_native?replicaSet=rs0";
const dist = process.env.NATIVE_E2E_DIST ?? join(tmpdir(), "hype-native-web");

/** One environment for every process (seed, API, build, Playwright, sessions). */
const env: Record<string, string> = {
	...(process.env as Record<string, string>),
	BETTER_AUTH_SECRET: "native-e2e-only-secret-0123456789abcdefghij",
	BETTER_AUTH_URL: siteOrigin,
	CORS_ORIGIN: siteOrigin,
	DATABASE_URL: databaseUrl,
	EXPO_PUBLIC_SERVER_URL: apiUrl,
	EXPO_PUBLIC_SITE_URL: siteOrigin,
	HYPE_TEST_SESSIONS: "true",
	JOBS_ENABLED: "false",
	NATIVE_API_URL: apiUrl,
	NATIVE_WEB_URL: appOrigin,
	NODE_ENV: "development",
	POLAR_SERVER: "sandbox",
	PORT: String(apiPort),
	POLAR_SUCCESS_URL: `${siteOrigin}/success?checkout_id={CHECKOUT_ID}`,
	PUSH_ENABLED: "false",
	TRUSTED_ORIGINS: `${apiUrl},${appOrigin}`,
};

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
		process.exit(130);
	});
}

function run(
	label: string,
	cmd: string[],
	cwd: string,
	extra: Record<string, string> = {}
): Promise<void> {
	console.log(`\n▸ ${label}: ${cmd.join(" ")}`);
	const [bin = "bun", ...rest] = cmd;
	const child = spawn(bin, rest, {
		cwd,
		env: { ...env, ...extra },
		stdio: ["ignore", "inherit", "inherit"],
	});
	return new Promise((resolveRun, reject) => {
		child.on("exit", (code) =>
			code === 0
				? resolveRun()
				: reject(new Error(`${label} failed (exit ${code})`))
		);
	});
}

function start(label: string, cmd: string[], cwd: string) {
	console.log(`\n▸ start ${label}: ${cmd.join(" ")}`);
	const [bin = "bun", ...rest] = cmd;
	const child = spawn(bin, rest, {
		cwd,
		env,
		stdio: ["ignore", "inherit", "inherit"],
	});
	children.push(child);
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

let exitCode = 0;
try {
	if (!skipBuild) {
		// The export loads metro.config.js like every platform build does.
		await run(
			"build native web",
			["bash", join(PROBE, "build.sh"), dist],
			ROOT
		);
	}
	await run(
		"seed demo data",
		["bun", "scripts/seed-demo.ts", "--reset", "--yes"],
		ROOT
	);
	start("api", ["bun", "src/index.ts"], SERVER);
	await waitFor(`${apiUrl}/`, "api");
	start(
		"native web",
		["bun", join(PROBE, "serve.ts"), dist, String(webPort)],
		ROOT
	);
	await waitFor(`${appOrigin}/`, "native web");
	await run(
		"playwright",
		[
			"bun",
			"x",
			"playwright",
			"test",
			"-c",
			"e2e/native/playwright.config.ts",
			...argv,
		],
		WEB
	);
} catch (error) {
	console.error(`✗ ${(error as Error).message}`);
	exitCode = 1;
} finally {
	stopAll();
	if (!keep) {
		await run(
			"drop native e2e database",
			[
				"bun",
				"-e",
				'const { MongoClient } = require("mongodb"); const c = new MongoClient(process.env.DATABASE_URL); await c.connect(); await c.db().dropDatabase(); await c.close();',
			],
			SERVER
		).catch((error: unknown) => console.error((error as Error).message));
		if (!skipBuild) {
			rmSync(dist, { force: true, recursive: true });
		}
	}
}
process.exit(exitCode);
