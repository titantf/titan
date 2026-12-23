// GET /api/challenges/community: the current week, the top 10 and the
// signed-in viewer's own part (points and place), null when signed out; the
// last weeks with their best players and what was really paid (#1504).
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";

import type { CommunityOverview } from "@hype/contracts/challenges";
import {
	CommunityChallengeContributionModel,
	CommunityChallengeModel,
	CommunityChallengeWeekModel,
	CommunityRewardModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";
import { Hono } from "hono";

import type { AppEnv } from "../../lib/http";
import { clearCache } from "../../services/stats/cache";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

const DB_URL = SERVER_TEST_DB_URL;
const HOUR = 3_600_000;

process.env.DATABASE_URL = DB_URL;
process.env.JOBS_ENABLED = "false";
const { onError } = await import("../../lib/http");
const { challengesRoutes } = await import("../challenges");

setDefaultTimeout(60_000);

const app = new Hono<AppEnv>();
app.use(async (c, next) => {
	const id = c.req.header("x-test-user");
	const profile = id ? await ProfileModel.findOne({ userId: id }) : null;
	c.set(
		"user",
		id
			? ({ id, role: "user" } as unknown as NonNullable<
					AppEnv["Variables"]["user"]
				>)
			: null
	);
	c.set("profile", profile as AppEnv["Variables"]["profile"]);
	await next();
});
app.route("/api/challenges", challengesRoutes);
app.onError(onError);

let seq = 0;
async function makePlayer() {
	seq += 1;
	const userId = new mongoose.Types.ObjectId();
	const steamId = String(76_561_198_200_000_000n + BigInt(seq));
	await ProfileModel.create({ steamId, userId });
	return { steamId, userId };
}

type Player = Awaited<ReturnType<typeof makePlayer>>;
type RowStatus = "paid" | "pending" | "skipped";

/** A week that ended: its goal met, unless the patch says so. */
async function pastWeek(week: number, patch: Record<string, unknown> = {}) {
	const challenge = await CommunityChallengeModel.create({
		name: `Challenge ${week}`,
		points: 1000,
	});
	const ended = Date.now() - (100 - week) * 24 * HOUR;
	const doc = await CommunityChallengeWeekModel.create({
		challengeId: challenge._id,
		completedAt: new Date(ended - HOUR),
		expiresAt: new Date(ended),
		goal: 1000,
		progress: 1000,
		startedAt: new Date(ended - 7 * 24 * HOUR),
		status: "completed",
		week,
		...patch,
	});
	return doc._id;
}

/** Helpers of a week, with the goal's chest paid or not. */
const helped = (
	weekId: mongoose.Types.ObjectId,
	players: readonly (readonly [Player, number])[],
	paid: boolean
) =>
	CommunityChallengeContributionModel.insertMany(
		players.map(([player, points]) => ({
			...player,
			points,
			rewardedAt: paid ? new Date() : null,
			weekId,
		}))
	);

async function overview(userId?: mongoose.Types.ObjectId) {
	const res = await app.request("/api/challenges/community", {
		headers: userId ? { "x-test-user": String(userId) } : {},
	});
	expect(res.status).toBe(200);
	return (await res.json()) as CommunityOverview;
}

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(DB_URL);
	}
	await resetTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

