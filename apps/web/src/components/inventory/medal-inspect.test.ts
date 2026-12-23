import { describe, expect, test } from "bun:test";
import { MEDAL_ITEMS } from "@hype/contracts/medal-items";

import { medalItemRequest } from "./medal-inspect";
import type { MedalSources } from "./medals/medal-catalog";

const SOURCES: MedalSources = {
	flair: null,
	levels: {
		battlepass: null,
		cards: null,
		career: 60,
		items: null,
		season: null,
	},
	progress: null,
	seasonList: [],
	seasons: null,
	tierOnly: true,
	years: null,
};

describe("Inspect on an Inventory medal (#1546)", () => {
	test("opens every medal there is on that medal", () => {
		for (const { id, name } of MEDAL_ITEMS) {
			const sheet = medalItemRequest(id, SOURCES, "You")?.sheet();
			expect(sheet?.selected).toBe(id);
			expect(sheet?.steps.find((step) => step.key === id)?.name).toBe(name);
		}
	});

	test("says whose it is and where they stand", () => {
		const sheet = medalItemRequest("career-2-1", SOURCES, "Scout")?.sheet();
		expect(sheet?.who).toBe("Scout");
		expect(sheet?.standing).toBe("career level 60");
		expect(sheet?.steps.find((s) => s.key === "career-2-1")?.earned).toBe(true);
	});

	test("an id that is no medal opens nothing", () => {
		expect(medalItemRequest("nope", SOURCES, "You")).toBeNull();
	});
});
