/// <reference types="bun" />
// The forum tabs do not fit on a tablet or a phone: the bar has the More
// button that holds the rest, and every tab stays a link in the page.
import { expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { PathnameContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { ForumFeedSubNav } from "./forum-mobile-nav";

const LINK = /<a [^>]*>/g;
const MORE = /<button [^>]*data-more-tabs=""[^>]*>More</;

test("the forum tabs have a More button beside all ten links", () => {
	const html = renderToStaticMarkup(
		<QueryClientProvider client={new QueryClient()}>
			<PathnameContext.Provider value="/forum/archive">
				<ForumFeedSubNav activeCategory={null} activeFeed="archive" />
			</PathnameContext.Provider>
		</QueryClientProvider>
	);
	expect(html.match(LINK)).toHaveLength(10);
	expect(html).toMatch(MORE);
});
