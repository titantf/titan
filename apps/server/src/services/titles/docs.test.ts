// The player docs quote the titles' rules: names, minimums, the region
// owner's boost and its fair comparison. Change the catalogue and the pages
// together.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
	PLAYER_REGIONS,
	playerRegionName,
} from "@hype/contracts/player-regions";
import {
	DAILY_TITLES,
	REGION_OWNER_BOOST_NAME,
	REGION_OWNER_MIN_SECONDS,
	REGION_OWNER_XP_BOOST_PCT,
} from "@hype/contracts/titles-catalog";

const DOCS = join(import.meta.dir, "../../../../fumadocs/content/docs");
const doc = (name: string) =>
	readFileSync(join(DOCS, name), "utf8").replace(/\r\n/gu, "\n");

describe("community/titles.mdx", () => {
	const page = doc("community/titles.mdx");

	test("every daily title is listed with its minimum", () => {
		for (const def of DAILY_TITLES) {
			const row = page
				.split("\n")
				.find((line) => line.startsWith(`| **${def.name}** |`));
			expect(row, def.name).toBeDefined();
			expect(row?.trimEnd().endsWith(`| ${def.minimumText} |`), def.name).toBe(
				true
			);
		}
		expect(page).toContain(`has ${numberWord(DAILY_TITLES.length)} titles`);
	});

	test("the region owner's boost, minimum and fair comparison", () => {
		expect(page).toContain(`**+${REGION_OWNER_XP_BOOST_PCT}%** XP in game`);
		expect(page).toContain(
			`divided by ${(100 + REGION_OWNER_XP_BOOST_PCT) / 100} first`
		);
		expect(page).toContain(
			`at least **${REGION_OWNER_MIN_SECONDS / 3600} hours** played`
		);
		for (const region of PLAYER_REGIONS) {
			expect(page).toContain(playerRegionName(region.id));
		}
	});

	test("timing, ties and what a revoke does", () => {
		expect(page).toContain("**00:00 UTC**");
		expect(page).toContain("Monday 00:00 UTC to the next Monday");
		expect(page).toContain("**got there first**");
		expect(page).toContain("it does not pass\nto second place");
	});
});

describe("getting-started/levels.mdx", () => {
	test("lists the region owner boost with its number and in-game name", () => {
		const page = doc("getting-started/levels.mdx");
		expect(page).toContain(`**+${REGION_OWNER_XP_BOOST_PCT}%** XP`);
		expect(page).toContain(
			`multiplied by ${(100 + REGION_OWNER_XP_BOOST_PCT) / 100}`
		);
		expect(page).toContain(`**${REGION_OWNER_BOOST_NAME}**`);
	});
});

function numberWord(n: number): string {
	return (
		[
			"zero",
			"one",
			"two",
			"three",
			"four",
			"five",
			"six",
			"seven",
			"eight",
			"nine",
			"ten",
		][n] ?? String(n)
	);
}
