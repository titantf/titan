/**
 * The local hype API of a live test run: a real `apps/server` process
 * (NODE_ENV=production, plain HTTP allowed for 127.0.0.1, its own test
 * database), like the Game API probe runs it. The database side (reset,
 * server registration, inspection) is apps/server/scripts/game-live.ts.
 */
import type { ChildProcess } from "node:child_process";
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { sleep } from "bun";
import type { LiveConfig } from "./config";
import { BUILD, ROOT } from "./config";

const SERVER_DIR = join(ROOT, "apps/server");
const NEWLINE = /\r?\n/u;

export interface Registration {
	serverId: string;
	token: string;
}

export interface Inspection {
	events: { n: number; status: string; type: string }[];
	heartbeats: {
		count: number;
		latest: {
			map: string;
			pluginVersion: string;
			smVersion: string;
			time: string;
		} | null;
	};
	server: Record<string, unknown> | null;
}

function dbScript<T>(cfg: LiveConfig, args: string[]): T {
	const r = spawnSync(process.execPath, ["scripts/game-live.ts", ...args], {
		cwd: SERVER_DIR,
		encoding: "utf8",
		env: { ...process.env, LIVE_DATABASE_URL: cfg.dbUrl },
	});
	if (r.status !== 0) {
		throw new Error(`game-live.ts ${args[0]} failed:\n${r.stderr || r.stdout}`);
	}
	const line = r.stdout.trim().split(NEWLINE).at(-1) ?? "";
	return JSON.parse(line) as T;
}

/** Drops the test database and registers the local server; returns its token. */
export function prepareDatabase(cfg: LiveConfig): Registration {
	return dbScript<Registration>(cfg, ["prepare", String(cfg.port)]);
}

export function inspectDatabase(cfg: LiveConfig, serverId: string): Inspection {
	return dbScript<Inspection>(cfg, ["inspect", serverId]);
}

export const API_LOG = join(BUILD, "api.log");

export async function startApi(cfg: LiveConfig): Promise<ChildProcess> {
	mkdirSync(BUILD, { recursive: true });
	// src/env.ts is generated (gitignored); a fresh checkout has none yet.
	if (!existsSync(join(SERVER_DIR, "src/env.ts"))) {
		spawnSync(process.execPath, ["run", "env:generate"], {
			cwd: SERVER_DIR,
			stdio: "inherit",
		});
	}
	const origin = `http://127.0.0.1:${cfg.apiPort}`;
	const env: Record<string, string> = {
		...(process.env as Record<string, string>),
		BETTER_AUTH_SECRET: "live-test-only-secret-0123456789abcdefghijkl",
		BETTER_AUTH_URL: origin,
		CORS_ORIGIN: origin,
		DATABASE_URL: cfg.dbUrl,
		GAME_API_ALLOW_HTTP: "true",
		GAME_REV_WATCHER: "true",
		HOST: "127.0.0.1",
		JOBS_ENABLED: "false",
		NODE_ENV: "production",
		POLAR_SUCCESS_URL: `${origin}/success`,
		PORT: String(cfg.apiPort),
		PUSH_ENABLED: "false",
		TRUSTED_ORIGINS: origin,
		// The game server connects directly: no proxy in front.
		TRUSTED_PROXY_HOPS: "0",
	};
	const out = createWriteStream(API_LOG);
	const child = spawn(process.execPath, ["src/index.ts"], {
		cwd: SERVER_DIR,
		env,
		stdio: ["ignore", "pipe", "pipe"],
	});
	child.stdout?.pipe(out);
	child.stderr?.pipe(out);
	for (let i = 0; i < 60; i += 1) {
		const res = await fetch(`${origin}/readyz`).catch(() => null);
		if (res?.status === 200) {
			return child;
		}
		if (child.exitCode !== null) {
			break;
		}
		await sleep(1000);
	}
	child.kill();
	throw new Error(`the local API did not start, see ${API_LOG}`);
}
