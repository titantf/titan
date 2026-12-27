import { withHelpQuestions } from "@/lib/docs/help-questions";
import { namedPage, withNamedPages } from "@/lib/docs/named-pages";
import {
	DOCS_SEARCH_MAX_QUERY,
	type DocsSearchHit,
	normalizeSearchQuery,
	plainSnippet,
	searchLimit,
} from "@/lib/docs/shared";
import { docsSearch, docsSource } from "@/lib/docs/source";
import { askedFor } from "@/lib/search-question";

// Guides before the developer reference: one order for both docs searches.
import { rankResults } from "../../../../../../fumadocs/src/lib/search-rank";

/** The title of the docs page at `/docs/...`. */
const titleOf = (page: string) =>
	docsSource.getPage(page.split("/").slice(2))?.data.title;

const REFERENCE = /^\/docs\/(?:api|developer)(?:\/|$)/;

/** The guides by their title, for a word the index does not know as typed. */
const guides = docsSource
	.getPages()
	.filter(({ url }) => !REFERENCE.test(url))
	.map(({ data, url }) => namedPage(data.title, url));

/**
 * Full-text search of the docs: `/docs/search?query=jackpot`. A question the
 * old Help Center answered finds its docs page too. The index is built from
 * the pages once per server and only changes with a deploy, so answers may be
 * cached for a short while.
 */
export async function GET(request: Request): Promise<Response> {
	const params = new URL(request.url).searchParams;
	const query = normalizeSearchQuery(
		params.get("query")?.slice(0, DOCS_SEARCH_MAX_QUERY * 2)
	);
	if (!query) {
		return Response.json([] satisfies DocsSearchHit[]);
	}
	// The small words of a question are on every page (#2320).
	const asked = askedFor(query);
	const results = rankResults(await docsSearch.search(asked), asked);
	const hits: DocsSearchHit[] = results
		.map((result) => ({
			content: plainSnippet(result.content, asked),
			id: result.id,
			type: result.type,
			url: result.url,
		}))
		.filter((hit) => hit.content.length > 0);
	const found = withHelpQuestions(
		query,
		withNamedPages(asked, hits, guides),
		titleOf
	);
	return Response.json(found.slice(0, searchLimit(params.get("limit"))), {
		headers: { "Cache-Control": "public, max-age=300" },
	});
}
