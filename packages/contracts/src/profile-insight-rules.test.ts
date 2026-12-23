// Rules of profile insights (#924): where a view came from, how links are
// written down, and the sentence over the numbers.
import { describe, expect, test } from "bun:test";

import { bareLink, insightSummary, viewSource } from "./profile-insight-rules";

const NOWHERE = { from: null, referrer: null };

describe("where a view came from", () => {
	const from = (path: string) =>
		viewSource({ path, shell: null, start: NOWHERE });

	test("the page of the site it was opened from", () => {
		expect(from("/")).toBe("feed");
		expect(from("/activity/abc")).toBe("feed");
		expect(from("/u/76561198300000001")).toBe("profile");
		expect(from("/search")).toBe("search");
		expect(from("/guilds/FIX")).toBe("guild");
		expect(from("/leaderboards")).toBe("other");
	});

	test("on the first page of a visit, the way in", () => {
		const start = (tag: string | null, referrer: string | null) =>
			viewSource({
				path: null,
				shell: null,
				start: { from: tag, referrer },
			});
		expect(start("discord", null)).toBe("discord");
		expect(start("nonsense", null)).toBe("other");
		expect(start(null, "discord.com")).toBe("discord");
		expect(start(null, "notdiscord.com")).toBe("outside");
		expect(start(null, "www.google.com")).toBe("outside");
		expect(start(null, null)).toBe("other");
	});

	test("the launcher and the game count as themselves", () => {
		expect(viewSource({ path: "/", shell: "launcher", start: NOWHERE })).toBe(
			"launcher"
		);
		expect(viewSource({ path: null, shell: "game", start: NOWHERE })).toBe(
			"game"
		);
	});
});

test("a link without its scheme and last slash; no other schemes", () => {
	expect(bareLink("https://Example.com/me/")).toBe("example.com/me");
	expect(bareLink("www.example.com")).toBe("www.example.com");
	expect(bareLink("mailto:me@example.com")).toBeNull();
	expect(bareLink("not a link")).toBeNull();
});

describe("the sentence", () => {
	const say = (
		value: number,
		previous: number | null,
		more: { followers?: number; others?: number; range?: "30d" | "all" } = {}
	) => {
		const { followers = 0, others = 0, range = "30d" } = more;
		const none = { previous: null, value: 0 };
		return insightSummary({
			range,
			totals: {
				interactions: none,
				netFollowers: none,
				viewers: none,
				views: { previous, value },
			},
			viewers: { countries: [], followers, hours: [], others, sources: [] },
		});
	};

	test("compares with the days before", () => {
		expect(say(150, 100, { followers: 90, others: 20 })).toBe(
			"Views are up 50% on the 30 days before, mostly from followers."
		);
		expect(say(50, 100, { others: 40 })).toBe(
			"Views are down 50% on the 30 days before, mostly from people who don't follow."
		);
		expect(say(100, 100)).toBe("Views are level with the 30 days before.");
	});

	test("without anything to compare it only counts", () => {
		expect(say(0, null)).toBe("No views in the last 30 days.");
		expect(say(1, null)).toBe("1 view in the last 30 days.");
		expect(say(5, 0)).toBe(
			"5 views in the last 30 days, after none in the 30 days before."
		);
		expect(say(12, null, { range: "all" })).toBe("12 views so far.");
		expect(say(0, null, { range: "all" })).toBe("No views yet.");
	});
});
