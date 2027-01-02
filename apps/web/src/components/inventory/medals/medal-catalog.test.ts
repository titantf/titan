import { describe, expect, test } from "bun:test";
import { yearsBetween } from "@hype/contracts/medal-progress";
import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";
import type {
	PlayerSeasonsResponse,
	SeasonDto,
} from "@hype/contracts/progression";

import {
	gradeFrom,
	type MedalSources,
	medalCollection,
	prestigeFrom,
} from "./medal-catalog";
import { seasonsText } from "./medal-seasons";

const MODEL_KEY =
	/^(career:[0-5]:[1-8]|prestige:[0-4]:[1-5]|season:(plain|bronze|silver|gold|spectrum):[0-5]|pass:number|collector:(items|cards):[0-5]:[01]|rebirth:(1|2|3|4|5|10|25|50)|season-end:(top1|top10|top100|level5|level15|level30|level50)(:xmas)?|season-rank:(australium|gold|silver|bronze|steel|tin)(:xmas)?|legacy:[123]|contributor:[1-5]|donor:[1-6]|years:(1|3|5|7|10)|smissmas:(1|12|25)|secret-santa:(joined|gave|opened)|challenges:(1|5|10|25|50)|contracts:(s|ss|sss|grand|year10|year100)|card-set:[1-6]-[1-5])$/;

const season = (number: number, startsAt: string): SeasonDto => ({
	endsAt: "",
	frozenAt: null,
	name: `Season ${number}`,
	number,
	players: 10,
	rewardsPaidAt: null,
	startsAt,
	status: "frozen",
});

const SEASONS = [
	season(3, "2026-12-01T00:00:00.000Z"),
	season(2, "2026-11-01T00:00:00.000Z"),
	season(1, "2026-10-01T00:00:00.000Z"),
];

const levels = (
	patch: Partial<PlayerLevelsResponse>
): PlayerLevelsResponse => ({
	battlepass: null,
	cards: null,
	career: 1,
	items: null,
	season: null,
	...patch,
});

const none: MedalSources = {
	flair: null,
	levels: null,
	progress: null,
	seasonList: [],
	seasons: null,
	years: null,
};

const medals = (sources: MedalSources) =>
	medalCollection(sources).flatMap((g) => g.medals);
const byId = (sources: MedalSources, id: string) => {
	const medal = medals(sources).find((m) => m.id === id);
	if (!medal) {
		throw new Error(`no medal ${id}`);
	}
	return medal;
};

