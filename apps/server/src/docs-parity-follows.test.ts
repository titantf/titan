// The activity feed docs page quotes the follow rules: each number on it is
// compared with the constant the server enforces (docs/CONVENTIONS.md
// "Runtime testing"). Pure: no database. Kept apart from docs-parity.test.ts,
// which is at its line budget.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { FOLLOW_MAX } from "@hype/contracts/follows";
import { FEED_SCOPES } from "@hype/contracts/news";

import { FOLLOW_NOTICE_GAP_MS } from "./services/social/follows";
import { POST_BELL_GAP_MS } from "./services/social/post-bells/run";

const page = readFileSync(
	join(
		import.meta.dir,
		"../../fumadocs/content/docs/community/activity-feed.mdx"
	),
	"utf8"
).replaceAll("\r\n", "\n");

describe("activity feed docs quote the follow rules", () => {
	test("the follow limit", () => {
		expect(page).toContain(
			`You can follow up to **${FOLLOW_MAX.toLocaleString("en-US")} players**.`
		);
	});

	test("one 'followed you' notification a day per follower", () => {
		expect(FOLLOW_NOTICE_GAP_MS).toBe(24 * 60 * 60 * 1000);
		expect(page).toContain("at most **once a day** from the same player");
	});

	test("one notification an hour for a player's new posts", () => {
		expect(POST_BELL_GAP_MS).toBe(60 * 60 * 1000);
		expect(page).toContain("at most **once an hour** per player");
	});

	test("the feed has the tabs and filters the page names", () => {
		for (const scope of ["foryou", "trending", "all", "guild"] as const) {
			expect(FEED_SCOPES).toContain(scope);
		}
		expect(page).toContain(
			"**For You**, **Trending**, **Recent** and **Guild**"
		);
		for (const scope of ["following", "users", "news"] as const) {
			expect(FEED_SCOPES).toContain(scope);
		}
		expect(page).toContain("**Everyone**, **Following** or **My Guild**");
	});
});
