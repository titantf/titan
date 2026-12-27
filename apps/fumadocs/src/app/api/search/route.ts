import { createFromSource } from "fumadocs-core/search/server";

import { guideAddress } from "@/lib/guide-address";
import { rankResults } from "@/lib/search-rank";
import { source } from "@/lib/source";

/** Results sent when the request sets no limit. */
const DEFAULT_LIMIT = 60;
/**
 * Hits ranked before the cut. The API reference is most of the index: with a
 * short list the guide a query is about could be cut before it is ranked.
 */
const RANKED_HITS = 3000;

const server = createFromSource(source);

export async function GET(request: Request) {
	const params = new URL(request.url).searchParams;
	const query = params.get("query");
	if (!query) {
		return Response.json([]);
	}
	const asked = Number(params.get("limit") ?? Number.NaN);
	const limit = Number.isInteger(asked) && asked > 0 ? asked : DEFAULT_LIMIT;
	const results = await server.search(query, {
		limit: RANKED_HITS,
		locale: params.get("locale"),
		tag: params.get("tag")?.split(","),
	});
	return Response.json(
		rankResults(results, query)
			.slice(0, limit)
			.map((result) => ({ ...result, url: guideAddress(result.url) }))
	);
}
