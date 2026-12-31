/// <reference types="bun" />
// A failed load of the friends' wishlists says so in the gift shop (#5608).
import { expect, test } from "bun:test";
import type { FriendWishlists } from "@hype/contracts/wishlist";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { ME_QUERY_KEY } from "@/lib/live/query-keys";

import { FriendsWishlists } from "./friends-wishlists";
import { WISHLIST_KEY } from "./use-wishlist";

const KEY = [...WISHLIST_KEY, "friends"];

/** The section for a player whose load ended as `state` says. */
function draw(state: { data?: FriendWishlists; error?: Error }, me: unknown) {
	const client = new QueryClient({
		// The failed load is shown as it is, not started again.
		defaultOptions: { queries: { retryOnMount: false } },
	});
	client.setQueryData(ME_QUERY_KEY, me);
	client
		.getQueryCache()
		.build(client, { queryKey: KEY })
		.setState({
			data: state.data,
			error: state.error ?? null,
			status: state.error ? "error" : "success",
		});
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<FriendsWishlists />
		</QueryClientProvider>
	);
}

const ME = { user: { id: "me" } };

test("a failed load offers Retry", () => {
	const out = draw({ error: new Error("busy") }, ME);
	expect(out).toContain("load your friends");
	expect(out).toContain("Retry");
});

test("no friend with a list, or nobody signed in: nothing", () => {
	expect(draw({ data: { friends: [] } }, ME)).toBe("");
	expect(draw({ error: new Error("busy") }, null)).toBe("");
});
