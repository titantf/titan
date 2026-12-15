import { describe, expect, test } from "bun:test";

import { emptyCopy } from "./list-empty";

describe("why the server list is empty", () => {
	test("no servers at all wins over every filter", () => {
		const copy = emptyCopy({
			favorites: { here: 0, saved: 0 },
			filtered: true,
			total: 0,
		});
		expect(copy).toMatchObject({
			action: null,
			title: "No servers listed yet",
		});
	});

	test("without Favourites: the filters, or every server down", () => {
		expect(
			emptyCopy({ favorites: null, filtered: true, total: 4 })
		).toMatchObject({ action: "clear", title: "No server matches" });
		expect(
			emptyCopy({ favorites: null, filtered: false, total: 4 })
		).toMatchObject({ action: null, title: "No server is up" });
	});

	test("Favourites with none saved says how to add one", () => {
		const copy = emptyCopy({
			favorites: { here: 0, saved: 0 },
			filtered: true,
			total: 4,
		});
		expect(copy.title).toBe("No favourites yet");
		expect(copy.note).toContain("star");
		expect(copy.action).toBe("all");
	});

	test("Favourites with other filters on offers to clear them", () => {
		expect(
			emptyCopy({ favorites: { here: 2, saved: 2 }, filtered: true, total: 4 })
		).toMatchObject({ action: "clear", title: "No favourite matches" });
	});

	test("favourites elsewhere, or all of them down", () => {
		expect(
			emptyCopy({ favorites: { here: 0, saved: 3 }, filtered: false, total: 4 })
		).toMatchObject({ action: "all", title: "No favourites in this list" });
		const down = emptyCopy({
			favorites: { here: 2, saved: 3 },
			filtered: false,
			total: 4,
		});
		expect(down).toMatchObject({ action: "all", title: "No favourite is up" });
		expect(down.note).toContain("down below");
	});
});
