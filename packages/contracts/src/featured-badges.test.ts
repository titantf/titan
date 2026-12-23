import { describe, expect, test } from "bun:test";

import { featuredBadgeId, parseFeaturedBadge } from "./featured-badges";

describe("featured badges (#1430)", () => {
	test("an id reads back as what it was made of", () => {
		expect(parseFeaturedBadge(featuredBadgeId("medal", "career-1-2"))).toEqual({
			key: "career-1-2",
			kind: "medal",
		});
		expect(parseFeaturedBadge("level:team")).toEqual({
			key: "team",
			kind: "level",
		});
	});

	test("anything else is no badge", () => {
		for (const id of ["", "coin:", "career-1-2", "item:abc", "coin:A b"]) {
			expect(parseFeaturedBadge(id)).toBeNull();
		}
	});
});
