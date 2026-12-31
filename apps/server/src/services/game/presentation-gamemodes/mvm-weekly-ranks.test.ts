// The places of the week (#1980): who gets one, what it pays, and that it is
// paid once, also when a run counts again or stops counting later.
import {
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import {
	NotificationModel,
	NovusMissionCompletionModel,
	NovusRankRewardModel,
	NovusStarTimesModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { ECONOMY_XP_BASE, MVM_RECORD_REWARDS } from "@hype/game-contract";

import { failOnCall } from "../../market/testing/failpoint";
import { makePlayers, type TestPlayer } from "../../titles/testing";
import { FIELD, oneRobot, WAVES, xpOf } from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { holdersOf, placesOf } from "./mvm-boards";
import { payWeeklyRanks } from "./mvm-weekly-ranks";

const { firstWeek, most } = MVM_RECORD_REWARDS.weekly;
const DAY_MS = 86_400_000;
const start = new Date(`${firstWeek}T00:00:00.000Z`).getTime();
/** Some time in the first week that pays, and the Monday after it. */
const inWeek = new Date(start + 3 * DAY_MS);
const monday = new Date(start + 7 * DAY_MS + 60_000);
const MISSION_XP = ECONOMY_XP_BASE.missionCompleted;

setDefaultTimeout(30_000);

beforeAll(async () => {
	await setupGameTests([
		"NovusMissionCompletion",
		"NovusRankReward",
		"NovusStarTimes",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await StoreItemModel.create(
		(
			[
				["Uncommon", 2515],
				["Rare", 2516],
				["Epic", 2517],
			] as const
		).map(([name, legacyId]) => ({
			legacyId,
			name: `${name} Chest`,
			quality: name.toLowerCase(),
			type: "chest",
		}))
	);
});

let runs = 0;

/** A ranked run of a team in the week. */
function play(
	team: readonly TestPlayer[],
	time: number,
	extra: Record<string, unknown> = {}
) {
	runs += 1;
	const sessionId = runs.toString(16).padStart(24, "d");
	return NovusMissionCompletionModel.insertMany(
		team.map(({ steamId }) => ({
			...FIELD,
			bonusXp: 0,
			completedAt: inWeek,
			sessionId,
			steamId,
			time,
			unranked: "",
			waves: WAVES,
			wavesPlayed: WAVES,
			...extra,
		}))
	);
}

const paid = async () =>
	(
		await NovusRankRewardModel.find({}).sort({ place: 1, steamId: 1 }).lean()
	).map(({ chest, place, steamId, xp }) => ({ chest, place, steamId, xp }));

const runOf = (time: number, ...team: string[]) => ({
	played: team,
	sessionId: undefined as never,
	team,
	time,
});
const board = (...rows: ReturnType<typeof runOf>[]) => ({
	map: "mvm_x",
	popfile: "mvm_x",
	runs: rows,
});

describe("a board", () => {
	test("gives a team one place and a player their best one", () => {
		const places = placesOf(
			board(
				runOf(90, "a", "b"),
				runOf(95, "a", "b"),
				runOf(100, "a", "c"),
				runOf(110, "d")
			)
		);
		expect(places.map(({ place, steamId }) => [steamId, place])).toEqual([
			["a", 1],
			["b", 1],
			["c", 2],
			["d", 3],
		]);
	});

	test("has a record only when it beat somebody else", () => {
		expect(holdersOf(board())).toEqual([]);
		expect(holdersOf(board(runOf(90, "a", "b")))).toEqual([]);
		expect(holdersOf(board(runOf(90, "a"), runOf(95, "a")))).toEqual([]);
		// A tie beats nobody.
		expect(holdersOf(board(runOf(90, "a"), runOf(90, "b")))).toEqual([]);
		expect(holdersOf(board(runOf(90, "a", "b"), runOf(91, "a", "c")))).toEqual([
			"a",
			"b",
		]);
	});
});

describe("the places of the week", () => {
	test("pay XP and a chest by place, once", async () => {
		const [a, b, c, d, e] = await makePlayers(5);
		await play([a, b], 100);
		await play([c], 110);
		await play([d], 120);
		await play([e], 130);
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 5 });
		expect(await paid()).toEqual([
			{ chest: "Epic", place: 1, steamId: a.steamId, xp: MISSION_XP },
			{ chest: "Epic", place: 1, steamId: b.steamId, xp: MISSION_XP },
			{ chest: "Rare", place: 2, steamId: c.steamId, xp: MISSION_XP / 2 },
			{ chest: "Rare", place: 3, steamId: d.steamId, xp: MISSION_XP / 2 },
			{ chest: "Uncommon", place: 4, steamId: e.steamId, xp: MISSION_XP / 4 },
		]);
		expect(await xpOf(a.steamId)).toBe(MISSION_XP);
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 0 });
		expect(await xpOf(a.steamId)).toBe(MISSION_XP);
		const [note] = await NotificationModel.find({
			recipientId: e.userId,
			type: "mvm.weekly",
		}).lean();
		expect(note?.message).toBe(
			`4th of 5 players last week: +${(MISSION_XP / 4).toLocaleString("en-US")} XP and an Uncommon Chest`
		);
	});

	test("count a team once, also with somebody who never played (#3179)", async () => {
		const [a, b, c, d, e, f] = await makePlayers(6);
		await play([a, b], 100);
		await play([a, b, f], 105);
		await NovusMissionCompletionModel.updateMany(
			{ steamId: f.steamId },
			{ $set: { afk: true, afkSec: 0 } }
		);
		await play([c], 110);
		await play([d], 120);
		await play([e], 130);
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 5 });
		expect(
			(await paid()).map(({ place, steamId }) => [place, steamId])
		).toEqual([
			[1, a.steamId],
			[1, b.steamId],
			[2, c.steamId],
			[3, d.steamId],
			[4, e.steamId],
		]);
	});

	test("are not paid on a mission that is too short (#1993)", async () => {
		const [a, b, c, d, e] = await makePlayers(5);
		await NovusStarTimesModel.create({ ...FIELD, load: oneRobot() });
		await play([a, b, c, d, e], 2);
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 0 });
		await play([a, b, c, d, e], 2, { popfile: "mvm_ma_test_other" });
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 5 });
	});

	test("need enough players, and ranked runs of that week", async () => {
		const [a, b, c, d, e] = await makePlayers(5);
		await play([a, b, c, d], 100);
		// Not ranked, another week, too few waves, another board.
		await play([e], 110, { unranked: "late" });
		await play([e], 110, { completedAt: new Date(start - 1) });
		await play([e], 110, { completedAt: new Date(start + 7 * DAY_MS) });
		await play([e], 110, { wavesPlayed: 1 });
		await play([e], 110, { x1000: true });
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 0 });
		await play([e], 110);
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 5 });
	});

	test("runs on a dev server take and get none", async () => {
		const [a, b, c, d, e, f] = await makePlayers(6);
		await play([a, b, c, d], 100);
		await play([f], 90, { bonusXp: undefined });
		// Four players are too few: the fifth is of the dev server.
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 0 });
		await play([e], 110);
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 5 });
		expect(
			(await paid()).map(({ place, steamId }) => [place, steamId])
		).toEqual([
			[1, a.steamId],
			[1, b.steamId],
			[1, c.steamId],
			[1, d.steamId],
			[2, e.steamId],
		]);
	});

	test("are paid once when the mission gets a new name", async () => {
		const players = await makePlayers(5);
		const popfile = "mvm_alps_solo_one_mann_army";
		await play(players, 100, { map: "mvm_alps", popfile });
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 5 });
		const [row] = await NovusRankRewardModel.find({}).lean();
		const key = String(row?.board);
		expect(key).toStartWith("mvm_alps_int_solo_one_mann_army:");
		// As they were saved before the rename.
		await NovusRankRewardModel.updateMany(
			{},
			{ $set: { board: key.replace("_int_solo", "_solo") } }
		);
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 0 });
	});

	test("pay nothing before the first week and before its end", async () => {
		await play(await makePlayers(5), 100, {
			completedAt: new Date(start - DAY_MS),
		});
		expect(await payWeeklyRanks(new Date(start + 60_000))).toEqual({
			weeklyRanks: 0,
		});
		expect(await payWeeklyRanks(inWeek)).toEqual({ weeklyRanks: 0 });
	});

	test("pay a player for a limited number of boards", async () => {
		const [a, ...others] = await makePlayers(5);
		for (let i = 0; i <= most; i += 1) {
			const popfile = `mvm_ma_test_${i}`;
			// biome-ignore lint/performance/noAwaitInLoops: a handful of boards
			await play([a], 100, { popfile });
			await play(others, 110, { popfile });
		}
		await payWeeklyRanks(monday);
		await payWeeklyRanks(monday);
		expect(
			await NovusRankRewardModel.countDocuments({ steamId: a.steamId })
		).toBe(most);
	});

	test("pay a run that counts again later, and nobody twice", async () => {
		const [a, b, c, d, e, f] = await makePlayers(6);
		await play([a, b, c, d, e], 100);
		await play([f], 90, { unranked: "admin" });
		await payWeeklyRanks(monday);
		await NovusMissionCompletionModel.updateMany(
			{ steamId: f.steamId },
			{ $set: { unranked: "" } }
		);
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 1 });
		expect((await paid()).map(({ place }) => place)).toEqual([
			1, 1, 1, 1, 1, 1,
		]);
	});

	test("one that fails fails the run, after the others are paid (#6137)", async () => {
		const players = await makePlayers(5);
		await play(players, 100);
		// The row of the payment: XP and chest are given by then.
		const armed = failOnCall(NovusRankRewardModel, "create");
		try {
			await expect(payWeeklyRanks(monday)).rejects.toThrow(
				"1 places of the week could not be paid"
			);
		} finally {
			armed.restore();
		}
		expect(await paid()).toHaveLength(4);
		const xp = () => Promise.all(players.map(({ steamId }) => xpOf(steamId)));
		expect((await xp()).filter((score) => score === 0)).toHaveLength(1);

		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 1 });
		expect(await paid()).toHaveLength(5);
		expect(await xp()).toEqual(players.map(() => MISSION_XP));
	});

	test("leave out players without a profile", async () => {
		const players = await makePlayers(5);
		await play(players, 100);
		await ProfileModel.deleteOne({ steamId: players[0].steamId });
		expect(await payWeeklyRanks(monday)).toEqual({ weeklyRanks: 4 });
	});
});
