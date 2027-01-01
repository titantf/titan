// The jobs of several steps (#6137, #6527): a step that fails fails the job,
// but the steps after it still run for the players.
import {
	afterEach,
	beforeAll,
	beforeEach,
	expect,
	setDefaultTimeout,
	setSystemTime,
	spyOn,
	test,
} from "bun:test";
import { rotationTurnAt } from "@hype/contracts/legends-hunt";
import {
	LegendBossModel,
	LegendDeltaModel,
	LegendHuntModel,
	LegendOrderModel,
	mongoose,
	NovusMissionCompletionModel,
	NovusRankRewardModel,
	NovusStarRewardModel,
	StoreItemModel,
	TitleGrantModel,
} from "@hype/db";
import { MVM_RECORD_REWARDS } from "@hype/game-contract";

import { bareContext } from "../../../jobs/test-helpers";
import { failOnCall } from "../../market/testing/failpoint";
import { makePlayers, type TestPlayer } from "../../titles/testing";
import { FIELD, WAVES } from "../testing/mvm";
import { clearGameDb, setupGameTests } from "../testing/setup";
import { legendsFoldJob, mvmRecordsJob, mvmStarTimesJob } from "./jobs";

const DAY_MS = 86_400_000;
/** The start of the first week that pays. */
const start = new Date(
	`${MVM_RECORD_REWARDS.weekly.firstWeek}T00:00:00.000Z`
).getTime();
const STEP_FAILED = "1 steps of the job failed";

setDefaultTimeout(30_000);

beforeAll(async () => {
	await setupGameTests([
		"LegendBoss",
		"LegendDelta",
		"LegendHeal",
		"LegendHunt",
		"LegendLedger",
		"LegendNews",
		"LegendOrder",
		"LegendOrderTick",
		"LegendVote",
		"NewsBot",
		"NovusMissionCompletion",
		"NovusRankReward",
		"NovusStarReward",
		"NovusStarTimes",
		"Post",
	]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
	await StoreItemModel.create(
		(
			[
				["Common", 870],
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

afterEach(() => {
	setSystemTime();
});

/** A ranked run of a team. */
const play = (
	team: readonly TestPlayer[],
	completedAt: Date,
	extra: Record<string, unknown> = {}
) =>
	NovusMissionCompletionModel.insertMany(
		team.map(({ steamId }) => ({
			...FIELD,
			bonusXp: 0,
			completedAt,
			fightTime: 2000,
			sessionId: "d".repeat(24),
			steamId,
			time: 2000,
			unranked: "",
			waves: WAVES,
			wavesPlayed: WAVES,
			...extra,
		}))
	);

test("the places of the week are paid when the record titles fail", async () => {
	await play(await makePlayers(5), new Date(start + 3 * DAY_MS));
	// The Monday after the week.
	setSystemTime(new Date(start + 7 * DAY_MS + 60_000));
	const titles = spyOn(TitleGrantModel, "find").mockImplementationOnce(() => {
		throw new Error("titles");
	});
	try {
		await expect(mvmRecordsJob.run(bareContext(mvmRecordsJob))).rejects.toThrow(
			STEP_FAILED
		);
	} finally {
		titles.mockRestore();
	}
	expect(await NovusRankRewardModel.countDocuments()).toBe(5);

	expect(await mvmRecordsJob.run(bareContext(mvmRecordsJob))).toMatchObject({
		weeklyRanks: 0,
	});
	expect(await NovusRankRewardModel.countDocuments()).toBe(5);
});

test("owed stars are paid when the new times fail", async () => {
	const [player] = await makePlayers(1);
	await play([player], new Date(Date.now() - DAY_MS), { stars: 3 });
	const armed = failOnCall(NovusMissionCompletionModel, "updateMany");
	try {
		await expect(
			mvmStarTimesJob.run(bareContext(mvmStarTimesJob))
		).rejects.toThrow(STEP_FAILED);
	} finally {
		armed.restore();
	}
	const stars = async () =>
		(await NovusStarRewardModel.find().sort({ star: 1 }).lean()).map(
			({ chest, star, steamId }) => [steamId, star, chest]
		);
	const paid = [
		[player.steamId, 2, "Common"],
		[player.steamId, 3, "Uncommon"],
	];
	expect(await stars()).toEqual(paid);

	await mvmStarTimesJob.run(bareContext(mvmStarTimesJob));
	expect(await stars()).toEqual(paid);
});

test("a legend whose damage cannot be added up does not stop the others or the orders", async () => {
	// In the middle of a turn, with the other legends still asleep.
	const now = new Date("2026-12-01T09:00:00.000Z").getTime();
	setSystemTime(new Date(now));
	const hunt = await LegendHuntModel.create({
		endsAt: new Date(now + 10 * DAY_MS),
		launchAt: new Date(now - DAY_MS),
		season: 1,
	});
	const front = rotationTurnAt(new Date(now), []).slot;
	const boss = (slot: number, wakesAt: number) => ({
		className: "medic",
		hunt: hunt._id,
		maxHealth: 1_000_000,
		name: `Legend ${slot}`,
		robotHealth: 20_000,
		season: 1,
		slot,
		steamId: `7656119800000010${slot}`,
		team: "blu",
		wakesAt: new Date(wakesAt),
	});
	const bosses = await LegendBossModel.insertMany([
		boss((front % 7) + 1, now + DAY_MS),
		boss(front, now - 60_000),
	]);
	await LegendDeltaModel.insertMany(
		bosses.map(({ _id }) => ({
			at: new Date(now),
			bossId: _id,
			delta: 100,
			kind: "damage",
			steamId: "76561198000000201",
			units: 100,
			userId: new mongoose.Types.ObjectId(),
		}))
	);
	const damage = async () =>
		(await LegendBossModel.find({}, { damage: 1 }).sort({ _id: 1 }).lean()).map(
			(row) => row.damage
		);

	// The first update of the run is the damage of the first legend.
	const armed = failOnCall(LegendBossModel, "updateOne");
	try {
		await expect(
			legendsFoldJob.run(bareContext(legendsFoldJob))
		).rejects.toThrow(STEP_FAILED);
	} finally {
		armed.restore();
	}
	expect(await damage()).toEqual([0, 100]);
	expect(await LegendOrderModel.countDocuments()).toBe(3);

	await legendsFoldJob.run(bareContext(legendsFoldJob));
	expect(await damage()).toEqual([100, 100]);
});
