/**
 * Route crawler: every page of apps/web and every GET of apps/server, read
 * from the code, fetched against a live site one by one.
 *
 *   bun tools/route-crawler/src/cli.ts list                 # routes, no network
 *   bun tools/route-crawler/src/cli.ts pages [options]      # pages + main API call
 *   bun tools/route-crawler/src/cli.ts api [options]        # every API GET
 *   bun tools/route-crawler/src/cli.ts perf [options]       # p50/p95 of each page's main API call
 *   bun tools/route-crawler/src/cli.ts live [--base]        # live stream: ready, then a heartbeat
 *
 * Options: --base https://titan.tf  --ref origin/main  --filter <regex>
 *   --api-rps 4 (max 5)  --web-rps 1  --timeout 30000  --tries 5  --spacing 3000
 *   --seed kind=value  --out results.json  --md results.md
 * Routes and page sources are read from the git ref `--ref` (default
 * origin/main), never from the working tree, which may hold another branch.
 * Signed in: put the session's Cookie header in ROUTE_CRAWL_COOKIE. It is sent
 * with each request and never printed or written to a result file.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { discoverApiRoutes } from "./api-routes";
import { isFailure } from "./classify";
import {
	type ApiResult,
	Crawler,
	type PageResult,
	type PageTarget,
	summarise,
} from "./crawl";
import { apiRate } from "./http";
import { probeLive } from "./live-probe";
import { findMainApi } from "./main-api";
import { discoverPages } from "./pages";
import {
	apiTable,
	counts,
	gatedTable,
	linkedTable,
	missingTable,
	type PerfRow,
	pagesTable,
	perfTable,
	verdictOf,
} from "./report";
import { PAGE_PARAM_KINDS } from "./seeds";
import { gitSource } from "./source";

const ROOT = join(import.meta.dir, "..", "..", "..");
const WEB_SRC = "apps/web/src";
const COOKIE_ENV = "ROUTE_CRAWL_COOKIE";

const { positionals, values } = parseArgs({
	allowPositionals: true,
	options: {
		"api-rps": { default: "4", type: "string" },
		base: { default: "https://titan.tf", type: "string" },
		filter: { type: "string" },
		md: { type: "string" },
		out: { type: "string" },
		ref: { default: "origin/main", type: "string" },
		seed: { multiple: true, type: "string" },
		spacing: { default: "3000", type: "string" },
		timeout: { default: "30000", type: "string" },
		tries: { default: "5", type: "string" },
		"web-rps": { default: "1", type: "string" },
	},
});

const command = positionals[0] ?? "list";
const code = gitSource(ROOT, values.ref);
const filter = values.filter ? new RegExp(values.filter) : null;
const keep = (route: string) => !filter || filter.test(route);

function pageTargets(): PageTarget[] {
	return discoverPages(code, `${WEB_SRC}/app`)
		.filter((page) => keep(page.route))
		.map((page) => ({
			...page,
			mainApi: findMainApi(code, page.file, page.params, WEB_SRC, page.route),
		}));
}

const apiRoutes = () =>
	discoverApiRoutes(
		code,
		"apps/fumadocs/openapi.json",
		"apps/server/src/openapi-undocumented.json"
	).filter((route) => keep(route.path));

function seeds(): Record<string, string> {
	const fixed: Record<string, string> = {};
	for (const entry of values.seed ?? []) {
		const [kind, ...rest] = entry.split("=");
		if (kind && rest.length > 0) {
			fixed[kind] = rest.join("=");
		}
	}
	return fixed;
}

function crawler(): Crawler {
	const cookie = process.env[COOKIE_ENV] || undefined;
	return new Crawler({
		apiPerSecond: apiRate(Number(values["api-rps"])),
		base: values.base,
		cookie,
		seeds: seeds(),
		timeoutMs: Number(values.timeout),
		webPerSecond: Math.min(Number(values["web-rps"]), 2),
	});
}

function emit(body: string, json: unknown) {
	const markdown = `Code: ${code.label}\n\n${body}`;
	if (values.out) {
		writeFileSync(values.out, `${JSON.stringify(json, null, "\t")}\n`);
	}
	if (values.md) {
		writeFileSync(values.md, `${markdown}\n`);
	}
	console.log(markdown);
}

function list() {
	const targets = pageTargets();
	const lines = targets.map((page) => {
		const kinds = PAGE_PARAM_KINDS[page.route];
		const params = page.params
			.map((param) => `${param}=${kinds?.[param] ?? "UNMAPPED"}`)
			.join(" ");
		return `| ${page.route} | ${page.group || "-"} | ${page.prodGated ? "gated" : (page.gate?.kind ?? "")} | ${page.mainApi ?? "-"} | ${params} |`;
	});
	const apis = apiRoutes();
	emit(
		[
			`Pages: ${targets.length}, API GET routes: ${apis.length}`,
			"",
			"| page | group | prod | main api | params |",
			"| --- | --- | --- | --- | --- |",
			...lines,
			"",
			...apis.map(
				(route) =>
					`- ${route.path}${route.undocumented ? " (undocumented)" : ""}`
			),
		].join("\n"),
		{ apis, pages: targets }
	);
}

async function pages() {
	const run = crawler();
	const results: PageResult[] = [];
	await run.readSitemap();
	for (const target of pageTargets()) {
		const result = await run.crawlPage(target);
		results.push(result);
		console.error(
			`${verdictOf([...result.flags, ...result.apiFlags], result.notTested)} ${result.status ?? "-"} ${result.route}`
		);
	}
	run.markLinkedDeadEnds(results);
	const verdicts = results.map((r) =>
		verdictOf([...r.flags, ...r.apiFlags], r.notTested)
	);
	emit(
		[
			counts(verdicts),
			pagesTable(results),
			gatedTable(results),
			linkedTable(results),
			missingTable(run.missing),
		].join("\n\n"),
		results
	);
	return verdicts.includes("FAIL") ? 1 : 0;
}

async function api() {
	const run = crawler();
	const results: ApiResult[] = [];
	for (const route of apiRoutes()) {
		results.push(await run.crawlApi(route));
	}
	const verdicts = results.map((r) => verdictOf(r.flags, r.notTested));
	emit(
		[counts(verdicts), apiTable(results), missingTable(run.missing)].join(
			"\n\n"
		),
		results
	);
	return results.some((r) => isFailure(r.flags)) ? 1 : 0;
}

async function perf() {
	const run = crawler();
	const urls = new Set<string>();
	for (const target of pageTargets()) {
		if (target.mainApi && !target.prodGated) {
			const { api: url } = await run.expandPage(target);
			if (url) {
				urls.add(url);
			}
		}
	}
	const measured = await run.perf(
		[...urls],
		Number(values.tries),
		Number(values.spacing),
		(round) => console.error(`round ${round} done`)
	);
	const rows: PerfRow[] = [...measured].map(([url, entry]) => ({
		...summarise(entry.samples),
		statuses: entry.statuses,
		url,
	}));
	emit(perfTable(rows), rows);
	return 0;
}

/** One read of the live stream through `--base` (see ./live-probe.ts). */
async function live() {
	const result = await probeLive(values.base, {
		cookie: process.env[COOKIE_ENV] || undefined,
	});
	console.log(JSON.stringify(result));
	return result.verdict === "ok" ? 0 : 1;
}

const commands: Record<string, () => Promise<number> | number> = {
	api,
	list: () => {
		list();
		return 0;
	},
	live,
	pages,
	perf,
};
const handler = commands[command];
if (!handler) {
	console.error(
		`unknown command ${command}; use list, pages, api, perf or live`
	);
	process.exit(2);
}
process.exit(await handler());