describe("medal collection", () => {
	test("every family is there, each medal once, keyed like its 3D model", () => {
		const all = medals(none);
		const families: string[] = [...new Set(all.map((m) => m.family))];
		expect(families.sort()).toEqual(
			[
				"career",
				"collector",
				"legacy",
				"pass",
				"prestige",
				"rebirth",
				"season",
				"season-end",
				"season-rank",
				"contributor",
				"donor",
				"years",
				"smissmas",
				"secret-santa",
				"challenges",
				"contracts",
				"card-set",
			].sort()
		);
		expect(new Set(all.map((m) => m.id)).size).toBe(all.length);
		// 48 grades, 25 prestige, 10 season cards, 1 pass, 2 x 7 collector,
		// 8 rebirths, 7 season medals, 6 rank metals, 3 legacy, and the
		// families: 5 contributor, 6 donor, 5 years, 3 + 3 Smissmas and Secret
		// Santa, 5 challenge sets, 6 contract ranks, 6 card series of 5 levels.
		expect(all.length).toBe(
			48 + 25 + 10 + 1 + 14 + 8 + 7 + 6 + 3 + 5 + 6 + 5 + 3 + 3 + 5 + 6 + 30
		);
		for (const m of all) {
			expect(m.model).toMatch(MODEL_KEY);
		}
	});

	test("nothing is earned without data", () => {
		expect(medals(none).some((m) => m.earned)).toBe(false);
	});

	test("a medal that was given stays earned when its numbers go down (#5792)", () => {
		const s: MedalSources = {
			...none,
			levels: levels({ items: { complete: false, level: 6 } as never }),
			progress: {
				advent: [],
				cardSets: [],
				challengeSets: 0,
				commits: 0,
				contractRanks: [],
				donatedCents: 0,
				granted: ["pass-number", "collector-items-1", "collector-items-2"],
				memberSince: null,
				santa: { gave: null, joined: null, opened: null },
			},
		};
		// No battle pass runs, and the collector level fell from 10 to 6.
		expect(byId(s, "pass-number")).toMatchObject({
			detail: "Earned earlier, and kept for good",
			earned: true,
		});
		expect(byId(s, "collector-items-2").earned).toBe(true);
		expect(byId(s, "collector-items-1").detail).toBe(
			"Reached at item collector level 5"
		);
		expect(byId(s, "collector-items-3").earned).toBe(false);
		const collector = medalCollection(s).find((g) => g.family === "collector");
		expect(collector?.earned).toBe(3);
	});

	test("career grades and prestige follow the lifetime level", () => {
		expect(gradeFrom(0, 1)).toBe(1);
		expect(gradeFrom(5, 1)).toBe(126);
		expect(gradeFrom(0, 2)).toBe(151);
		expect(prestigeFrom(0, 1)).toBe(1201);
		expect(prestigeFrom(4, 5)).toBe(3601);
		const s = { ...none, levels: levels({ career: 12, careerLifetime: 160 }) };
		expect(byId(s, "career-0-2").earned).toBe(true);
		expect(byId(s, "career-1-2").earned).toBe(false);
		expect(byId(s, "career-5-1").earned).toBe(true);
		expect(byId(s, "prestige-0-1").earned).toBe(false);
	});

	test("season cards take the best level of any season", () => {
		const s: MedalSources = {
			...none,
			seasonList: SEASONS,
			seasons: {
				badges: [],
				current: null,
				history: [
					{
						country: null,
						countryRank: null,
						frozen: true,
						level: 104,
						progress: 0,
						rank: 9,
						season: 2,
						xp: 0,
						xpForNextLevel: 0,
						xpIntoLevel: 0,
					},
				],
				ranks: [],
			},
		};
		expect(byId(s, "season-gold-0").earned).toBe(true);
		expect(byId(s, "season-spectrum-1").earned).toBe(true);
		expect(byId(s, "season-spectrum-2").earned).toBe(false);
		expect(byId(s, "season-spectrum-1").season?.number).toBe(2);
	});

	test("season medals keep their own season, and a Christmas one its look", () => {
		const seasons: PlayerSeasonsResponse = {
			badges: [
				{ awardedAt: "", kind: "top10", label: "", season: 2 },
				{ awardedAt: "", kind: "top10", label: "", season: 3 },
				{ awardedAt: "", kind: "level5", label: "", season: 2 },
			],
			current: null,
			history: [],
			ranks: [
				{
					rank: 7,
					reward: {} as PlayerSeasonsResponse["ranks"][number]["reward"],
					season: {
						...SEASONS[1],
						players: 10,
					} as PlayerSeasonsResponse["ranks"][number]["season"],
				},
			],
		};
		const s: MedalSources = { ...none, seasonList: SEASONS, seasons };
		const top10 = byId(s, "season-end-top10");
		expect(top10.earned).toBe(true);
		expect(top10.season?.number).toBe(3);
		expect(top10.model).toBe("season-end:top10:xmas");
		expect(top10.detail).toBe("Season 2 and Season 3");
		const level5 = byId(s, "season-end-level5");
		expect(level5.model).toBe("season-end:level5");
		expect(level5.season?.number).toBe(2);
		const silver = byId(s, "season-rank-silver");
		expect(silver.earned).toBe(true);
		expect(silver.place).toBe(7);
		expect(silver.model).toBe("season-rank:silver");
		expect(byId(s, "season-rank-gold").earned).toBe(false);
	});

	test("collectors, rebirths, the pass and legacy medals", () => {
		const s: MedalSources = {
			...none,
			flair: { badgeYear: 2019, owned: ["badge-titan2-legacy"] },
			levels: levels({
				battlepass: 12,
				items: { complete: true, level: 11 },
				rebirths: 4,
			}),
		};
		expect(byId(s, "collector-items-2").earned).toBe(true);
		expect(byId(s, "collector-items-3").earned).toBe(false);
		expect(byId(s, "collector-items-complete").model).toBe(
			"collector:items:2:1"
		);
		expect(byId(s, "collector-cards-0").earned).toBe(false);
		expect(byId(s, "rebirth-4").earned).toBe(true);
		expect(byId(s, "rebirth-5").earned).toBe(false);
		expect(byId(s, "pass-number").earned).toBe(true);
		expect(byId(s, "pass-number").number).toBe(12);
		expect(byId(s, "legacy-2").earned).toBe(true);
		expect(byId(s, "legacy-2").detail).toBe("Joined Titan 2 in 2019");
		expect(byId(s, "legacy-1").earned).toBe(false);
	});

	test("one rebirth reads as one, more as many", () => {
		const detail = (rebirths: number) =>
			byId({ ...none, levels: levels({ rebirths }) }, "rebirth-1").detail;
		expect(detail(1)).toBe("1 rebirth so far");
		expect(detail(4)).toBe("4 rebirths so far");
	});

	test("a Titan 1 player holds the Titan 2 medal too (#1331)", () => {
		const s: MedalSources = {
			...none,
			flair: { badgeYear: null, owned: ["badge-titan1"] },
		};
		expect(byId(s, "legacy-1").earned).toBe(true);
		expect(byId(s, "legacy-2").earned).toBe(true);
		expect(byId(s, "legacy-2").detail).toBe("On Titan 2 from its start");
	});

	test("the Titan 3 medal is for players of Titan 3 (#1430)", () => {
		const s: MedalSources = {
			...none,
			flair: { badgeYear: null, owned: ["badge-titan3"] },
		};
		expect(byId(s, "legacy-3").earned).toBe(true);
		expect(byId(s, "legacy-3").model).toBe("legacy:3");
		expect(byId(s, "legacy-2").earned).toBe(false);
		expect(byId(none, "legacy-3").earned).toBe(false);
	});

	test("family medals follow their progress", () => {
		const s: MedalSources = {
			...none,
			progress: {
				advent: [
					{ doors: 9, year: 2025 },
					{ doors: 25, year: 2026 },
				],
				cardSets: [
					{ crafted: 2, series: 1 },
					{ crafted: 7, series: 4 },
				],
				challengeSets: 5,
				commits: 12,
				contractRanks: ["s", "ss"],
				donatedCents: 2500,
				memberSince: "2019-03-01T00:00:00.000Z",
				santa: { gave: null, joined: 2026, opened: 2026 },
			},
			years: 7,
		};
		expect(byId(s, "contributor-2").earned).toBe(true);
		expect(byId(s, "contributor-3").earned).toBe(false);
		expect(byId(s, "contributor-2").detail).toBe(
			"12 commits or pull requests so far"
		);
		expect(byId(s, "donor-2").earned).toBe(true);
		expect(byId(s, "donor-2").detail).toBe("$25 given so far");
		expect(byId(s, "donor-3").earned).toBe(false);
		expect(byId(s, "years-7").earned).toBe(true);
		expect(byId(s, "years-10").earned).toBe(false);
		expect(byId(s, "years-7").number).toBe(7);
		expect(byId(s, "smissmas-1").number).toBe(2025);
		expect(byId(s, "smissmas-12").number).toBe(2026);
		expect(byId(s, "smissmas-25").earned).toBe(true);
		expect(byId(s, "secret-santa-gave").earned).toBe(false);
		expect(byId(s, "secret-santa-opened").detail).toBe("Secret Santa 2026");
		expect(byId(s, "challenges-5").earned).toBe(true);
		expect(byId(s, "challenges-10").earned).toBe(false);
		expect(byId(s, "contracts-ss").earned).toBe(true);
		expect(byId(s, "contracts-sss").earned).toBe(false);
		expect(byId(s, "contracts-s").model).toBe("contracts:s");
		// One badge per card series, a level per set crafted (#207).
		expect(byId(s, "card-set-1-2").earned).toBe(true);
		expect(byId(s, "card-set-1-2").name).toBe("The Nine Set II");
		expect(byId(s, "card-set-1-2").detail).toBe("Crafted 2 times so far");
		expect(byId(s, "card-set-1-3").earned).toBe(false);
		expect(byId(s, "card-set-2-1").earned).toBe(false);
		expect(byId(s, "card-set-4-5").earned).toBe(true);
	});

	test("years with Titan count whole years", () => {
		const since = new Date("2019-06-13T00:00:00.000Z");
		expect(yearsBetween(since, new Date("2026-06-12T23:00:00.000Z"))).toBe(6);
		expect(yearsBetween(since, new Date("2026-06-13T00:00:00.000Z"))).toBe(7);
		expect(yearsBetween(since, since)).toBe(0);
	});

	test("season lists read as words", () => {
		expect(seasonsText([3])).toBe("Season 3");
		expect(seasonsText([5, 3, 3])).toBe("Season 3 and Season 5");
		expect(seasonsText([1, 2, 3])).toBe("Season 1, Season 2 and Season 3");
		expect(seasonsText([1, 2, 3, 4])).toBe("Season 1, Season 2 and 2 more");
	});
});
