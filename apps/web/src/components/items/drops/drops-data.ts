// What /drops reads, with its reads passed in (the page passes
// apiGetPublicForPage), so the rules below are tested without module mocks.
// The feed and its summary answer whatever the API's item history switch
// says (OPEN_UNDER_GATE in apps/server lib/feature-gate.ts), so the page
// reads them both on every render and never asks the switch. A 401, 403 or
// 404 from either read is notFound(); any other failure reaches the error
// page.
import type { DropsPage, DropsSummary } from "@hype/contracts/item-history";
import type { Metadata } from "next";

import type { Query } from "@/lib/api-client";
import type { DropFilters } from "./drop-text";
import { DROPS_PATH, DROPS_SUMMARY_PATH, dropsApiQuery } from "./drop-text";

export interface DropsReads {
	/** A public GET for page data: a 401, 403 or 404 answer is notFound(). */
	get: <T>(path: string, query?: Query) => Promise<T>;
}

/** The first page of the feed for `filters` and the summary beside it. */
export async function loadDrops(
	filters: DropFilters,
	reads: DropsReads
): Promise<{ page: DropsPage; summary: DropsSummary }> {
	const [page, summary] = await Promise.all([
		reads.get<DropsPage>(DROPS_PATH, dropsApiQuery(filters)),
		reads.get<DropsSummary>(DROPS_SUMMARY_PATH),
	]);
	return { page, summary };
}

/**
 * The page's title, after the page's own reads for the same `filters` (the
 * same GETs, which a render makes once), so whatever makes the page a 404
 * makes this one too and the 404 keeps the title of every other 404.
 */
export async function dropsMetadata(
	filters: DropFilters,
	reads: DropsReads
): Promise<Metadata> {
	await loadDrops(filters, reads);
	return {
		description:
			"Items players found by luck or play on titan.tf: drops on the servers, unboxes, crafts and rewards.",
		title: "Recent drops",
	};
}
