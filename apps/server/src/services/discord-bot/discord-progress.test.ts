// The bot API's progress routes (/api/discord/bot/contracts, /challenge)
// through the real app and a test database, and how a contracts hub becomes
// the rows of /contracts.
import { beforeAll, describe, expect, test } from "bun:test";

import type { ContractsHub, HubContract } from "@hype/contracts/contracts-hub";

import { SERVER_TEST_DB_URL } from "../../testing/db";
import {
	type ChallengeView,
	type ContractsView,
	challengeViewSchema,
	contractsViewSchema,
} from "./progress-schemas";
import { bootBotApi, ID, TOKEN_HASHES } from "./test-helpers";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.DISCORD_BOT_API_TOKEN_SHA256 = TOKEN_HASHES;

const { call, steamIds, userIds } = await bootBotApi();
const {
	CommunityChallengeContributionModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
} = await import("@hype/db");
const { contractRows } = await import("./contracts");

const HOUR = 3_600_000;

async function get<T>(path: string, discordId?: string) {
	const { body, status } = await call(path, { discordId });
	return { body: body as unknown as T, status };
}

describe("GET /contracts", () => {
	test("needs the asker", async () => {
		expect((await get("/contracts")).status).toBe(400);
	});

	test("an account that is not linked", async () => {
		const { body, status } = await get<ContractsView>("/contracts", ID.nobody);
		expect(status).toBe(200);
		expect(body).toEqual({ status: "not_linked" });
	});

	test("a linked player with nothing running", async () => {
		const { body } = await get<ContractsView>("/contracts", ID.alpha);
		expect(contractsViewSchema.parse(body)).toEqual(body);
		expect(body).toMatchObject({
			contracts: [],
			held: 0,
			private: false,
			quests: { active: 0 },
			status: "ok",
		});
	});

	test("a private profile is marked", async () => {
		const { body } = await get<ContractsView>("/contracts", ID.hidden);
		expect(body).toMatchObject({ private: true, status: "ok" });
	});
});

/* ------------------------------ hub to rows ------------------------------- */

const rule = {
	filter: null,
	module: "kill",
	moduleClass: "count" as const,
	moduleDescription: "Kill a player",
};

const contract = (over: Partial<HubContract>): HubContract => ({
	author: "Titan",
	claimedAt: null,
	completedAt: null,
	deadline: null,
	description: "",
	dropFeeCents: null,
	graceEndsAt: null,
	hard: false,
	id: "c",
	kind: "job",
	lastProgressAt: null,
	lateFeeCents: 0,
	level: 1,
	lockedReason: null,
	mode: "tasks",
	name: "Fixture job",
	offerEndsAt: null,
	pinned: false,
	playedSeconds: null,
	reportedByMe: false,
	reports: 0,
	rewards: [],
	score: 0,
	scoreGoal: 0,
	startedAt: null,
	status: "active",
	tasks: [],
	tier: null,
	timeLimitSeconds: null,
	...over,
});

const task = (goal: number, progress: number, label: string | null = null) => ({
	goal,
	id: `t${goal}`,
	label,
	progress,
	rule,
});

const hub = (contracts: HubContract[]): ContractsHub => ({
	contracts,
	jobs: { nextRestockAt: new Date().toISOString() },
	now: new Date().toISOString(),
	places: { max: 3, plusMax: 5 },
	quests: { max: 5, nextDropAt: null },
	side: { perDay: 3, today: 1 },
	syncedAt: null,
	viewer: null,
});

describe("contract rows", () => {
	test("only running and finished ones, pinned first, progress summed", () => {
		const rows = contractRows(
			hub([
				contract({
					deadline: "2026-12-20T00:00:00.000Z",
					tasks: [task(10, 4), task(5, 9)],
				}),
				contract({ id: "board", status: "offered" }),
				contract({ id: "done", status: "rewarded" }),
				contract({
					kind: "quest",
					name: "",
					pinned: true,
					tasks: [task(25, 25)],
				}),
				contract({
					kind: "side",
					mode: "score",
					name: "Fixture side",
					score: 900,
					scoreGoal: 600,
					status: "complete",
				}),
			])
		);
		expect(rows.held).toBe(3);
		expect(rows.quests).toEqual({ active: 1, max: 5 });
		expect(rows.contracts).toEqual([
			{
				deadline: null,
				goal: 25,
				kind: "quest",
				name: "Kill a player: 25",
				progress: 25,
				status: "active",
			},
			{
				deadline: "2026-12-20T00:00:00.000Z",
				goal: 15,
				kind: "job",
				name: "Fixture job",
				progress: 9,
				status: "active",
			},
			{
				deadline: null,
				goal: 600,
				kind: "side",
				name: "Fixture side",
				progress: 600,
				status: "complete",
			},
		]);
	});

	test("a quest with staff wording uses it; at most 10 rows", () => {
		const quests = Array.from({ length: 12 }, (_, i) =>
			contract({
				id: `q${i}`,
				kind: "quest",
				name: "",
				tasks: [task(3, 1, `Fixture quest ${i}`)],
			})
		);
		const rows = contractRows(hub(quests));
		expect(rows.held).toBe(12);
		expect(rows.contracts).toHaveLength(10);
		expect(rows.contracts[0]?.name).toBe("Fixture quest 0");
	});
});

