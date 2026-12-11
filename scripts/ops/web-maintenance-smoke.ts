#!/usr/bin/env bun
/**
 * Maintenance mode on the web image's runtime (`bun run test:ops:maintenance`;
 * CI job `ops-smoke`).
 *
 * Builds apps/web like apps/web/Dockerfile (`NEXT_OUTPUT=standalone`,
 * NODE_ENV=production, maintenance OFF at build time), stages what the
 * runtime stage copies (standalone server, static, public, .env.schema — no
 * .env) in an empty directory and starts `node server.js` there:
 *   - MAINTENANCE_MODE=true at runtime: pages 503 (+ Retry-After, the
 *     /maintenance screen) — also for Next's RSC prefetches
 *     (`next-router-prefetch: 1`) —, /api/* 503 JSON `MAINTENANCE`, and a
 *     client IP in MAINTENANCE_ALLOW_IPS passes through;
 *   - unset: pages are served normally.
 * The switch used to be frozen into the build (varlock's init bundle), so a
 * runtime MAINTENANCE_MODE=true did nothing (docs/ops/cutover.md §1.4).
 *
 *   bun scripts/ops/web-maintenance-smoke.ts [--skip-build] [--keep-build]
 */
import type { ChildProcess } from "node:child_process";
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sleep } from "bun";

const ROOT = resolve(import.meta.dir, "../..");
const WEB = join(ROOT, "apps/web");
const skipBuild = process.argv.includes("--skip-build");
const keepBuild = process.argv.includes("--keep-build") || skipBuild;
const port = 3600 + Math.floor(Math.random() * 300);
const base = `http://127.0.0.1:${port}`;
const ALLOWED_IP = "203.0.113.7";

const buildEnv: NodeJS.ProcessEnv = {
	...process.env,
	NODE_ENV: "production",
	NEXT_OUTPUT: "standalone",
	NEXT_TELEMETRY_DISABLED: "1",
	// Nothing listens there: proxied /api calls fail, which is fine here.
	SERVER_URL: "http://127.0.0.1:9",
	NEXT_PUBLIC_APP_URL: "https://hype.example.com",
	NEXT_PUBLIC_DOCS_URL: "https://docs.hype.example.com",
	TRUSTED_PROXY_HOPS: "1",
	MAINTENANCE_MODE: "false",
	MAINTENANCE_ALLOW_IPS: "",
};

const failures: string[] = [];
function check(ok: boolean, message: string) {
	console.log(`${ok ? "  ✓" : "  ✗"} ${message}`);
	if (!ok) {
		failures.push(message);
	}
}

async function startServer(dir: string, extra: NodeJS.ProcessEnv) {
	const child = spawn("node", ["server.js"], {
		cwd: dir,
		env: {
			PATH: process.env.PATH,
			HOME: process.env.HOME,
			NODE_ENV: "production",
			HOSTNAME: "127.0.0.1",
			PORT: String(port),
			...extra,
		},
		stdio: ["ignore", "inherit", "inherit"],
	});
	for (let i = 0; i < 120 && child.exitCode === null; i += 1) {
		const res = await fetch(`${base}/healthz`).catch(() => null);
		if (res) {
			return child;
		}
		await sleep(500);
	}
	child.kill("SIGTERM");
	throw new Error("the standalone web server did not start");
}

async function stop(child: ChildProcess) {
	const done = new Promise((r) => child.once("exit", r));
	child.kill("SIGTERM");
	await done;
}

const get = (path: string, ip?: string, extra: Record<string, string> = {}) =>
	fetch(`${base}${path}`, {
		headers: { ...(ip ? { "X-Forwarded-For": ip } : {}), ...extra },
		redirect: "manual",
	});

/** Headers of Next's own RSC prefetch of a route. */
const PREFETCH = { "next-router-prefetch": "1", rsc: "1" };

