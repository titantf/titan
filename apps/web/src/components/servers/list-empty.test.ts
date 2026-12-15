import { describe, expect, test } from "bun:test";

import { emptyCopy } from "./list-empty";

const NONE = {
	elsewhere: 0,
	line: "No server is up right now",
	statusKnown: true,
};

describe("why the server list is empty", () => {
	test("no servers at all wins over every filter", () => {
		const copy = emptyCopy({
			favorites: { here: 0, saved: 0 },
			filtered: true,
			none: NONE,
			total: 0,
		});
		expect(copy).toMatchObject({
			action: null,
			title: "No servers listed yet",
		});
	});

	test("without Favourites: the filters, or every server down", () => {
		expect(
			emptyCopy({ favorites: null, filtered: true, none: NONE, total: 4 })
		).toMatchObject({ action: "clear", title: "No server matches" });
		expect(
			emptyCopy({ favorites: null, filtered: false, none: NONE, total: 4 })
		).toMatchObject({ action: null, title: "No server is up" });
	});

	test("Favourites with none saved says how to add one", () => {
		const copy = emptyCopy({
			favorites: { here: 0, saved: 0 },
			filtered: true,
			none: NONE,
			total: 4,
		});
		expect(copy.title).toBe("No favourites yet");
		expect(copy.note).toContain("star");
		expect(copy.action).toBe("all");
	});

	test("Favourites with other filters on offers to clear them", () => {
		expect(
			emptyCopy({
				favorites: { here: 2, saved: 2 },
				filtered: true,
				none: NONE,
				total: 4,
			})
		).toMatchObject({ action: "clear", title: "No favourite matches" });
	});

	test("favourites elsewhere, or all of them down", () => {
		expect(
			emptyCopy({
				favorites: { here: 0, saved: 3 },
				filtered: false,
				none: NONE,
				total: 4,
			})
		).toMatchObject({ action: "all", title: "No favourites in this list" });
		const down = emptyCopy({
			favorites: { here: 2, saved: 3 },
			filtered: false,
			none: NONE,
			total: 4,
		});
		expect(down).toMatchObject({ action: "all", title: "No favourite is up" });
		expect(down.note).toContain("down below");
	});

	test("a region page with nothing up counts the servers elsewhere", () => {
		const none = {
			...NONE,
			elsewhere: 2,
			line: "No server is up in Southeast Asia right now",
		};
		for (const total of [0, 3]) {
			const copy = emptyCopy({ favorites: null, filtered: false, none, total });
			expect(copy.title).toBe(none.line);
			expect(copy.note).toBe("Elsewhere 2 servers are up.");
		}
	});

	test("a stopped status check never says that a server is down", () => {
		const none = { ...NONE, line: "Not updating", statusKnown: false };
		for (const favorites of [null, { here: 2, saved: 2 }]) {
			for (const filtered of [true, false]) {
				const copy = emptyCopy({ favorites, filtered, none, total: 4 });
				expect(copy.title).toBe("Not updating");
				expect(copy.note).not.toContain("down");
			}
		}
		expect(
			emptyCopy({
				favorites: { here: 0, saved: 0 },
				filtered: false,
				none,
				total: 4,
			}).title
		).toBe("No favourites yet");
	});
});
