/// <reference types="bun" />
// When the next page of the block list does not load, the list says so and
// offers Retry (#6668).
import { expect, test } from "bun:test";
import {
	InfiniteQueryObserver,
	QueryClient,
	QueryClientProvider,
} from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { type BlockPage, blockKeys } from "@/components/social/block-queries";

import { BlockedPlayersList } from "./blocked-players";

/** A first page that has a next one (its own players are deleted accounts). */
const FIRST: BlockPage = { items: [], nextCursor: "next" };

/** A client with the first page; the list as drawn does not load again. */
function openList() {
	const client = new QueryClient({
		defaultOptions: { queries: { refetchOnMount: false, retry: false } },
	});
	client.setQueryData(blockKeys.list, {
		pageParams: [undefined],
		pages: [FIRST],
	});
	const draw = () =>
		renderToStaticMarkup(
			<QueryClientProvider client={client}>
				<BlockedPlayersList />
			</QueryClientProvider>
		);
	return { client, draw };
}

test("a list with a next page has Load more, and no error", () => {
	const page = openList().draw();
	expect(page).toContain("Load more");
	expect(page).not.toContain("load more players");
});

test("a next page that failed shows the error with Retry", async () => {
	const { client, draw } = openList();
	const list = new InfiniteQueryObserver(client, {
		getNextPageParam: (last: BlockPage) => last.nextCursor ?? undefined,
		initialPageParam: undefined as string | undefined,
		queryFn: (): Promise<BlockPage> =>
			Promise.reject(new Error("The site did not answer.")),
		queryKey: blockKeys.list,
	});
	const after = await list.fetchNextPage();
	expect(after.isFetchNextPageError).toBe(true);

	const page = draw();
	// The apostrophe of "Couldn't" is escaped in the markup.
	expect(page).toContain("load more players");
	expect(page).toContain("The site did not answer.");
	expect(page).toContain("Retry");
	// Retry takes the place of the button.
	expect(page).not.toContain("Load more");
});
