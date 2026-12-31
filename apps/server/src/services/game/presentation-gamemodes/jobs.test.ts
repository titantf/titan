// The MvM jobs of several steps (#6137): a step that fails fails the job, but
// the steps after it still pay the players.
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
import {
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
import { mvmRecordsJob, mvmStarTimesJob } from "./jobs";

const DAY_MS = 86_400_000;
/** The start of the first week that pays. */
const start = new Date(
	`${MVM_RECORD_REWARDS.weekly.firstWeek}T00:00:00.000Z`
).getTime();
const STEP_FAILED = "1 steps of the job failed";

setDefaultTimeout(30_000);

beforeAll(async () => {
	await setupGameTests([
		"NovusMissionCompletion",
		"NovusRankReward",
		"NovusStarReward",
		"NovusStarTimes",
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
