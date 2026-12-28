/// <reference types="bun" />

// On a phone "Reset" and "Choose everything" sat beside the search and left
// its hint half a word. The search now keeps its room and they wrap.

import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { ListBar, SearchRow } from "./list-bar";

const ROW = /<div class="flex flex-wrap items-center gap-2">/;
const ROOM = /<div class="flex min-w-52 flex-1"><div class="[^"]*flex-1/;

const search = {
	onChange: () => undefined,
	placeholder: "Search name or type",
	value: "",
};

describe("a search with buttons beside it", () => {
	test("keeps room for its hint and lets the buttons wrap", () => {
		const html = renderToStaticMarkup(
			<SearchRow search={search}>
				<button type="button">Choose everything</button>
			</SearchRow>
		);
		expect(html).toMatch(ROW);
		expect(html).toMatch(ROOM);
		expect(html.indexOf("Choose everything")).toBeGreaterThan(
			html.indexOf("Search name or type")
		);
	});

	test("is the row of every list's bar", () => {
		const html = renderToStaticMarkup(
			<ListBar
				action={<button type="button">Reset</button>}
				filters={[]}
				onClear={() => undefined}
				search={search}
			/>
		);
		expect(html).toMatch(ROW);
		expect(html).toMatch(ROOM);
		expect(html).toContain("Reset");
	});

	test("has no empty place where the list has no search", () => {
		const html = renderToStaticMarkup(
			<SearchRow className="md:hidden">Filters</SearchRow>
		);
		expect(html).toContain("md:hidden");
		expect(html).not.toContain("min-w-52");
	});
});
