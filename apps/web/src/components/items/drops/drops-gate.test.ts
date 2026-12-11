/// <reference types="bun" />
// /drops reads the feed and its summary on every render, whatever the API's
// item history switch says: the API answers both with ITEMS_HISTORY_ENABLED
// off (OPEN_UNDER_GATE in apps/server lib/feature-gate.ts), so the page
// never asks the switch and is never a 404 for it. A 404 from a read (a
// stale cache, a gate put back) is still a not found for the page and its
// title, through the same read the page uses (orNotFound, the core of
// apiGetPublicForPage), and any other failure reaches the error page. The
// reads are passed in, so nothing is module mocked and nothing leaks into
// other test files.
import { beforeEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isHeldOffHref } from "@hype/contracts/feature-switches";

import { parseApiResponse } from "@/lib/api-client";
import { orNotFound } from "@/lib/page-read";

import { DROPS_PATH, DROPS_SUMMARY_PATH, parseDropFilters } from "./drop-text";
import type { DropsReads } from "./drops-data";
import { dropsMetadata, loadDrops } from "./drops-data";

const PAGE_SOURCE = readFileSync(
	join(import.meta.dir, "../../../app/(site)/drops/page.tsx"),
	"utf8"
);

/** A call of apiGetPublic itself, whose 404 would be a 500 on a page. */
const RAW_PUBLIC_READ = /apiGetPublic\s*[<(]/u;

const ANSWERS: Record<string, unknown> = {
	[DROPS_PATH]: { items: [], nextCursor: null },
	[DROPS_SUMMARY_PATH]: { best: [], byQuality: [], today: 0 },
};

const reads: string[] = [];
/** The status the API answers each feed read with (200, 404 or 500). */
const status: Record<string, number> = {
	[DROPS_PATH]: 200,
	[DROPS_SUMMARY_PATH]: 200,
};

/** The API's answer as the web gets it, parsed like apiGetPublic does. */
function apiAnswer(path: string): Promise<unknown> {
	reads.push(path);
	const code = status[path] === 404 ? "NOT_FOUND" : "INTERNAL_ERROR";
	const body =
		status[path] === 200
			? ANSWERS[path]
			: { error: { code, message: "Failed" } };
	return parseApiResponse(
		new Response(JSON.stringify(body), {
			headers: { "content-type": "application/json" },
			status: status[path],
		})
	);
}

const READS: DropsReads = {
	get: <T>(path: string) => orNotFound(apiAnswer(path) as Promise<T>),
};

/** The digest Next gives `notFound()`; undefined when nothing was thrown. */
async function notFoundDigest(run: () => Promise<unknown>) {
	try {
		await run();
	} catch (error) {
		return (error as { digest?: string }).digest ?? String(error);
	}
}

const render = () => loadDrops(parseDropFilters({}), READS);
const metadata = () => dropsMetadata(parseDropFilters({}), READS);

beforeEach(() => {
	reads.length = 0;
	status[DROPS_PATH] = 200;
	status[DROPS_SUMMARY_PATH] = 200;
});

describe("/drops", () => {
	test("the page reads the feed and the summary and keeps its title", async () => {
		expect(await notFoundDigest(render)).toBeUndefined();
		expect(reads).toEqual([DROPS_PATH, DROPS_SUMMARY_PATH]);
		expect((await metadata()).title).toBe("Recent drops");
	});

	test("no switch holds /drops off, item history still is", () => {
		const off = {
			factions: false,
			guilds: false,
			items: false,
			servers: false,
		};
		expect(isHeldOffHref("/drops", off)).toBe(false);
		expect(isHeldOffHref("/drops?quality=Rare", off)).toBe(false);
		expect(isHeldOffHref("/item/12045", off)).toBe(true);
		expect(isHeldOffHref("/item/12045", { ...off, items: true })).toBe(false);
	});

	// The data cache can still hold one read's last 200 while the other
	// already answers 404; the title must follow the page then too.
	test.each([DROPS_PATH, DROPS_SUMMARY_PATH])(
		"only %s answers 404: the page and its metadata are both not found",
		async (path) => {
			status[path] = 404;
			expect(await notFoundDigest(render)).toContain("404");
			expect(await notFoundDigest(metadata)).toContain("404");
		}
	);

	test("any other failure of the feed still reaches the error page", async () => {
		status[DROPS_PATH] = 500;
		const digests = await Promise.all([render, metadata].map(notFoundDigest));
		for (const digest of digests) {
			expect(digest).toBeDefined();
			expect(digest).not.toContain("NEXT_HTTP_ERROR_FALLBACK;404");
		}
	});

	test("the page passes apiGetPublicForPage and asks no switch", () => {
		expect(PAGE_SOURCE).toContain("get: apiGetPublicForPage");
		expect(PAGE_SOURCE).not.toContain("getFeatureSwitches");
		expect(PAGE_SOURCE).not.toMatch(RAW_PUBLIC_READ);
	});
});