const work = mkdtempSync(join(tmpdir(), "hype-web-standalone-"));
let exitCode = 0;
try {
	if (!skipBuild) {
		console.log("▸ next build (standalone, maintenance off at build time)");
		const out = spawnSync("bun", ["run", "build"], {
			cwd: WEB,
			env: buildEnv,
			stdio: "inherit",
		});
		if (out.status !== 0) {
			throw new Error(`next build exited ${out.status}`);
		}
	}
	const standalone = join(WEB, ".next/standalone");
	if (!existsSync(join(standalone, "apps/web/server.js"))) {
		throw new Error("no standalone build (run without --skip-build)");
	}
	console.log(`▸ stage the runtime image layout in ${work}`);
	cpSync(standalone, work, { recursive: true });
	rmSync(join(work, "apps/web/.env"), { force: true });
	cpSync(join(WEB, ".next/static"), join(work, "apps/web/.next/static"), {
		recursive: true,
	});
	cpSync(join(WEB, "public"), join(work, "apps/web/public"), {
		recursive: true,
	});
	cpSync(join(WEB, ".env.schema"), join(work, "apps/web/.env.schema"));
	const dir = join(work, "apps/web");

	console.log("▸ MAINTENANCE_MODE=true at runtime");
	let server = await startServer(dir, {
		MAINTENANCE_ALLOW_IPS: ALLOWED_IP,
		MAINTENANCE_MODE: "true",
	});
	try {
		const page = await get("/forum", "198.51.100.20");
		const html = await page.text();
		check(
			page.status === 503 && html.includes("Under Maintenance"),
			`GET /forum → ${page.status} (want 503 + the maintenance page)`
		);
		check(
			page.headers.get("retry-after") === "600",
			`page Retry-After: ${page.headers.get("retry-after")}`
		);
		// Next's RSC prefetch header must not bypass the switch (it used to
		// skip the proxy and render the live page with 200).
		for (const path of ["/forum", "/"]) {
			const prefetch = await get(path, "198.51.100.20", PREFETCH);
			check(
				prefetch.status === 503,
				`GET ${path} with next-router-prefetch: 1 → ${prefetch.status} (want 503)`
			);
		}
		const api = await get("/api/core/me", "198.51.100.20");
		const body = (await api.json().catch(() => null)) as {
			error?: { code?: string };
		} | null;
		check(
			api.status === 503 && body?.error?.code === "MAINTENANCE",
			`GET /api/core/me → ${api.status} ${body?.error?.code ?? ""} (want 503 MAINTENANCE)`
		);
		const allowed = await get("/api/core/me", ALLOWED_IP);
		check(
			allowed.status !== 503,
			`allow-listed ${ALLOWED_IP}: /api/core/me → ${allowed.status} (not 503)`
		);
		const allowedPage = await get("/terms", ALLOWED_IP);
		check(
			allowedPage.status !== 503,
			`allow-listed ${ALLOWED_IP}: /terms → ${allowedPage.status} (not 503)`
		);
	} finally {
		await stop(server);
	}

	console.log("▸ MAINTENANCE_MODE unset");
	server = await startServer(dir, {});
	try {
		const page = await get("/terms", "198.51.100.20");
		check(page.status === 200, `GET /terms → ${page.status} (want 200)`);
		const prefetch = await get("/terms", "198.51.100.20", PREFETCH);
		// Not blocked (Next itself may answer a bare prefetch with a 307 to
		// its cache-busted `?_rsc=` URL).
		check(
			prefetch.status < 400,
			`GET /terms with next-router-prefetch: 1 → ${prefetch.status} (want < 400)`
		);
	} finally {
		await stop(server);
	}
	if (failures.length > 0) {
		throw new Error(`${failures.length} check(s) failed`);
	}
	console.log("\n✓ maintenance mode follows the runtime environment");
} catch (error) {
	console.error(`\n✗ ${(error as Error).message}`);
	exitCode = 1;
} finally {
	rmSync(work, { recursive: true, force: true });
	if (!keepBuild) {
		rmSync(join(WEB, ".next"), { recursive: true, force: true });
	}
}
process.exit(exitCode);
