import { describe, expect, test } from "bun:test";
import { LEGACY_BADGE_TITAN2 } from "@hype/contracts/flair-legacy";
import {
	DONOR_MEDAL_CENTS,
	donorTierCents,
	type PlayerMedals,
} from "@hype/contracts/medal-progress";
import type { PlayerLevelsResponse } from "@hype/contracts/player-levels";
import type { PlayerSeasonsResponse } from "@hype/contracts/progression";

import { DONOR_CENTS } from "@/components/badges-3d/medal-kit";

import {
	earnedMedals,
	earnedShelves,
	inspectMedal,
	profileMedalSources,
	windowFamily,
} from "./profile-medals-model";

const NOW = new Date("2026-12-21T12:00:00.000Z");
const SIXTEEN_LEVELS_TO = /^16 levels to /;

const medals: PlayerMedals = {
	flair: { badgeYear: 2019, owned: [LEGACY_BADGE_TITAN2] },
	progress: {
		advent: [],
		cardSets: [],
		challengeSets: 0,
		commits: 0,
		contractRanks: [],
		// The server sends the tier only: $25 for anything from $25 to $49.99.
		donatedCents: 2500,
		memberSince: "2019-04-02T00:00:00.000Z",
		santa: { gave: null, joined: null, opened: null },
	},
};

const levels: PlayerLevelsResponse = {
	battlepass: null,
	cards: null,
	career: 60,
	items: null,
	season: null,
};

const shelvesOf = (m: PlayerMedals | null) =>
	earnedShelves(
		profileMedalSources({
			levels,
			medals: m,
			now: NOW,
			seasonList: [],
			seasons: null,
		})
	);

