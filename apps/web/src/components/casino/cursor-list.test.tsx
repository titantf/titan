/// <reference types="bun" />

// A list whose first page could not be read says so and offers Retry. It used
// to say that there was nothing to show.
import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { CursorList, type useCursorList } from "./cursor-list";

type List = ReturnType<typeof useCursorList<string>>;

const html = (query: { data?: { pages: unknown[] }; error: Error | null }) =>
	renderToStaticMarkup(
		<CursorList
			emptyDescription="Finished rounds show up here."
			emptyTitle="No finished rounds"
			errorTitle="The history did not load"
			list={
				{
					first: undefined,
					items: [],
					query: { isPending: false, refetch: () => undefined, ...query },
				} as unknown as List
			}
		>
			{(items) => items.join(", ")}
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
});
