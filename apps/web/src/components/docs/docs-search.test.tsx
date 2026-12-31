/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { docsSearchKey } from "@/lib/docs/search-client";
import type { DocsSearchHit } from "@/lib/docs/shared";

import { DocsSearchResults } from "./docs-search";

const HIT: DocsSearchHit = {
	content: "Levels",
	id: "levels",
	type: "page",
	url: "/docs/levels",
};

const STATUS = /<p class="sr-only" role="status">([^<]*)<\/p>/;

function search(hits?: DocsSearchHit[]) {
	const client = new QueryClient();
	if (hits) {
		client.setQueryData(docsSearchKey("levels"), hits);
	}
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<DocsSearchResults query="levels" />
		</QueryClientProvider>
	);
}

describe("what the docs search tells a screen reader", () => {
	test("how many places it found", () => {
		const html = search([HIT, { ...HIT, id: "season", type: "text" }]);
		expect(html.match(STATUS)?.[1]).toBe("2 results.");
		expect(html).toContain('href="/docs/levels"');
	});

	test("one status at a time: searching, then nothing", () => {
		expect(search().match(STATUS)?.[1]).toBe("Searching…");
		const none = search([]);
		expect(none.match(STATUS)?.[1]).toBe("Nothing matches.");
		expect(none.split('role="status"')).toHaveLength(2);
		expect(none).toContain("Nothing in the docs matches");
	});
});
