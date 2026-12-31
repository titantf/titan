#!/usr/bin/env bun
/**
 * Docs site runtime checks: build apps/fumadocs, serve it with `next start`
 * and run the Playwright suite in apps/web/e2e/docs (every page in light and
 * dark: console, failed requests, axe; favicon/robots/sitemap; links and
 * anchors; search ranking; Markdown exports), then stop the server.
 *
 *   bun run test:e2e:docs                     # build + serve + test
 *   bun run test:e2e:docs -- --skip-build     # reuse apps/fumadocs/.next
 *   bun run test:e2e:docs -- --project docs-light   # extra args → playwright test
 *
 * Env (optional): DOCS_E2E_PORT (4105), DOCS_E2E_SITE_URL (main-site origin
 * baked into the build, default https://titan.example), E2E_CHROMIUM.
 * Needs no database. After a run: `rm -rf apps/fumadocs/.next`.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = resolve(import.meta.dirname, "..");
const DOCS = join(ROOT, "apps/fumadocs");
const WEB = join(ROOT, "apps/web");

const argv = process.argv.slice(2);
const skipIndex = argv.indexOf("--skip-build");
const skipBuild = skipIndex !== -1;
if (skipBuild) {
	argv.splice(skipIndex, 1);
}

const port = Number(process.env.DOCS_E2E_PORT ?? 4105);
const origin = `http://localhost:${port}`;
const siteUrl = process.env.DOCS_E2E_SITE_URL ?? "https://titan.example";

const env = {
	...process.env,
	DOCS_E2E_BASE_URL: origin,
	DOCS_E2E_SITE_URL: siteUrl,
	NEXT_PUBLIC_DOCS_URL: origin,
	NEXT_PUBLIC_SITE_URL: siteUrl,
	NEXT_SKIP_TYPECHECK: "1", // the types jobs of ci.yml check the same code
	NEXT_TELEMETRY_DISABLED: "1",
};

let server: ChildProcess | null = null;
function stop() {
	if (server && server.exitCode === null && !server.killed) {
		server.kill("SIGTERM");
	}
}
for (const signal of ["SIGINT", "SIGTERM"] as const) {
	process.on(signal, () => {
		stop();
		process.exit(130);
	});
}

function run(label: string, cmd: string[], cwd: string): Promise<void> {
	console.log(`\n▸ ${label}: ${cmd.join(" ")}`);
	const [bin = "bun", ...rest] = cmd;
	const child = spawn(bin, rest, { cwd, env, stdio: "inherit" });
	return new Promise((resolveRun, reject) => {
		child.on("exit", (code) =>
			code === 0
				? resolveRun()
				: reject(new Error(`${label} failed (exit ${code})`))
		);
	});
}

async function waitFor(url: string, timeoutMs = 60_000) {
	const until = Date.now() + timeoutMs;
	while (Date.now() < until) {
		try {
			if ((await fetch(url)).status < 500) {
				return;
			}
		} catch {
			// not up yet
		}
		await sleep(500);
	}
	throw new Error(`docs did not come up at ${url}`);
}

try {
	if (!skipBuild) {
		await run("build docs", ["bun", "run", "build"], DOCS);
	}
	console.log(`\n▸ start docs on ${origin}`);
	// The next binary itself (not a `bun x` wrapper), so stop() ends it. With the
	// heap the live container leaves it (768 MB): the links test opens every
	// reference page for the first time, a few at a time (#5974).
	server = spawn(
		join(DOCS, "node_modules/.bin/next"),
		["start", "--port", String(port)],
		{
			cwd: DOCS,
			env: { ...env, NODE_OPTIONS: "--max-old-space-size=432" },
			stdio: ["ignore", "inherit", "inherit"],
		}
	);
	await waitFor(origin);
	await run(
		"playwright",
		[
			"bun",
			"x",
			"playwright",
			"test",
			"-c",
			"e2e/docs/playwright.config.ts",
			...argv,
		],
		WEB
	);
} catch (error) {
	console.error((error as Error).message);
	process.exitCode = 1;
} finally {
	stop();
}
