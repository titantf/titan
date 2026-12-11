#!/usr/bin/env bun
/**
 * Signed-out, read-only smoke test of a deployed origin (cutover §4, after
 * every deploy): `bun run smoke:prod -- --base https://titan.example`.
 *
 * Needs no demo seed, no sessions and no database — unlike `bun run
 * test:e2e`, whose global setup mints sessions through the dev-only
 * test-session script and reads the seed's ids. It requests, with plain
 * GETs and no cookies:
 *   - every page of the route manifest without dynamic segments outside
 *     /admin (public pages, sign-in prompts, redirects): no 5xx and no
 *     rendered error boundary (`data-error-boundary`);
 *   - `/healthz`, `/readyz` (web → API) and `/api/client-versions`.
 * Nothing is written. Exit 1 lists every failure.
 * Env alternative to --base: E2E_BASE_URL. `--concurrency N` (default 4).
 */
import { parseArgs } from "node:util";

import { buildManifest } from "./routes";

/** A rendered error boundary (`<div data-error-boundary="…">`). */
const ERROR_BOUNDARY_ATTR = /\sdata-error-boundary="/u;

export interface SmokeTarget {
	kind: "page" | "probe";
	path: string;
}

/** Pages a signed-out visitor can request without seed ids. */
export function smokeTargets(): SmokeTarget[] {
	const pages = buildManifest({ people: [], routes: {} })
		.filter(
			(r) =>
				!(r.unresolved || r.pattern.includes("[")) &&
				r.access !== "staff" &&
				r.access !== "root"
		)
		.map((r) => ({ kind: "page" as const, path: r.path }));
	return [
		{ kind: "probe", path: "/healthz" },
		{ kind: "probe", path: "/readyz" },
		{ kind: "probe", path: "/api/client-versions" },
		...pages,
	];
}

export interface SmokeResult {
	error?: string;
	ok: boolean;
	path: string;
	status: number;
}

export async function checkTarget(
	base: string,
	target: SmokeTarget,
	fetchImpl: typeof fetch = fetch
): Promise<SmokeResult> {
	try {
		const res = await fetchImpl(new URL(target.path, base), {
			headers: { "user-agent": "hype-prod-smoke/1" },
			redirect: "manual",
			signal: AbortSignal.timeout(20_000),
		});
		const body = res.headers.get("content-type")?.includes("text/html")
			? await res.text()
			: "";
		if (target.kind === "probe" && res.status !== 200) {
			return {
				error: "probe not 200",
				ok: false,
				path: target.path,
				status: res.status,
			};
		}
		if (res.status >= 500) {
			return { error: "5xx", ok: false, path: target.path, status: res.status };
		}
		// The rendered attribute, not a mention in an RSC payload or a script.
		if (ERROR_BOUNDARY_ATTR.test(body)) {
			return {
				error: "error boundary rendered",
				ok: false,
				path: target.path,
				status: res.status,
			};
		}
		return { ok: true, path: target.path, status: res.status };
	} catch (error) {
		return {
			error: (error as Error).message,
			ok: false,
			path: target.path,
			status: 0,
		};
	}
}

async function main() {
	const { values } = parseArgs({
		options: { base: { type: "string" }, concurrency: { type: "string" } },
	});
	const base = values.base ?? process.env.E2E_BASE_URL;
	if (!base) {
		console.error("usage: bun run smoke:prod -- --base https://<site>");
		return 2;
	}
	const targets = smokeTargets();
	const queue = [...targets];
	const results: SmokeResult[] = [];
	const workers = Array.from(
		{ length: Number(values.concurrency ?? 4) },
		async () => {
			for (let t = queue.shift(); t; t = queue.shift()) {
				results.push(await checkTarget(base, t));
			}
		}
	);
	await Promise.all(workers);
	const failed = results.filter((r) => !r.ok);
	for (const r of failed) {
		console.error(`✗ ${r.path} → ${r.status} ${r.error ?? ""}`);
	}
	console.log(
		`prod-smoke ${base}: ${results.length - failed.length}/${results.length} ok`
	);
	return failed.length > 0 ? 1 : 0;
}

if (import.meta.main) {
	main().then((code) => process.exit(code));
}
