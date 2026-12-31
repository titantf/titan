import { describe, expect, test } from "bun:test";

import { showLitRow } from "./use-lit-row";

/** A cmdk list of one group: which parts were scrolled to, in order. */
function list(lit: "first" | "other" | "none") {
	const shown: string[] = [];
	const part = (name: string) => ({
		scrollIntoView: () => shown.push(name),
	});
	const row: Record<string, unknown> = {
		...part("row"),
		closest: () => ({ querySelector: () => part("heading") }),
	};
	row.parentElement = { firstElementChild: lit === "first" ? row : null };
	const root = { querySelector: () => (lit === "none" ? null : row) };
	return { root: root as unknown as ParentNode, shown };
}

describe("showLitRow", () => {
	test("brings the lit row into view", () => {
		const { root, shown } = list("other");
		showLitRow(root);
		expect(shown).toEqual(["row"]);
	});

	test("brings the heading along with a group's first row", () => {
		const { root, shown } = list("first");
		showLitRow(root);
		expect(shown).toEqual(["heading", "row"]);
	});

	test("does nothing where no row is lit", () => {
		const { root, shown } = list("none");
		showLitRow(root);
		showLitRow(null);
		expect(shown).toEqual([]);
	});
});
