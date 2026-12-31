// Games of chance and chests are 18+ on the web: for a player who said they
// are under 18 (useFlags reads `minor` from useIsMinor) the menu shows the
// Arcade with only Titan Farm, The Climb, the Australium Mine, The Old Pond and,
// in December, Smissmas Sleigh Run (#1753), without
// Giveaways, and the landing leaves out its "Risk it" chapter. The pages of each game of
// chance 404 through ChanceGames in the layout of its folder.
import { describe, expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { isAdult, isAgeConfirmed, isMinor } from "@hype/contracts/age";
import { defaultFeatureFlags } from "@hype/contracts/flag-registry";

import { visibleChapters } from "@/components/landing/chapters";
import { isNavVisible, navGroups } from "@/config/nav";

const entry = (href: string) =>
	navGroups.flatMap((g) => g.items).find((i) => i.href === href);
const arcadeEntry = entry("/arcade");
const giveawaysEntry = entry("/arcade/giveaways");
const ARCADE_PAGES = join(import.meta.dir, "../../app/(site)/arcade");
/** Neither a stake nor a draw: open to every player. */
const OPEN_GAMES = ["climb", "farm", "fishing", "mine", "sleigh"];
const isGated = (folder: string) => {
	const layout = join(ARCADE_PAGES, folder, "layout.tsx");
	return (
		existsSync(layout) && readFileSync(layout, "utf8").includes("<ChanceGames")
	);
};

describe("arcade 18+ rule on the web", () => {
	test("minors see the games without a stake in the Arcade, no game of chance", () => {
		// Bingo (#220), roulette, blackjack, poker (#848), crash (#155), Hold the
		// Beat (#210), Mines, Plinko and Slide (#6313), the mine and the pond have
		// their own switches, off at first.
		const adult = {
			...defaultFeatureFlags(),
			bingo: true,
			blackjack: true,
			crash: true,
			fishing: true,
			mine: true,
			mines: true,
			minor: false,
			plinko: true,
			poker: true,
			rhythm: true,
			roulette: true,
			sleigh: true,
			slide: true,
		};
		const minor = { ...adult, minor: true };
		const games = arcadeEntry?.children ?? [];
		for (const viewer of [null, { role: "admin" }]) {
			expect(arcadeEntry && isNavVisible(arcadeEntry, viewer, minor)).toBe(
				true
			);
			expect(
				games
					.filter((game) => isNavVisible(game, viewer, minor))
					.map((game) => game.href)
			).toEqual([
				"/arcade/sleigh",
				"/arcade/farm",
				"/arcade/climb",
				"/arcade/mine",
				"/arcade/fishing",
			]);
		}
		expect(games.every((game) => isNavVisible(game, null, adult))).toBe(true);
		// Smissmas Sleigh Run is only in the menu in December (#2046).
		expect(
			games
				.filter(
					(game) => !isNavVisible(game, null, { ...adult, sleigh: false })
				)
				.map((game) => game.href)
		).toEqual(["/arcade/sleigh"]);
	});

	test("every game folder but the open games has the 18+ gate", () => {
		const open = readdirSync(ARCADE_PAGES, { withFileTypes: true })
			.filter((folder) => folder.isDirectory())
			.map((folder) => folder.name)
			.filter((name) => !isGated(name));
		expect(open.sort()).toEqual(OPEN_GAMES);
	});

	test("every game of chance says winnings can't be withdrawn (#5104)", () => {
		const read = (path: string) =>
			readFileSync(join(import.meta.dir, "../..", path), "utf8");
		const without = readdirSync(ARCADE_PAGES)
			.filter(isGated)
			.filter((name) =>
				read(`app/(site)/arcade/${name}/layout.tsx`).includes("note={false}")
			);
		// Hold the Beat is a game of skill; Fort Fortune has the line on its machine.
		expect(without.sort()).toEqual(["fortune", "rhythm"]);
		for (const path of [
			"app/(site)/arcade/page.tsx",
			"app/(site)/arcade/fortune/page.tsx",
			"components/arcade/fortune/fortune-machine.tsx",
			"components/commerce/withdraw/withdraw-items.tsx",
			"components/inventory/chest-contents.tsx",
			"components/inventory/chest-opener.tsx",
		]) {
			expect(read(path)).toContain("<WinningsNote");
		}
	});

	test("the Giveaways entry follows its page: hidden for minors (#1523)", () => {
		const adult = { ...defaultFeatureFlags(), minor: false };
		expect(giveawaysEntry && isNavVisible(giveawaysEntry, null, adult)).toBe(
			true
		);
		const minor = { ...adult, minor: true };
		expect(giveawaysEntry && isNavVisible(giveawaysEntry, null, minor)).toBe(
			false
		);
	});

	test("the landing leaves out the arcade chapter for a minor", () => {
		expect(visibleChapters(true).map((c) => c.id)).toContain("risk-it");
		expect(visibleChapters(true, false).map((c) => c.id)).toEqual([
			"play",
			"earn",
			"belong",
		]);
	});
});

describe("age brackets", () => {
	test("who may use the site, and who sees the 18+ features", () => {
		expect(
			[null, "under16", "16plus", "under18", "18plus"].map(isAgeConfirmed)
		).toEqual([false, false, true, true, true]);
		expect(
			[null, "under16", "16plus", "under18", "18plus"].map(isMinor)
		).toEqual([false, true, false, true, false]);
		expect([null, "16plus", "under18", "18plus"].map(isAdult)).toEqual([
			false,
			false,
			false,
			true,
		]);
	});
});