describe("GET /community", () => {
	test("sends the top 10 and the viewer's own points and place", async () => {
		const challenge = await CommunityChallengeModel.create({
			name: "Deal damage",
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
		const players = await Promise.all(
			Array.from({ length: 12 }, () => makePlayer())
		);
		await CommunityChallengeContributionModel.insertMany(
			players.map((p, i) => ({
				points: (i + 1) * 10,
				steamId: p.steamId,
				userId: p.userId,
				weekId: week._id,
			}))
		);
		const idle = await makePlayer();

		const out = await overview();
		expect(out.current?.participants).toBe(12);
		expect(out.current?.topContributors).toHaveLength(10);
		expect(out.current?.topContributors[0]?.points).toBe(120);
		expect(out.you).toBeNull();

		// Third from the top: 100 points, two players ahead.
		const third = players.at(9);
		if (!third) {
			throw new Error("no player");
		}
		expect((await overview(third.userId)).you).toEqual({
			points: 100,
			rank: 3,
		});
		expect((await overview(idle.userId)).you).toEqual({
			points: 0,
			rank: null,
		});
	});

	test("the last weeks: helpers, best players and what was paid", async () => {
		const [first, second, third, out] = await Promise.all([
			makePlayer(),
			makePlayer(),
			makePlayer(),
			makePlayer(),
		]);
		await UserModel.create({
			_id: out.userId,
			email: `${out.steamId}@steam.invalid`,
			name: "proof bot",
			seasonExcluded: true,
			steamId: out.steamId,
		});
		// By place: two players paid, one row skipped and one still to pay.
		const byPlace = await pastWeek(5, { rewardsByPlace: true });
		await helped(
			byPlace,
			[
				[out, 900],
				[second, 200],
				[first, 300],
				[third, 100],
			],
			true
		);
		const row = (player: Player, rank: number, status: RowStatus) => ({
			...player,
			rank,
			status,
			weekId: byPlace,
		});
		await CommunityRewardModel.insertMany([
			{
				...row(first, 1, "paid"),
				chests: [{ count: 2, tier: "legendary" }],
				gems: 1000,
			},
			{
				...row(second, 30, "paid"),
				chests: [
					{ count: 1, tier: "epic" },
					{ count: 1, tier: "legendary" },
				],
				gems: 50,
			},
			{ ...row(third, 3, "pending"), gems: 1000 },
			{ ...row(out, 4, "skipped"), gems: 400, skip: "excluded" },
		]);
		// From before the rewards by place: the Legendary chest only.
		await helped(await pastWeek(4), [[first, 10]], true);
		// Its goal missed, nobody paid; and one nobody helped with.
		const missed = { completedAt: null, progress: 620, status: "active" };
		await helped(await pastWeek(3, missed), [[second, 620]], false);
		await pastWeek(2, { ...missed, progress: 0 });
		clearCache("community:");
		clearCache("seasons:");

		const { recent } = await overview();
		const week = (n: number) => recent.find((w) => w.week === n);
		expect(recent.map((w) => w.week)).toEqual([7, 5, 4, 3, 2]);
		expect(week(5)).toMatchObject({
			challengeName: "Challenge 5",
			paid: {
				everyone: true,
				places: {
					chests: [
						{ count: 3, tier: "legendary" },
						{ count: 1, tier: "epic" },
					],
					gems: 1050,
				},
			},
			participants: 4,
			status: "completed",
		});
		expect(
			week(5)?.topContributors?.map((t) => [t.user.steamId, t.points])
		).toEqual([
			[first.steamId, 300],
			[second.steamId, 200],
			[third.steamId, 100],
		]);
		expect(week(4)?.paid).toEqual({ everyone: true, places: null });
		expect(week(3)).toMatchObject({
			paid: null,
			participants: 1,
			percent: 62,
			status: "active",
		});
		expect(week(2)).toMatchObject({
			paid: null,
			participants: 0,
			topContributors: [],
		});
	});

	test("sends the reward chests as store items; a missing one is left out", async () => {
		await StoreItemModel.create([
			{ legacyId: 2517, name: "Epic Chest", quality: "epic", type: "chest" },
			{
				legacyId: 2518,
				name: "Legendary Chest",
				quality: "legendary",
				type: "chest",
			},
		]);
		clearCache("community:");
		const { chests } = await overview();
		expect(Object.keys(chests ?? {}).sort()).toEqual(["epic", "legendary"]);
		expect(chests?.legendary?.name).toBe("Legendary Chest");
		expect(chests?.legendary?.itemId).toBeTruthy();
	});
});
