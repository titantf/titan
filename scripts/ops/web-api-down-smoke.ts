/**
 * The API-down part of `bun run test:ops:maintenance` (called by
 * web-maintenance-smoke.ts on the staged standalone build), with nothing
 * listening at the build's SERVER_URL:
 *   1. status file with a time ahead: the first page render, before the
 *      watch trips, carries the API-down digest to the boundary (no
 *      "Something went wrong"); within the watch's three failed probes
 *      pages answer 503 "titan.tf is importing data.", what that means,
 *      "Back about HH:MM SGT." and where to follow (Discord, Steam group),
 *      under the Titan mark, with Retry-After to that time, no-store, noindex
 *      and the re-check script; /api/* 503 `API_UNAVAILABLE`; /readyz echoes
 *      the file;
 *   2. the file deleted (no restart): within the 30 s cache the page says
 *      "titan.tf is updating. Back soon." with Retry-After 120;
 *   3. recovery: a stand-in API answers /readyz 200 at SERVER_URL, and pages
 *      are served normally again within seconds, /readyz 200.
 * (src/lib/api-down.ts, api-down-copy.ts, api-watch.ts, maintenance-status.ts)
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { serve } from "bun";

import { API_PORT, check, get, poll, startServer, stop } from "./web-smoke-lib";

const SGT_LINE = /Back about \d{2}:\d{2} SGT<span id="local"><\/span>\./;
const IMPORT_LINE = "bringing everything over from the old titan.tf site";
const DISCORD = 'href="https://discord.gg/VxPwYfXduh"';
const STEAM_GROUP = 'href="https://steamcommunity.com/groups/titantf"';

/** Titan (mark and name linking home), never the old "hype", and where to follow. */
const titanWithLinks = (html: string) =>
	html.includes('aria-label="Titan home"') &&
	html.includes('<span aria-hidden="true">Titan</span>') &&
	!html.includes(">hype<") &&
	html.includes(DISCORD) &&
	html.includes(STEAM_GROUP);

const statusHeaders = (res: Response) => ({
	noindex: res.headers.get("x-robots-tag") === "noindex",
	noStore: res.headers.get("cache-control") === "no-store",
	retryAfter: Number(res.headers.get("retry-after")),
});

/** A stand-in API at SERVER_URL: /readyz 200, everything else 404 JSON. */
function startStandInApi() {
	return serve({
		fetch: (req) =>
			new URL(req.url).pathname === "/readyz"
				? new Response("ready")
				: Response.json(
						{ error: { code: "NOT_FOUND", message: "stand-in" } },
						{ status: 404 }
					),
		hostname: "127.0.0.1",
		port: API_PORT,
	});
}

export async function apiDownSmoke(dir: string) {
	const statusDir = mkdtempSync(join(tmpdir(), "titan-status-"));
	const statusFile = join(statusDir, "maintenance.json");
	const until = new Date(Date.now() + 2 * 3_600_000);
	const iso = until.toISOString().replace(".000Z", "Z");
	writeFileSync(
		statusFile,
		JSON.stringify({ until: iso, what: "importing data" })
	);
	console.log("▸ API unreachable, status file with a time ahead");
	const server = await startServer(dir, {
		MAINTENANCE_STATUS_FILE: statusFile,
	});
	let api: ReturnType<typeof startStandInApi> | null = null;
	try {
		// Before the watch trips, the page render itself meets the dead API:
		// the boundary must get the API-down digest (it survives Next's
		// production masking), never a "Something went wrong (ref N)".
		const first = await get("/forum");
		const firstHtml = await first.text();
		check(
			first.status === 503 ||
				(firstHtml.includes("TITAN_API_DOWN") &&
					!firstHtml.includes("Something went wrong")),
			`first GET /forum before the watch trips → ${first.status} (want the boundary's API-down digest, no "Something went wrong")`
		);
		const started = Date.now();
		const down = await poll("/forum", 40, (res) => res.status === 503);
		const seconds = Math.round((Date.now() - started) / 1000);
		console.log(`  (503 after ${seconds} s of requests)`);
		const h = statusHeaders(down.res);
		check(
			down.res.status === 503 &&
				down.body.includes("<h1>titan.tf is importing data.</h1>") &&
				SGT_LINE.test(down.body),
			`GET /forum with the API down → ${down.res.status} (want 503 "titan.tf is importing data." + "Back about HH:MM SGT")`
		);
		check(
			down.body.includes(IMPORT_LINE) &&
				down.body.indexOf(IMPORT_LINE) < down.body.indexOf('id="back"'),
			"API-down page: says what the import is, above the time"
		);
		check(
			titanWithLinks(down.body),
			"API-down page: Titan, the Discord and Steam group links"
		);
		check(seconds <= 20, `503 within ${seconds} s (want at most about 15 s)`);
		check(
			!down.body.includes("ref ") &&
				down.body.includes('fetch("/readyz"') &&
				down.body.includes("Checking again in 30 s."),
			"API-down page: no ref, re-checks /readyz every 30 s"
		);
		check(
			h.retryAfter >= 3600 - 5 &&
				h.retryAfter <= 3600 &&
				h.noStore &&
				h.noindex,
			`Retry-After ${h.retryAfter} (want the time, capped at 3600), no-store ${h.noStore}, noindex ${h.noindex}`
		);
		const apiRes = await get("/api/core/me");
		const body = (await apiRes.json().catch(() => null)) as {
			error?: { code?: string };
		} | null;
		check(
			apiRes.status === 503 &&
				body?.error?.code === "API_UNAVAILABLE" &&
				statusHeaders(apiRes).noindex,
			`GET /api/core/me with the API down → ${apiRes.status} ${body?.error?.code ?? ""} (want 503 API_UNAVAILABLE)`
		);
		const ready = await get("/readyz");
		check(
			ready.status === 503 &&
				ready.headers.get("x-maintenance-until") === iso &&
				ready.headers.get("x-maintenance-what") === "importing%20data",
			`GET /readyz → ${ready.status}, until ${ready.headers.get("x-maintenance-until") ? "set" : "missing"}, what ${ready.headers.get("x-maintenance-what") ?? "missing"} (want 503 + the file's values)`
		);

		console.log("▸ status file deleted, no restart");
		rmSync(statusFile);
		const cleared = await poll("/forum", 40, (_res, html) =>
			html.includes("<h1>titan.tf is updating.</h1>")
		);
		const ch = statusHeaders(cleared.res);
		check(
			cleared.res.status === 503 &&
				cleared.body.includes("<h1>titan.tf is updating.</h1>") &&
				cleared.body.includes('id="back">Back soon.</p>') &&
				!cleared.body.includes("importing") &&
				titanWithLinks(cleared.body),
			`after ${cleared.waited} s: ${cleared.res.status} "titan.tf is updating. Back soon." (want 503, within the 30 s cache)`
		);
		check(
			ch.retryAfter === 120,
			`no time: Retry-After ${ch.retryAfter} (want 120)`
		);

		console.log("▸ recovery: the API answers again");
		api = startStandInApi();
		const back = await poll("/terms", 20, (res) => res.status !== 503);
		check(
			back.res.status === 200 && !back.body.includes("titan.tf is updating"),
			`GET /terms after the API is back → ${back.res.status} after ${back.waited} s (want 200)`
		);
		const readyAgain = await get("/readyz");
		check(
			readyAgain.status === 200 &&
				!readyAgain.headers.has("x-maintenance-what"),
			`GET /readyz → ${readyAgain.status} (want 200, no planned stop)`
		);
	} finally {
		api?.stop(true);
		await stop(server);
		rmSync(statusDir, { force: true, recursive: true });
	}
}