/* -------------------------------- challenge ------------------------------- */

describe("GET /challenge", () => {
	test("no week running: no challenge", async () => {
		const { body, status } = await get<ChallengeView>("/challenge", ID.alpha);
		expect(status).toBe(200);
		expect(body).toEqual({ top: [], week: null, you: null });
	});

	describe("a week running", () => {
		beforeAll(async () => {
			const challenge = await CommunityChallengeModel.create({
				name: "Fixture damage",
				points: 1000,
			});
			const week = await CommunityChallengeWeekModel.create({
				challengeId: challenge._id,
				expiresAt: new Date(Date.now() + 48 * HOUR),
				goal: 1000,
				progress: 420,
				startedAt: new Date(Date.now() - HOUR),
				status: "active",
				week: 7,
			});
			await CommunityChallengeContributionModel.insertMany(
				(
					[
						["Alpha", 300],
						["Bravo", 120],
					] as const
				).map(([name, points]) => ({
					points,
					steamId: steamIds[name],
					userId: userIds[name],
					weekId: week._id,
				}))
			);
		});

		test("progress, the top contributors and the asker's part", async () => {
			const { body } = await get<ChallengeView>("/challenge", ID.bravo);
			expect(challengeViewSchema.parse(body)).toEqual(body);
			expect(body.week).toMatchObject({
				goal: 1000,
				name: "Fixture damage",
				number: 7,
				participants: 2,
				progress: 420,
				status: "active",
			});
			expect(body.top.map((t) => [t.rank, t.points])).toEqual([
				[1, 300],
				[2, 120],
			]);
			expect(body.you).toEqual({ points: 120, private: false, rank: 2 });
		});

		test("a tied asker sees the same place in the list and in their part", async () => {
			const setPoints = (points: number) =>
				CommunityChallengeContributionModel.updateOne(
					{ steamId: steamIds.Bravo },
					{ $set: { points } }
				);
			await setPoints(300);
			const { body } = await get<ChallengeView>("/challenge", ID.bravo);
			await setPoints(120);
			expect(body.top.map((t) => [t.rank, t.points])).toEqual([
				[1, 300],
				[1, 300],
			]);
			expect(body.you?.rank).toBe(1);
		});

		test("Overtime: the points after the goal and the next stage", async () => {
			const before = await CommunityChallengeWeekModel.findOne({
				week: 7,
			}).lean();
			const play = async (progress: number) => {
				await CommunityChallengeWeekModel.updateOne(
					{ week: 7 },
					{
						$set: {
							completedAt: new Date(),
							overtime: {
								from: 1000,
								reached: 0,
								stages: [
									{ count: 1, share: 50, tier: "uncommon" },
									{ count: 1, share: 100, tier: "rare" },
								],
								startedAt: new Date(),
							},
							progress,
							status: "completed",
						},
					}
				);
				const { body } = await get<ChallengeView>("/challenge", ID.bravo);
				expect(challengeViewSchema.parse(body)).toEqual(body);
				return body.week?.overtime;
			};
			expect(await play(1700)).toEqual({
				goal: 1000,
				points: 700,
				stage: 2,
				stages: 2,
			});
			expect(await play(2500)).toEqual({
				goal: 1000,
				points: 1500,
				stage: null,
				stages: 2,
			});
			await CommunityChallengeWeekModel.updateOne(
				{ week: 7 },
				{
					$set: { progress: before?.progress, status: "active" },
					$unset: { completedAt: 1, overtime: 1 },
				}
			);
		});

		test("without points, or without a link", async () => {
			const hidden = await get<ChallengeView>("/challenge", ID.hidden);
			expect(hidden.body.you).toEqual({
				points: 0,
				private: true,
				rank: null,
			});
			const nobody = await get<ChallengeView>("/challenge", ID.nobody);
			expect(nobody.body.you).toBeNull();
			expect(nobody.body.week?.number).toBe(7);
			expect((await get<ChallengeView>("/challenge")).body.you).toBeNull();
		});
	});
});
