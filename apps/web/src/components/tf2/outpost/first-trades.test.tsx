/// <reference types="bun" />
// The open trades are in the first HTML (#1459): what the server read has to be
// under the same keys the lists ask for, or the page opens with bars again.
import { expect, test } from "bun:test";
import type { Listing } from "@hype/contracts/tf2-trading";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { type FirstAnswers, FirstTrades } from "./first-trades";
import { SAMPLE_TRADE } from "./outpost-sample";
import { BothTrades } from "./outpost-titan";
import type { Bookmarks } from "./use-bookmarks";

const STEAM_ID = "76561198000000001";
const TRADE: Listing = {
	...SAMPLE_TRADE,
	owner: { ...SAMPLE_TRADE.owner, name: "Hat Collector", steamId: STEAM_ID },
};
const TRADES = { items: [TRADE], nextCursor: null };
const POSTS = { items: [], nextCursor: null };
const SCORES = {
	players: {
		[STEAM_ID]: {
			negative: 0,
			neutral: 0,
			positive: 12,
			score: 12,
			trades: 30,
		},
	},
};
const bookmarks: Bookmarks = {
	count: 0,
	has: () => false,
	local: [],
	signedIn: false,
	toggle: () => undefined,
};

const page = (answers: FirstAnswers) =>
	renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<QueryClientProvider client={new QueryClient()}>
				<FirstTrades {...answers}>
					<BothTrades
						bookmarks={bookmarks}
						empty={<p>No open trades</p>}
						meId={null}
						q=""
					/>
				</FirstTrades>
			</QueryClientProvider>
		</AppRouterContext.Provider>
	);

test("the first HTML has the trades and their traders' scores", () => {
	const html = page({ posts: POSTS, scores: SCORES, trades: TRADES });
	expect(html).toContain("Hat Collector");
	expect(html).toContain("Trade score +12");
});

test("no trades at all is said at once", () => {
	const none = { items: [], nextCursor: null };
	const html = page({ posts: POSTS, scores: null, trades: none });
	expect(html).toContain("No open trades");
});

test("a list the server did not get is still loading", () => {
	const html = page({ posts: null, scores: null, trades: TRADES });
	expect(html).not.toContain("Hat Collector");
	expect(html).not.toContain("No open trades");
});
