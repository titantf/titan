/// <reference types="bun" />
// On a wide screen seven menus share one row: each shows about 16 letters.
import { expect, test } from "bun:test";

import { catalogFilters } from "./catalog-toolbar";
import { DEFAULT_LIST_STATE } from "./url-state";

const LONGEST = 16;

test("the availability filter shows each of its choices whole", () => {
	const filter = catalogFilters(
		{ qualities: [], seasons: [], types: [] },
		DEFAULT_LIST_STATE,
		() => undefined
	).find(({ label }) => label === "Availability");
	const names = ["now", "gone"].map((status) => filter?.display?.(status));
	expect(names).toEqual(["Obtainable now", "Not obtainable"]);
	for (const name of [filter?.anyLabel, ...names]) {
		expect(name?.length).toBeLessThanOrEqual(LONGEST);
	}
});
