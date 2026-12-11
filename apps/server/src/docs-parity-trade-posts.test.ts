// The player docs page economy/trade-posts.mdx quotes the limits the server
// enforces. This keeps the page and the constants in step. Pure: no database.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
	TRADE_POST_BROADCAST_MINUTES,
	TRADE_POST_BUMP_MINUTES,
	TRADE_POST_EXPIRY_DAYS,
	TRADE_POST_MAX_HAS,
	TRADE_POST_MAX_OPEN,
	TRADE_POST_MAX_PENDING_OFFERS,
	TRADE_POST_MAX_POSTS_PER_ITEM,
	TRADE_POST_MAX_WANTS,
	TRADE_POST_NOTES_MAX,
} from "@hype/contracts/trade-post-limits";

const DOCS = join(import.meta.dir, "..", "..", "fumadocs", "content", "docs");
const page = readFileSync(join(DOCS, "economy", "trade-posts.mdx"), "utf8");
const plugin = readFileSync(
	join(
		import.meta.dir,
		"..",
		"..",
		"..",
		"game",
		"tf",
		"addons",
		"sourcemod",
		"scripting",
		"titan-chat",
		"posts.sp"
	),
	"utf8"
);

describe("docs: economy/trade-posts.mdx", () => {
	test("quotes the limits of the contract", () => {
		for (const line of [
			`| Has | Up to **${TRADE_POST_MAX_HAS}** items`,
			`| Wants | Up to **${TRADE_POST_MAX_WANTS}** things`,
			`up to **${TRADE_POST_NOTES_MAX}** characters`,
			`At most **${TRADE_POST_MAX_OPEN}** open posts per player`,
			`at most **${TRADE_POST_MAX_POSTS_PER_ITEM}** of your open posts`,
			`once every **${TRADE_POST_BUMP_MINUTES} minutes**`,
			`not bumped for **${TRADE_POST_EXPIRY_DAYS} days**`,
			`**${TRADE_POST_MAX_PENDING_OFFERS}** pending offer per post`,
			`once every **${TRADE_POST_BROADCAST_MINUTES} minutes** per server`,
		]) {
			expect(page).toContain(line);
		}
	});

	test("the game plugin uses the same broadcast cooldown", () => {
		expect(plugin).toContain(
			`#define POSTS_COOLDOWN ${TRADE_POST_BROADCAST_MINUTES * 60}`
		);
	});

	test("the page has no em dash and names the Marketplace, not the old name", () => {
		expect(page).not.toContain("—");
		expect(page).not.toContain("Black Market");
	});
});
