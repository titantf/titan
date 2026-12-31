/// <reference types="bun" />

// A list whose first page could not be read says so and offers Retry. It used
// to say that there was nothing to show.
import { afterEach, describe, expect, test } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { CursorList, useCursorList } from "./cursor-list";

type List = ReturnType<typeof useCursorList<string>>;

const html = (
	query: {
		data?: { pages: unknown[] };
		error: Error | null;
		hasNextPage?: boolean;
	},
	items: string[] = []
) =>
	renderToStaticMarkup(
		<CursorList
			emptyDescription="Finished rounds show up here."
			emptyTitle="No finished rounds"
			errorTitle="The history did not load"
			list={
				{
					first: undefined,
					items,
					query: { isPending: false, refetch: () => undefined, ...query },
				} as unknown as List
			}
		>
			{(rows) => rows.join(", ")}
		</CursorList>
	);

describe("CursorList", () => {
	test("says that the first page did not load, with a Retry button", () => {
		const page = html({ error: new Error("The site did not answer.") });
		expect(page).toContain("The history did not load");
		expect(page).toContain("Retry");
		expect(page).not.toContain("No finished rounds");
	});

	test("says that there is nothing when an empty page did load", () => {
		const page = html({ data: { pages: [{ items: [] }] }, error: null });
		expect(page).toContain("No finished rounds");
		expect(page).not.toContain("Retry");
	});

	test("has Load more while there are older entries, also without a sample", () => {
		const data = { pages: [{ items: ["one"], nextCursor: "next" }] };
		const more = html({ data, error: null, hasNextPage: true }, ["one"]);
		expect(more).toContain("one");
		expect(more).toContain("Load more");
		const last = html({ data, error: null, hasNextPage: false }, ["one"]);
		expect(last).toContain("one");
		expect(last).not.toContain("Load more");
	});
});

describe("a first page from the server", () => {
	const KEY = ["a-game", "history"];
	const PAGE = { items: ["one", "two"], nextCursor: "next" };
	const realFetch = globalThis.fetch;

	afterEach(() => {
		globalThis.fetch = realFetch;
	});

	function History() {
		const list = useCursorList<string>({
			initial: PAGE,
			path: "/api/a-game/history",
			queryKey: KEY,
		});
		return <p>{list.items.join(", ")}</p>;
	}

	// It used to go away, with "Couldn't load" in its place (#5588).
	test("stays when the next read fails", async () => {
		globalThis.fetch = (() =>
			Promise.resolve(
				Response.json(
					{ error: { code: "DOWN", message: "Down." } },
					{ status: 500 }
				)
			)) as unknown as typeof fetch;
		const client = new QueryClient({
			defaultOptions: { queries: { retry: false } },
		});
		renderToStaticMarkup(
			<QueryClientProvider client={client}>
				<History />
			</QueryClientProvider>
		);
		const query = client.getQueryCache().find({ queryKey: KEY });
		// Old from the start, so the page reads it again when it opens.
		expect(query?.isStaleByTime(15_000)).toBe(true);
		await query?.fetch().catch(() => undefined);
		expect(query?.state.status).toBe("error");
		expect(query?.state.data).toEqual({
			pageParams: [undefined],
			pages: [PAGE],
		});
		client.clear();
	});
});
