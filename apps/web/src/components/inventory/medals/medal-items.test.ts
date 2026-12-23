import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import {
	careerMedalReached,
	earnedMedalIds,
	MEDAL_ITEMS,
	medalItemImage,
	seasonMedalReached,
} from "@hype/contracts/medal-items";

import { type MedalSources, medalCollection } from "./medal-catalog";

// The medal items (@hype/contracts/medal-items) are the collection's medals:
// the same ids, names and earned rule, and each has its picture as a file.
const ART = join(import.meta.dir, "../../../../public/art/medals");

const sources = (career: number | null): MedalSources => ({
	flair: null,
	levels: career
		? { battlepass: null, cards: null, career, items: null, season: null }
		: null,
	progress: null,
	seasonList: [],
	seasons: null,
	years: null,
});
const medals = (s: MedalSources) =>
	medalCollection(s).flatMap((group) => group.medals);

describe("medal items", () => {
	test("are the collection's medals, by the same names", () => {
		const names = (list: readonly { id: string; name: string }[]) =>
			Object.fromEntries(list.map(({ id, name }) => [id, name]));
		expect(names(MEDAL_ITEMS)).toEqual(names(medals(sources(null))));
	});

	test("are earned by the same career levels", () => {
		for (const career of [1, 151, 1301]) {
			const s = sources(career);
			expect(earnedMedalIds(s).sort()).toEqual(
				medals(s)
					.filter((m) => m.earned)
					.map((m) => m.id)
					.sort()
			);
		}
	});

	test("a level-up reaches a medal only when it crosses its mark", () => {
		const levels = Array.from({ length: 1300 }, (_, i) => i + 1);
		const count = (level: number) => earnedMedalIds(sources(level)).length;
		for (const level of levels) {
			expect(careerMedalReached(level, level + 1)).toBe(
				count(level + 1) > count(level)
			);
		}
		// Many levels at once, no level-up, and a level that is lost.
		expect(careerMedalReached(1, 1300)).toBe(true);
		expect(careerMedalReached(151, 151)).toBe(false);
		expect(careerMedalReached(151, 1)).toBe(false);
		expect(seasonMedalReached(0, 1)).toBe(true);
		expect(seasonMedalReached(1, 2)).toBe(false);
		expect(seasonMedalReached(4, 5)).toBe(true);
	});

	test("each have their picture in public/art/medals, and no more", () => {
		const files = readdirSync(ART).map((file) => `art/medals/${file}`);
		expect(files.sort()).toEqual(
			MEDAL_ITEMS.map((m) => medalItemImage(m.id)).sort()
		);
	});
});