describe("profile medals (#769)", () => {
	test("only earned medals, family by family, the newest first", () => {
		const shelves = shelvesOf(medals);
		expect(shelves.map((s) => s.title)).toEqual([
			"Career",
			"Legacy medals",
			"Years with Titan",
			"Donor",
		]);
		expect(shelves.every((s) => s.medals.every((m) => m.earned))).toBe(true);
		const ids = (title: string) =>
			shelves.find((s) => s.title === title)?.medals.map((m) => m.id);
		// Level 60: the grades from 1, 26 and 51, the highest first.
		expect(ids("Career")).toEqual(["career-2-1", "career-1-1", "career-0-1"]);
		// Since 2 April 2019: seven whole years on 21 December 2026.
		expect(ids("Years with Titan")).toEqual([
			"years-7",
			"years-5",
			"years-3",
			"years-1",
		]);
		expect(ids("Legacy medals")).toEqual(["legacy-2"]);
		expect(ids("Donor")).toEqual(["donor-2", "donor-1"]);
	});

	test("season places lead their shelf and the picker, the best first", () => {
		type RankDto = PlayerSeasonsResponse["ranks"][number];
		const badge = (kind: PlayerSeasonsResponse["badges"][number]["kind"]) => ({
			awardedAt: "",
			kind,
			label: "",
			season: 2,
		});
		const rank = (place: number, number: number): RankDto => ({
			rank: place,
			reward: {} as RankDto["reward"],
			season: {
				name: `Season ${number}`,
				number,
				startsAt: "2026-11-01T00:00:00.000Z",
			} as RankDto["season"],
		});
		const sources = profileMedalSources({
			levels,
			medals,
			now: NOW,
			seasonList: [],
			seasons: {
				badges: [
					badge("top1"),
					badge("top10"),
					badge("level5"),
					badge("level15"),
				],
				current: null,
				history: [],
				ranks: [rank(7, 3), rank(1, 2)],
			},
		});
		const ends = [
			"season-end-top1",
			"season-end-top10",
			"season-end-level15",
			"season-end-level5",
		];
		const ranks = ["season-rank-australium", "season-rank-silver"];
		const shelves = earnedShelves(sources);
		const shelf = (family: string) =>
			shelves.find((s) => s.family === family)?.medals.map((m) => m.id);
		expect(shelf("season-end")).toEqual(ends);
		expect(shelf("season-rank")).toEqual(ranks);
		const picks = (family: string) =>
			earnedMedals(sources)
				.filter((e) => e.group.family === family)
				.map((e) => e.medal.id);
		expect(picks("season-end")).toEqual(ends);
		expect(picks("season-rank")).toEqual(ranks);
	});

	test("someone else's donor total reads as its tier, never an amount", () => {
		const donor = shelvesOf(medals).find((s) => s.family === "donor");
		expect(donor?.medals[0]?.detail).toBe("$25 or more given");
	});

	test("a card series shows one badge, at its highest level (#207)", () => {
		const shelf = shelvesOf({
			...medals,
			progress: {
				...medals.progress,
				cardSets: [
					{ crafted: 3, series: 1 },
					{ crafted: 9, series: 6 },
				],
			},
		}).find((s) => s.family === "card-set");
		expect(shelf?.medals.map((m) => m.id)).toEqual([
			"card-set-6-5",
			"card-set-1-3",
		]);
		expect(shelf?.group.earned).toBe(8);
	});

	test("a donor level stands for the donor medals (#1664)", () => {
		const sources = profileMedalSources({
			levels,
			medals,
			now: NOW,
			seasonList: [],
			seasons: null,
		});
		expect(earnedShelves(sources, true).map((s) => s.family)).not.toContain(
			"donor"
		);
	});

	test("without the medals read, the levels still give the career medals", () => {
		expect(shelvesOf(null).map((s) => s.title)).toEqual(["Career"]);
	});

	test("career, season and rebirth medals are of a badge family", () => {
		expect(windowFamily("career")).toBe("career");
		expect(windowFamily("prestige")).toBe("career");
		expect(windowFamily("season")).toBe("season");
		expect(windowFamily("rebirth")).toBe("rebirth");
		expect(windowFamily("donor")).toBeNull();
		expect(windowFamily("legacy")).toBeNull();
	});

	test("a medal of a badge family is inspected on its own (#1331)", () => {
		const sources = profileMedalSources({
			levels,
			medals,
			now: NOW,
			seasonList: [],
			seasons: null,
		});
		const career = earnedShelves(sources).find((s) => s.family === "career");
		const at = (id: string) => {
			const medal = career?.medals.find((m) => m.id === id);
			return medal ? inspectMedal(medal, sources, { career: 1 }) : null;
		};
		const top = at("career-2-1");
		expect(top?.tier).toBe("Tier I, 3 of 6");
		expect(top?.range).toBe("Levels 51 to 75");
		expect(top?.standing).toBe("career level 60");
		// Level 60 of the step from 51 to the next from 76.
		expect(top?.percent).toBeCloseTo(36);
		expect(top?.next).toMatch(SIXTEEN_LEVELS_TO);
		// A lower medal says where the player stands now, not when it was won.
		expect(at("career-0-1")?.tier).toBe("Tier I, 1 of 6");
		expect(at("career-0-1")?.percent).toBeCloseTo(36);
		const legacy = earnedShelves(sources)
			.find((s) => s.family === "legacy")
			?.medals.at(0);
		expect(legacy).toBeDefined();
		if (legacy) {
			expect(inspectMedal(legacy, sources, { career: 1 })).toBeNull();
		}
	});

	test("the donor tiers match the medal kit, and a total cuts to its tier", () => {
		expect([...DONOR_MEDAL_CENTS]).toEqual([...DONOR_CENTS]);
		expect(donorTierCents(0)).toBe(0);
		expect(donorTierCents(499)).toBe(0);
		expect(donorTierCents(500)).toBe(500);
		expect(donorTierCents(3150)).toBe(2500);
		expect(donorTierCents(9_999_999)).toBe(50_000);
	});
});
