/// <reference types="bun" />
// A link into the inventory while the inventory is open already (#4652).
import { describe, expect, test } from "bun:test";

import { linkedFilters } from "./use-linked-filters";

const HAT = "a".repeat(24);
const asked = (query: string, now = { fresh: false, item: "" }) =>
	linkedFilters(new URLSearchParams(query), now);

describe("a link into the open inventory", () => {
	test("one item: that item, without the filters used before", () => {
		const filters = asked(`item=${HAT}`, { fresh: true, item: "" });
		expect(filters).toMatchObject({ fresh: false, item: HAT, search: "" });
	});

	test("what is new: all of it, not the one item listed before", () => {
		const filters = asked("new=1", { fresh: false, item: HAT });
		expect(filters).toMatchObject({ fresh: true, item: "" });
	});

	test("an address the page wrote itself changes nothing", () => {
		expect(asked(`item=${HAT}&q=ha`, { fresh: false, item: HAT })).toBeNull();
		expect(asked("new=1&q=ha", { fresh: true, item: "" })).toBeNull();
		expect(asked("q=hat&category=Chest")).toBeNull();
	});

	test("an item that is not one is no link", () => {
		expect(asked("item=hat")).toBeNull();
	});
});
