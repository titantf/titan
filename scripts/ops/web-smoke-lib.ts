/**
 * Shared parts of the web runtime smokes (scripts/ops/web-maintenance-smoke.ts
 * and web-api-down-smoke.ts): the standalone server, requests and checks.
 */
import { type ChildProcess, spawn } from "node:child_process";
import { sleep } from "bun";

export const port = 3600 + Math.floor(Math.random() * 300);
export const base = `http://127.0.0.1:${port}`;
/**
 * Where the build points SERVER_URL (baked into the build). Nothing listens
 * there except while the API-down smoke plays the API coming back.
 */
export const API_PORT = Number(process.env.SMOKE_API_PORT ?? 39_419);

export const failures: string[] = [];

export function check(ok: boolean, message: string) {
	console.log(`${ok ? "  ✓" : "  ✗"} ${message}`);
	if (!ok) {
		failures.push(message);
	}
}

export async function startServer(dir: string, extra: NodeJS.ProcessEnv) {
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

export async function stop(child: ChildProcess) {
	const done = new Promise((r) => child.once("exit", r));
	child.kill("SIGTERM");
	await done;
}

export const get = (
	path: string,
	ip?: string,
	extra: Record<string, string> = {}
) =>
	fetch(`${base}${path}`, {
		headers: { ...(ip ? { "X-Forwarded-For": ip } : {}), ...extra },
		redirect: "manual",
	});

/** Headers of Next's own RSC prefetch of a route. */
export const PREFETCH = { "next-router-prefetch": "1", rsc: "1" };

/** GET `path` once a second until `done(res, body)` or `seconds` pass; the last answer. */
export async function poll(
	path: string,
	seconds: number,
	done: (res: Response, body: string) => boolean
): Promise<{ body: string; res: Response; waited: number }> {
	const started = Date.now();
	for (;;) {
		const res = await get(path);
		const body = await res.text();
		const waited = Math.round((Date.now() - started) / 1000);
		if (done(res, body) || waited >= seconds) {
			return { body, res, waited };
		}
		await sleep(1000);
	}
}
