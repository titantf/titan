// A player's Legends stats (#870): the season board kept while its legends'
// boards are the same (#4616), and the legends read once per answer.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	spyOn,
	test,
} from "bun:test";
import {
	LegendBossModel,
	LegendHuntModel,
	LegendLedgerModel,
	mongoose,
	ProfileModel,
} from "@hype/db";

import { clearGameDb, setupGameTests } from "../game/testing/setup";
import type { RankedEntry } from "./stats-board";
import { legendPlayerStats, seasonBoardOf } from "./stats-player";

setDefaultTimeout(30_000);

const DAY = 86_400_000;
const FIRST = "76561198000004616";
const SECOND = "76561198000004617";
const ABSENT = "76561198000004618";

const ranked = (steamId: string, damage: number): RankedEntry => ({
	assists: 0,
	damage,
	events: 1,
	firstAt: new Date(0),
	kills: 0,
	lastAt: new Date(0),
	legendKills: 0,
	rank: 1,
	steamId,
	ubers: 0,
});

describe("seasonBoardOf", () => {
	test("sums the legends, and keeps the sum while every board is the same", () => {
		const one = [ranked(FIRST, 10), ranked(SECOND, 5)];
		const two = [ranked(SECOND, 20)];
		const board = seasonBoardOf(901, [one, two]);
		expect(board.map((e) => [e.steamId, e.damage, e.rank])).toEqual([
			[SECOND, 25, 1],
			[FIRST, 10, 2],
		]);
		expect(seasonBoardOf(901, [one, two])).toBe(board);
	});

	test("a new board of one legend, or one legend more, is summed again", () => {
		const one = [ranked(FIRST, 10)];
		const two = [ranked(SECOND, 5)];
		seasonBoardOf(902, [one, two]);
		const next = seasonBoardOf(902, [one, [ranked(SECOND, 50)]]);
		expect(next[0]).toMatchObject({ damage: 50, rank: 1, steamId: SECOND });
		const more = seasonBoardOf(902, [one, two, [ranked(FIRST, 1)]]);
		expect(more[0]).toMatchObject({ damage: 11, rank: 1, steamId: FIRST });
	});

	test("seasons do not share a board, and no legends is an empty one", () => {
		const one = [ranked(FIRST, 10)];
		const board = seasonBoardOf(903, [one]);
		expect(seasonBoardOf(904, [one])).not.toBe(board);
		expect(seasonBoardOf(903, [])).toEqual([]);
	});
});

describe("legendPlayerStats", () => {
	beforeAll(async () => {
		await setupGameTests([
			"LegendBoss",
			"LegendHunt",
			"LegendLedger",
			"LegendLoot",
			"Profile",
		]);
	}, 120_000);

	beforeEach(async () => {
		await clearGameDb();
	});

	/** A season's hunt with its first legend, beaten. */
	async function season(number: number) {
		const now = Date.now();
		const hunt = await LegendHuntModel.create({
			endsAt: new Date(now + 10 * DAY),
			launchAt: new Date(now - 5 * DAY),
			season: number,
		});
		return await LegendBossModel.create({
			beatenAt: new Date(now),
			className: "medic",
			damage: 1000,
			finalBlow: null,
			hunt: hunt._id,
			maxHealth: 1000,
			name: `Legend of ${number}`,
			robotHealth: 20_000,
			season: number,
			slot: 1,
			steamId: "76561198000000101",
			team: "red",
			wakesAt: new Date(now - 4 * DAY),
		});
	}

	const hit = (
		bossId: mongoose.Types.ObjectId,
		steamId: string,
		amount: number,
		how: { className?: string; weapon?: string } = {}
	) =>
		LegendLedgerModel.create({
			...how,
			amount,
			bossId,
			bucket: `test:${steamId}`,
			events: 1,
			kind: "damage",
			minute: new Date(),
			steamId,
			userId: new mongoose.Types.ObjectId(),
		});

	/** The stats a visitor reads, and how often the legends were read for it. */
	async function read(steamId: string) {
		const finds = spyOn(LegendBossModel, "find");
		try {
			const answer = await legendPlayerStats(steamId, {}, null);
			return { reads: finds.mock.calls.length, stats: answer?.stats };
		} finally {
			finds.mockRestore();
		}
	}

	test("the running season's legends are read once, an older season's only when needed", async () => {
		const old = await season(1);
		const now = await season(2);
		await ProfileModel.create(
			[FIRST, SECOND, ABSENT].map((steamId, i) => ({
				name: `Hunter ${i}`,
				steamId,
				userId: new mongoose.Types.ObjectId(),
			}))
		);
		await hit(now._id, FIRST, 1000);
		await hit(now._id, SECOND, 400);
		await hit(old._id, SECOND, 300);

		const first = await read(FIRST);
		expect(first.reads).toBe(1);
		expect(first.stats?.legends).toMatchObject([
			{ damage: 1000, name: "Legend of 2", participants: 2, rank: 1 },
		]);
		expect(first.stats?.season).toMatchObject({
			damage: 1000,
			participants: 2,
			rank: 1,
			season: 2,
		});

		const second = await read(SECOND);
		expect(second.reads).toBe(2);
		expect(second.stats?.legends).toMatchObject([
			{ damage: 300, rank: 1, season: 1 },
			{ damage: 400, rank: 2, season: 2 },
		]);
		// The season's place counts its own legends only.
		expect(second.stats?.season).toMatchObject({ damage: 400, rank: 2 });

		const absent = await read(ABSENT);
		expect(absent.reads).toBe(1);
		expect(absent.stats).toMatchObject({
			legends: [],
			season: { damage: 0, participants: 2, rank: null, season: 2 },
			totals: { damage: 0 },
		});
	});

	test("the favourite class and weapon have names, not the plugin's keys", async () => {
		const boss = await season(1);
		await ProfileModel.create({
			name: "Hunter",
			steamId: FIRST,
			userId: new mongoose.Types.ObjectId(),
		});
		// No weapon has this index, so its name is the one for an unknown weapon.
		await hit(boss._id, FIRST, 500, {
			className: "engineer",
			weapon: "999999",
		});
		const { stats } = await read(FIRST);
		expect(stats?.favouriteClass).toMatchObject({
			key: "engineer",
			label: "Engineer",
		});
		expect(stats?.favouriteWeapon).toMatchObject({
			key: "999999",
			label: "Weapon #999999",
		});
	});
});
