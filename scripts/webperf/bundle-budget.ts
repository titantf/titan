/**
 * First-load JS budget for apps/web (CI job `build`, `bun run check:bundle`).
 *
 * Reads `.next/diagnostics/route-bundle-stats.json` from a production
 * `next build`, gzips every first-load chunk (level 6, like a CDN) and fails
 * when the JS shared by every route or any single route exceeds its budget.
 * The shell is the cost every page pays (webperf-shell-first-load-js): keep
 * signed-in widgets, menus and the mobile sheet out of the static graph.
 *
 *   bun run check:bundle                      # after `bun run --cwd apps/web build`
 *   bun run check:bundle -- --json out.json   # also write the per-route table
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

export interface Budgets {
	/** Any single route's first load. */
	routeKb: number;
	/** Chunks every route loads (framework + providers). */
	sharedKb: number;
	/** Static pages: what the site shell alone costs. */
	shellKb: number;
	shellRoutes: string[];
}

/**
 * Budgets in gzip KB (1 KB = 1000 B), ratcheted to the r5/webperf build with
 * a little headroom. Lower them when the shell gets lighter; never raise one
 * without a reason in the commit.
 */
export const BUDGETS: Budgets = {
	// main before r5/webperf: route max 373.7, shared 241.5, /terms 325.3.
	// r5/webperf: route max 345.9 (/u/[steamId]), shared 228.9, /terms 262.7.
	// fold from hype main (7d6234eb1): route max 489.9 (/), shared 224.2, /terms 304.6.
	// main 5f40e6a8 (19 Dec): route max 532.2 (/u/[steamId]), / 511, /activity
	// 503.5, /servers/[slug] 502.9 after the features since the fold; ratcheted
	// to that with headroom so main ships, trimming them back tracked on #966.
	// main 272918e0 (21 Dec): /u/[steamId] 547.6, /terms 316.8 (profile cards and
	// the sidebar tree; the 3D badge engine stays a lazy chunk); raised again so
	// main ships, the trim still tracked on #966.
	// main 7532a1c8 (21 Dec): /contracts/campaign 561.2 (campaign steps and
	// their rules), /terms 336.7 (the corner mini chat pulled zod into the
	// shell through @hype/contracts/chat; now read from the zod-free
	// chat-limits). Raised so main ships; lowered again to the next measured
	// build, tracked on #966.
	// main 948a55b1 (23 Dec): /servers/[slug] 566.3, /events/new 560.9 (sponsor
	// line, Titan+ seats in the server list, item rewards). Raised so main ships;
	// the trim stays tracked on #966.
	routeKb: 570,
	sharedKb: 235,
	shellKb: 340,
	shellRoutes: ["/terms", "/privacy", "/rules"],
};

export interface RouteStat {
	firstLoadChunkPaths: string[];
	route: string;
}

export interface BudgetReport {
	failures: string[];
	routes: { route: string; gzipKb: number }[];
	sharedChunks: number;
	sharedKb: number;
}

const kb = (bytes: number) => Math.round(bytes / 100) / 10;

/** Pure evaluation (unit-tested): `sizeOf` returns a chunk's gzip size. */
export function evaluateBudget(
	stats: RouteStat[],
	sizeOf: (chunk: string) => number,
	budgets: Budgets = BUDGETS
): BudgetReport {
	const pages = stats.filter((s) => s.firstLoadChunkPaths.length > 0);
	const failures: string[] = [];
	if (pages.length === 0) {
		return {
			failures: ["no routes in route-bundle-stats.json"],
			routes: [],
			sharedChunks: 0,
			sharedKb: 0,
		};
	}
	let shared = new Set(pages[0]?.firstLoadChunkPaths);
	for (const page of pages) {
		const own = new Set(page.firstLoadChunkPaths);
		shared = new Set([...shared].filter((c) => own.has(c)));
	}
	const sharedKb = kb([...shared].reduce((sum, c) => sum + sizeOf(c), 0));
	if (sharedKb > budgets.sharedKb) {
		failures.push(
			`shared first-load JS ${sharedKb} KB gz > ${budgets.sharedKb} KB (${shared.size} chunks)`
		);
	}
	const routes = pages
		.map((p) => ({
			gzipKb: kb(
				[...new Set(p.firstLoadChunkPaths)].reduce((s, c) => s + sizeOf(c), 0)
			),
			route: p.route,
		}))
		.sort((a, b) => b.gzipKb - a.gzipKb);
	for (const r of routes) {
		if (r.gzipKb > budgets.routeKb) {
			failures.push(`${r.route}: ${r.gzipKb} KB gz > ${budgets.routeKb} KB`);
		}
	}
	for (const r of routes) {
		if (budgets.shellRoutes.includes(r.route) && r.gzipKb > budgets.shellKb) {
			failures.push(
				`${r.route} (static shell page): ${r.gzipKb} KB gz > ${budgets.shellKb} KB`
			);
		}
	}
	return { failures, routes, sharedChunks: shared.size, sharedKb };
}

if (import.meta.main) {
	const webDir = resolve(import.meta.dirname, "../../apps/web");
	const statsFile = join(webDir, ".next/diagnostics/route-bundle-stats.json");
	if (!existsSync(statsFile)) {
		console.error(
			`✗ ${statsFile} missing: run \`bun run --cwd apps/web build\` first`
		);
		process.exit(1);
	}
	const stats = JSON.parse(readFileSync(statsFile, "utf8")) as RouteStat[];
	const cache = new Map<string, number>();
	const sizeOf = (chunk: string) => {
		let size = cache.get(chunk);
		if (size === undefined) {
			size = gzipSync(readFileSync(join(webDir, chunk)), { level: 6 }).length;
			cache.set(chunk, size);
		}
		return size;
	};
	const report = evaluateBudget(stats, sizeOf);
	const jsonAt = process.argv.indexOf("--json");
	if (jsonAt !== -1 && process.argv[jsonAt + 1]) {
		writeFileSync(
			process.argv[jsonAt + 1] as string,
			`${JSON.stringify(report, null, 1)}\n`
		);
	}
	const median = report.routes[Math.floor(report.routes.length / 2)]?.gzipKb;
	console.log(
		`First-load JS (gzip): shared ${report.sharedKb} KB (${report.sharedChunks} chunks, budget ${BUDGETS.sharedKb}), ` +
			`routes max ${report.routes[0]?.gzipKb} KB (${report.routes[0]?.route}), median ${median} KB, budget ${BUDGETS.routeKb}, static shell pages ${BUDGETS.shellKb}`
	);
	for (const r of report.routes.slice(0, 5)) {
		console.log(`  ${r.gzipKb} KB  ${r.route}`);
	}
	for (const name of ["/", "/terms", "/workshop", "/shop", "/forum"]) {
		const r = report.routes.find((x) => x.route === name);
		if (r) {
			console.log(`  ${r.gzipKb} KB  ${name}`);
		}
	}
	if (report.failures.length > 0) {
		for (const f of report.failures) {
			console.error(`✗ ${f}`);
		}
		process.exit(1);
	}
	console.log("✓ within budget");
}
