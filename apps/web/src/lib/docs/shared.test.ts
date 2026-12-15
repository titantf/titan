import { describe, expect, test } from "bun:test";

import { isOwnUrl, plainSnippet, sitePathOf } from "./shared";

const TABLE = [
	"| Game | Command | Stake |",
	"| ------- | :-------: | ------- |",
	"| Jackpot | `!jackpot`   | $0.10 to $5,000 |",
	"| Towers | `!towers` | $0.10 to $500 |",
].join("\n");

const TABLE_MARKS = /\||---/;

describe("plainSnippet", () => {
	test("drops Markdown marks, links and tags", () => {
		expect(
			plainSnippet("**Credits**: see the [item shop](/docs/economy) <br/> now")
		).toBe("Credits: see the item shop now");
	});

	test("shows the table row that has the searched word", () => {
		expect(plainSnippet(TABLE, "towers")).toBe(
			"Towers, !towers, $0.10 to $500"
		);
	});

	test("shows the first table row when no row has the word", () => {
		expect(plainSnippet(TABLE, "stake")).toBe(
			"Jackpot, !jackpot, $0.10 to $5,000"
		);
	});

	test("leaves no pipes or rule dashes from a table", () => {
		expect(plainSnippet(TABLE, "jackpot")).not.toMatch(TABLE_MARKS);
	});

	test("is empty for a bare tag", () => {
		expect(plainSnippet('<Figure name="getting-started" />')).toBe("");
	});

	test("keeps a sentence with a dash or a pipe that is not a table", () => {
		expect(plainSnippet("Type a | b\n- then press enter")).toBe(
			"Type a | b - then press enter"
		);
	});
});

describe("own links (#617)", () => {
	test("titan.tf and its subdomains are ours, third parties are not", () => {
		expect(isOwnUrl("https://titan.tf/leaderboards")).toBe(true);
		expect(isOwnUrl("https://docs.titan.tf/docs/api")).toBe(true);
		expect(isOwnUrl("https://universe.titan.tf/items")).toBe(true);
		expect(isOwnUrl("https://steamcommunity.com/groups/titantf")).toBe(false);
		expect(isOwnUrl("https://github.com/titantf/titan")).toBe(false);
		expect(isOwnUrl("https://nottitan.tf/")).toBe(false);
		expect(isOwnUrl("https://titan.tf.example.com/")).toBe(false);
		expect(isOwnUrl("/docs")).toBe(false);
	});

	test("a link to a page of this site becomes its path", () => {
		expect(sitePathOf("https://titan.tf/leaderboards/bounties")).toBe(
			"/leaderboards/bounties"
		);
		expect(sitePathOf("https://www.titan.tf/shop?tab=keys#top")).toBe(
			"/shop?tab=keys#top"
		);
		expect(sitePathOf("https://docs.titan.tf/docs/api")).toBeNull();
		expect(sitePathOf("https://discord.gg/titan")).toBeNull();
		expect(sitePathOf("/docs")).toBeNull();
	});
});
