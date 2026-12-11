import { createFromSource } from "fumadocs-core/search/server";

import { rankResults } from "@/lib/search-rank";
import { source } from "@/lib/source";

const server = createFromSource(source);

export async function GET(request: Request) {
	const params = new URL(request.url).searchParams;
	const query = params.get("query");
	if (!query) {
		return Response.json([]);
	}
	const limit = Number(params.get("limit") ?? Number.NaN);
	const results = await server.search(query, {
		limit: Number.isInteger(limit) ? limit : undefined,
		locale: params.get("locale"),
		tag: params.get("tag")?.split(","),
	});
	return Response.json(rankResults(results, query));
}
