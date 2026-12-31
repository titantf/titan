/// <reference types="bun" />
// The leaderboards do not fit beside each other on any screen: the bar has
// the More button that holds the rest, and every board stays a link.
import { expect, test } from "bun:test";
import {
	PathnameContext,
	SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { SCOPE_PARAMS } from "./board-scope";
import { LeaderboardBar } from "./leaderboard-bar";
import { LEADERBOARD_NAV } from "./leaderboard-nav";

const LINK = /<a [^>]*>/g;
const MORE = /<button [^>]*data-more-tabs=""[^>]*>More</;

test("the leaderboards have a More button beside a link to every board", () => {
	const html = renderToStaticMarkup(
		<PathnameContext.Provider value="/leaderboards/couples">
			<SearchParamsContext.Provider value={new URLSearchParams()}>
				<LeaderboardBar items={LEADERBOARD_NAV} keepQuery={SCOPE_PARAMS} />
			</SearchParamsContext.Provider>
		</PathnameContext.Provider>
	);
	expect(html.match(LINK)).toHaveLength(LEADERBOARD_NAV.length);
	expect(html).toMatch(MORE);
});
