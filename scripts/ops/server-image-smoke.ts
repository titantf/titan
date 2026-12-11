#!/usr/bin/env bun
/**
 * Runtime check of the API image layout without Docker
 * (`bun run test:ops:image`; CI job `ops-smoke`; the `docker-images` job runs
 * the real images).
 *
 * Copies exactly what apps/server/Dockerfile's runtime stage ships —
 * package.json, .env.schema and dist/ (node_modules linked from the repo) —
 * into an empty directory with no src/ and no .env, makes it read-only, and
 * runs the two image commands there with NODE_ENV=production:
 *   1. `bun dist/sync-indexes.mjs` (the compose one-shot) must exit 0;
 *   2. `bun dist/index.mjs` must answer /readyz 200 and drain on SIGTERM.
 * Afterwards nothing may have been written next to dist/ (varlock's
 * generateTsTypes auto-run used to recreate src/env.ts at boot, which fails
 * with EACCES/EROFS in the non-root, read_only container).
 *
 *   bun scripts/ops/server-image-smoke.ts [--skip-build]
 * Env: OPS_SMOKE_DATABASE_URL (default hype_test_ops_image on 127.0.0.1;
 * the database is dropped afterwards).
 */
import { spawn, spawnSync } from "node:child_process";
import {
	chmodSync,
	cpSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	rmSync,
	symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { sleep } from "bun";

const ROOT = resolve(import.meta.dir, "../..");
const SERVER = join(ROOT, "apps/server");
const skipBuild = process.argv.includes("--skip-build");
const databaseUrl =
	process.env.OPS_SMOKE_DATABASE_URL ??
	"mongodb://127.0.0.1:27017/hype_test_ops_image?replicaSet=rs0";
const port = 3190 + Math.floor(Math.random() * 400);

function step(label: string) {
	console.log(`\n▸ ${label}`);
}

function sh(cmd: string[], cwd: string, env: NodeJS.ProcessEnv = process.env) {
	const [bin = "bun", ...args] = cmd;
	const out = spawnSync(bin, args, { cwd, env, stdio: "inherit" });
	if (out.status !== 0) {
		throw new Error(`${cmd.join(" ")} exited ${out.status}`);
	}
}

// The image's environment: only what compose passes, nothing from the
// developer's shell (PATH/HOME so bun runs).
const imageEnv: NodeJS.ProcessEnv = {
	PATH: process.env.PATH,
	HOME: process.env.HOME,
	NODE_ENV: "production",
	HOST: "127.0.0.1",
	PORT: String(port),
	DATABASE_URL: databaseUrl,
	BETTER_AUTH_SECRET: "ops-smoke-secret-0123456789abcdefghijklmnop",
	BETTER_AUTH_URL: "http://localhost:3001",
	CORS_ORIGIN: "http://localhost:3001",
	POLAR_SUCCESS_URL: "http://localhost:3001/success?checkout_id={CHECKOUT_ID}",
	CLIENT_IP_HEADER: "x-real-ip",
	JOBS_ENABLED: "true",
	GAME_REV_WATCHER: "true",
	PUSH_ENABLED: "false",
};

const work = mkdtempSync(join(tmpdir(), "hype-server-image-"));
const app = join(work, "app/apps/server");
let exitCode = 0;
try {
	if (!skipBuild) {
		step("build apps/server (tsdown)");
		sh(["bun", "run", "build"], SERVER);
	}

	step(`stage the runtime layout in ${app}`);
	mkdirSync(app, { recursive: true });
	cpSync(join(SERVER, "package.json"), join(app, "package.json"));
	cpSync(join(SERVER, ".env.schema"), join(app, ".env.schema"));
	cpSync(join(SERVER, "dist"), join(app, "dist"), { recursive: true });
	symlinkSync(join(ROOT, "node_modules"), join(work, "app/node_modules"));
	symlinkSync(join(SERVER, "node_modules"), join(app, "node_modules"));
	const before = readdirSync(app).sort();
	// Root ignores the mode bits; the listing check below catches writes then.
	chmodSync(join(app, "dist"), 0o555);
	chmodSync(app, 0o555);

	step("one-shot: bun dist/sync-indexes.mjs");
	sh(["bun", "dist/sync-indexes.mjs"], app, imageEnv);

	step(`server: bun dist/index.mjs (port ${port}) until /readyz is 200`);
	const server = spawn("bun", ["dist/index.mjs"], {
		cwd: app,
		env: imageEnv,
		stdio: "inherit",
	});
	const exited = new Promise<number | null>((done) =>
		server.on("exit", (status) => done(status))
	);
	let ready = false;
	for (let i = 0; i < 120 && server.exitCode === null; i += 1) {
		const res = await fetch(`http://127.0.0.1:${port}/readyz`).catch(
			() => null
		);
		if (res?.status === 200) {
			ready = true;
			break;
		}
		await sleep(500);
	}
	const health = ready
		? await fetch(`http://127.0.0.1:${port}/healthz`).then((r) => r.json())
		: null;
	server.kill("SIGTERM");
	const code = await exited;
	if (!ready) {
		throw new Error("the server never answered /readyz 200");
	}
	console.log(`healthz: ${JSON.stringify(health)}`);
	if (code !== 0) {
		throw new Error(`the server exited ${code} after SIGTERM (expected 0)`);
	}

	const after = readdirSync(app).sort();
	if (after.join() !== before.join()) {
		throw new Error(
			`the runtime wrote next to dist/: ${after.filter((f) => !before.includes(f)).join(", ")}`
		);
	}
	console.log(
		"\n✓ API image layout: sync-indexes, boot, /readyz, drain — nothing written"
	);
} catch (error) {
	console.error(`\n✗ ${(error as Error).message}`);
	exitCode = 1;
} finally {
	chmodSync(app, 0o755);
	chmodSync(join(app, "dist"), 0o755);
	rmSync(work, { recursive: true, force: true });
	spawnSync(
		"bun",
		[
			"-e",
			'const { MongoClient } = require("mongodb"); const c = new MongoClient(process.env.DATABASE_URL); await c.connect(); await c.db().dropDatabase(); await c.close();',
		],
		{
			cwd: SERVER,
			env: { ...process.env, DATABASE_URL: databaseUrl },
			stdio: "inherit",
		}
	);
	if (!skipBuild) {
		rmSync(join(SERVER, "dist"), { recursive: true, force: true });
	}
}
process.exit(exitCode);
