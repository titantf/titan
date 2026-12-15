#!/usr/bin/env bun
/**
 * Maintenance mode on the web image's runtime (`bun run test:ops:maintenance`;
 * CI job `ops-smoke`).
 *
 * Builds apps/web like apps/web/Dockerfile (`NEXT_OUTPUT=standalone`,
 * NODE_ENV=production, maintenance OFF at build time), stages what the
 * runtime stage copies (standalone server, static, public, .env.schema, no
 * .env) in an empty directory and starts `node server.js` there:
 *   - MAINTENANCE_MODE=true at runtime: pages 503 (+ Retry-After, the
 *     Titan-branded "titan.tf is closed for maintenance." page), also for
 *     Next's RSC prefetches (`next-router-prefetch: 1`); /api/* 503 JSON
 *     `MAINTENANCE`, and a client IP in MAINTENANCE_ALLOW_IPS passes through;
 *     then the cutover's status file written (no restart): the page and
 *     /maintenance say "titan.tf is importing data.", what that means, the
 *     SGT time and where to follow (Discord, Steam group);
 *   - unset: pages are served normally;
 *   - unset, with the API unreachable (nothing listens at SERVER_URL): the
 *     API-down page with the status file set (a time ahead), then deleted
 *     ("Back soon."), then recovery when the API answers again
 *     (web-api-down-smoke.ts).
 * The switch used to be frozen into the build (varlock's init bundle), so a
 * runtime MAINTENANCE_MODE=true did nothing (docs/ops/cutover.md §1.4).
 *
 *   bun scripts/ops/web-maintenance-smoke.ts [--skip-build] [--keep-build]
 */
import { spawnSync } from "node:child_process";
import {
	cpSync,
	existsSync,
	mkdtempSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { apiDownSmoke } from "./web-api-down-smoke";
import {
	API_PORT,
	check,
	failures,
	get,
	PREFETCH,
	poll,
	startServer,
	stop,
} from "./web-smoke-lib";

const ROOT = resolve(import.meta.dir, "../..");
const WEB = join(ROOT, "apps/web");
const skipBuild = process.argv.includes("--skip-build");
const keepBuild = process.argv.includes("--keep-build") || skipBuild;
const ALLOWED_IP = "203.0.113.7";
const VISITOR_IP = "198.51.100.20";
const DISCORD = 'href="https://discord.gg/VxPwYfXduh"';
const STEAM_GROUP = 'href="https://steamcommunity.com/groups/titantf"';
const IMPORT_LINE = "bringing everything over from the old titan.tf site";
const SGT_BACK = /id="back">Back about \d{2}:\d{2} SGT\.<\/p>/;

/** The page says Titan (mark and name linking home), never the old "hype". */
const titanBranded = (html: string) =>
	html.includes('aria-label="Titan home"') && !html.includes(">hype<");

const buildEnv: NodeJS.ProcessEnv = {
	...process.env,
	NODE_ENV: "production",
	NEXT_OUTPUT: "standalone",
	NEXT_TELEMETRY_DISABLED: "1",
	// Nothing listens there (until the API-down smoke plays the API coming
	// back): proxied /api calls fail, which is fine here.
	SERVER_URL: `http://127.0.0.1:${API_PORT}`,
	NEXT_PUBLIC_APP_URL: "https://hype.example.com",
	NEXT_PUBLIC_DOCS_URL: "https://docs.hype.example.com",
	TRUSTED_PROXY_HOPS: "1",
	MAINTENANCE_MODE: "false",
	MAINTENANCE_ALLOW_IPS: "",
};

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
	const statusDir = mkdtempSync(join(tmpdir(), "titan-status-"));
	const statusFile = join(statusDir, "maintenance.json");
	let server = await startServer(dir, {
		MAINTENANCE_ALLOW_IPS: ALLOWED_IP,
		MAINTENANCE_MODE: "true",
		// Not there yet: the cutover writes it below.
		MAINTENANCE_STATUS_FILE: statusFile,
	});
	try {
		const page = await get("/forum", VISITOR_IP);
		const html = await page.text();
		check(
			page.status === 503 &&
				html.includes("<h1>titan.tf is closed for maintenance.</h1>") &&
				html.includes('id="back">Back soon.</p>') &&
				!html.includes("Under Maintenance") &&
				!html.includes(IMPORT_LINE),
			`GET /forum → ${page.status} (want 503 + "titan.tf is closed for maintenance. Back soon.")`
		);
		check(
			titanBranded(html) &&
				html.includes(DISCORD) &&
				html.includes(STEAM_GROUP),
			"maintenance page: Titan, the Discord and Steam group links"
		);
		check(
			page.headers.get("retry-after") === "600",
			`page Retry-After: ${page.headers.get("retry-after")}`
		);
		// Next's RSC prefetch header must not bypass the switch (it used to
		// skip the proxy and render the live page with 200).
		for (const path of ["/forum", "/"]) {
			const prefetch = await get(path, VISITOR_IP, PREFETCH);
			check(
				prefetch.status === 503,
				`GET ${path} with next-router-prefetch: 1 → ${prefetch.status} (want 503)`
			);
		}
		const api = await get("/api/core/me", VISITOR_IP);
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

		console.log("▸ the cutover writes the status file (importing), no restart");
		const until = new Date(Date.now() + 2 * 3_600_000);
		writeFileSync(
			statusFile,
			JSON.stringify({
				until: until.toISOString().replace(".000Z", "Z"),
				what: "importing data",
			})
		);
		const importing = await poll("/forum", 40, (_res, text) =>
			text.includes("<h1>titan.tf is importing data.</h1>")
		);
		check(
			importing.res.status === 503 &&
				importing.body.includes("<h1>titan.tf is importing data.</h1>") &&
				importing.body.includes(IMPORT_LINE) &&
				SGT_BACK.test(importing.body),
			`after ${importing.waited} s: GET /forum → ${importing.res.status} (want 503 "titan.tf is importing data.", the import line, "Back about HH:MM SGT.")`
		);
		check(
			titanBranded(importing.body) &&
				importing.body.includes(DISCORD) &&
				importing.body.includes(STEAM_GROUP),
			"importing page: Titan, the Discord and Steam group links"
		);
		const shell = await poll("/maintenance", 40, (_res, text) =>
			text.includes("titan.tf is importing data.")
		);
		check(
			shell.res.status === 200 &&
				shell.body.includes("titan.tf is importing data.") &&
				shell.body.includes(IMPORT_LINE) &&
				shell.body.includes(DISCORD) &&
				titanBranded(shell.body),
			`GET /maintenance → ${shell.res.status} (want 200, Titan, "titan.tf is importing data.", the import line, Discord)`
		);
	} finally {
		await stop(server);
		rmSync(statusDir, { force: true, recursive: true });
	}

	console.log("▸ MAINTENANCE_MODE unset");
	server = await startServer(dir, {});
	try {
		const page = await get("/terms", VISITOR_IP);
		check(page.status === 200, `GET /terms → ${page.status} (want 200)`);
		const prefetch = await get("/terms", VISITOR_IP, PREFETCH);
		// Not blocked (Next itself may answer a bare prefetch with a 307 to
		// its cache-busted `?_rsc=` URL).
		check(
			prefetch.status < 400,
			`GET /terms with next-router-prefetch: 1 → ${prefetch.status} (want < 400)`
		);
	} finally {
		await stop(server);
	}
	await apiDownSmoke(dir);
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
