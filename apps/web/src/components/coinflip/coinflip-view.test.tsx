/// <reference types="bun" />
// A coinflip that is cancelled or runs out is deleted. A page that was open on
// it must not go on showing an open lobby with the stake still in it.
import { describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
	AppRouterContext,
	type AppRouterInstance,
} from "next/dist/shared/lib/app-router-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";

import { ApiError } from "@/lib/api-client";
import { coinflipDetailKey, ME_QUERY_KEY } from "@/lib/live/query-keys";

import { CoinflipView } from "./coinflip-view";
import type { CoinflipDetail } from "./types";

const HOST = "65f000000000000000000001";
const OTHER = "65f000000000000000000002";
const OPEN: CoinflipDetail = {
	coins: 50,
	commentCount: 0,
	createdAt: "2026-01-01T00:00:00.000Z",
	ended: false,
	endedAt: null,
	hash: "hash",
	host: {
		avatar: "",
		name: "Scout",
		nameColor: "",
		steamId: "76561198000000001",
		userId: HOST,
	},
	hostItems: [],
	hostSide: 1,
	hostSum: 0,
	id: "65f000000000000000000003",
	number: 7,
	participant: null,
	participantItems: [],
	participantSide: 2,
	participantSum: 0,
	publicSeed: "seed",
	serverSeed: null,
	total: 0,
	winner: null,
	winningSide: null,
};

/** The page of a loaded open flip, after a reload that failed with `error`. */
async function pageAfter(error: Error | null, viewer: string) {
	const client = new QueryClient();
	const queryKey = coinflipDetailKey(OPEN.number);
	client.setQueryData(ME_QUERY_KEY, {
		balances: { luckycoins: 100 },
		user: { id: viewer },
	});
	client.setQueryData(queryKey, OPEN, { updatedAt: 1 });
	if (error) {
		await client
			.fetchQuery({
				queryFn: () => Promise.reject(error),
				queryKey,
				retry: false,
			})
			.catch(() => undefined);
	}
	return renderToStaticMarkup(
		<AppRouterContext.Provider value={{} as AppRouterInstance}>
			<QueryClientProvider client={client}>
				<CoinflipView initial={null} number={OPEN.number} />
			</QueryClientProvider>
		</AppRouterContext.Provider>
	);
}

const deleted = new ApiError(404, "NOT_FOUND", "Coinflip lobby not found.");

describe("the page of an open coinflip", () => {
	test("offers its host to cancel and others to join", async () => {
		expect(await pageAfter(null, HOST)).toContain("return coins");
		expect(await pageAfter(null, OTHER)).toContain("Join as Blue");
	});

	test("says the flip is over and paid back once it is deleted", async () => {
		const host = await pageAfter(deleted, HOST);
		expect(host).toContain("#7 is no longer open. You got back what you put");
		expect(host).not.toContain("return coins");
		const other = await pageAfter(deleted, OTHER);
		expect(other).toContain("The host got back what they put in.");
		expect(other).not.toContain("Join as Blue");
	});

	test("stays as it is when a reload fails for another reason", async () => {
		const broken = new ApiError(500, "INTERNAL", "Something went wrong.");
		expect(await pageAfter(broken, OTHER)).toContain("Join as Blue");
	});
});
