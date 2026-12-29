/// <reference types="bun" />
// The bar of the ticked rows lies over the list: words of the list showed
// through it, and on a phone the round plus button covered "Clear selection".
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";

import { BulkBar } from "../items/bulk-actions";
import { BulkActionBar } from "./bulk-bar";
import type { BulkSelection } from "./use-bulk-selection";

const nothing = () => undefined;

const picked = (count: number): BulkSelection => ({
	allMatching: false,
	clear: nothing,
	count,
	ids: Array.from({ length: count }, (_, at) => `pet-${at}`),
	isPicked: () => true,
	page: "some",
	selectAllMatching: nothing,
	setPage: nothing,
	toggle: nothing,
	total: 9,
});

const shared = (count: number) =>
	renderToStaticMarkup(
		<BulkActionBar
			actions={[{ icon: null, id: "feed", label: "Feed one meal" }]}
			noun="pet"
			onAction={nothing}
			selection={picked(count)}
		/>
	);

const BARS = [
	["lists", shared(2)],
	[
		"staff items",
		renderToStaticMarkup(
			<BulkBar count={2} onAction={nothing} onClear={nothing} />
		),
	],
] as const;

const TOOLBAR = /<div[^>]*role="toolbar"[^>]*>/;

test.each(BARS)("%s: solid, and the corner makes room", (_, html) => {
	const bar = html.match(TOOLBAR)?.[0] ?? "";
	expect(bar).toContain("bg-popover");
	expect(bar).not.toContain("bg-tint");
	expect(bar).toContain("data-bottom-bar");
	expect(html).toContain("2 ");
	expect(html).toContain("selected");
});

test("no bar without a ticked row", () => {
	expect(shared(0)).toBe("");
});
