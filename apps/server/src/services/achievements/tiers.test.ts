// New achievement coins (#343): one notification for each coin, once, and a
// line in game for a player who is on a server; nothing for what a player had
// before the first look or what a backfill adds.
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type { StreamRoute } from "../../jobs/stream/watcher";
import type { ChangeEvent } from "../../lib/change-stream";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { ACHIEVEMENTS } = await import("@hype/contracts/achievements");
const {
	AchievementTierModel,
	ContractModel,
	ContractRunModel,
	GamePlayerPushModel,
	GamePresenceModel,
	mongoose,
	NotificationModel,
	PostModel,
	ProfileModel,
	UserModel,
} = await import("@hype/db");
const { withTransaction } = await import("@hype/db/lib/tx");
await import("../../services");
const { achievementRoutes } = await import(
	"../../jobs/stream/achievement-routes"
);
const { raiseCareerXp } = await import("../core/career-xp");
const { xpForLevel } = await import("../core/level");
const { contractDone, likePost, makePlayer, post } = await import(
	"../titles/testing"
);
const { firstLookAtTiers, markAllTiers } = await import("./catch-up");
const {
	achievementSyncsSettled,
	startAchievementSync,
	stopAchievementSync,
	syncTiersSoon,
	tierStepsSoon,
} = await import("./sync-soon");
const { syncAchievementTiers } = await import("./tiers");
const { achievementNumbersOf } = await import("./numbers");

type Player = Awaited<ReturnType<typeof makePlayer>>;

const DAY_MS = 86_400_000;

const setKills = (player: Player, kills: number) =>
	ProfileModel.updateOne(
		{ userId: player.userId },
		{ $set: { "stats.kills": kills } }
	);

/** The coins `player` was told about, as "<achievement>:<tier>". */
async function toldOf(player: Player): Promise<string[]> {
	const rows = await NotificationModel.find({
		recipientId: player.userId,
		type: "achievement.tier",
	})
		.sort({ _id: 1 })
		.lean<{ payload: { achievement: string; tier: number } }[]>();
	return rows.map(({ payload }) => `${payload.achievement}:${payload.tier}`);
}

/** A player the site has looked at. */
async function knownPlayer(kills = 0): Promise<Player> {
	const player = await makePlayer({ stats: { kills } });
	await syncAchievementTiers(player.userId, "first");
	return player;
}

const titan3User = (player: Player, titan3Number: number) =>
	UserModel.collection.insertOne({
		_id: player.userId,
		email: `${player.steamId}@steam.invalid`,
		name: "player",
		steamId: player.steamId,
		titan3Number,
	} as never);

const inserted = (id: unknown): ChangeEvent => ({
	_id: { test: 1 },
	documentKey: { _id: id },
	operationType: "insert",
});

const updated = (id: unknown): ChangeEvent => ({
	...inserted(id),
	operationType: "update",
});

function routeOf(name: string): StreamRoute {
	const route = achievementRoutes().find((r) => r.name === name);
	if (!route) {
		throw new Error(`no route ${name}`);
	}
	return route;
}

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await clearTestDatabase();
});

afterEach(async () => {
	stopAchievementSync();
	await achievementSyncsSettled();
});

afterAll(async () => {
	await clearTestDatabase();
});

describe("looking at a player", () => {
	test("the first look notes what is there and tells nothing", async () => {
		const player = await makePlayer({ stats: { kills: 1500 } });
		expect(await syncAchievementTiers(player.userId)).toEqual({
			marked: 2,
			player: true,
			told: 0,
		});
		expect(await toldOf(player)).toEqual([]);
		// A row for every achievement, so the next coin of each is told.
		const looked = await AchievementTierModel.distinct("achievement", {
			userId: player.userId,
		});
		expect(looked).toHaveLength(ACHIEVEMENTS.length);
	});

	test("a new coin is told once", async () => {
		const player = await knownPlayer(99);
		await setKills(player, 100);
		expect((await syncAchievementTiers(player.userId)).told).toBe(1);
		expect((await syncAchievementTiers(player.userId)).told).toBe(0);
		const notes = await NotificationModel.find({
			recipientId: player.userId,
		}).lean();
		expect(notes).toHaveLength(1);
		expect(notes[0]).toMatchObject({
			category: "activity",
			message: "Get 100 kills: done. All your coins are on your profile.",
			payload: {
				achievement: "body-count",
				href: `/u/${player.steamId}/achievements`,
				tier: 0,
			},
			title: "Bronze coin: Body Count",
			type: "achievement.tier",
		});
	});

	test("a jump over several goals tells each coin", async () => {
		const player = await knownPlayer();
		await setKills(player, 12_000);
		await syncAchievementTiers(player.userId);
		expect(await toldOf(player)).toEqual([
			"body-count:0",
			"body-count:1",
			"body-count:2",
		]);
	});

	test("a number that drops and climbs again tells nothing twice", async () => {
		const player = await knownPlayer();
		for (const kills of [100, 50, 100]) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			await setKills(player, kills);
			await syncAchievementTiers(player.userId);
		}
		expect(await toldOf(player)).toEqual(["body-count:0"]);
	});

	test("two looks at once tell a coin once", async () => {
		const player = await knownPlayer();
		await setKills(player, 100);
		await Promise.all([
			syncAchievementTiers(player.userId),
			syncAchievementTiers(player.userId),
			syncAchievementTiers(player.userId),
		]);
		expect(await toldOf(player)).toEqual(["body-count:0"]);
	});

	test("a quiet look notes a coin for good", async () => {
		const player = await knownPlayer();
		await setKills(player, 100);
		await syncAchievementTiers(player.userId, "quiet", { dryRun: true });
		expect(
			await AchievementTierModel.countDocuments({
				tier: 0,
				userId: player.userId,
			})
		).toBe(0);
		expect(await syncAchievementTiers(player.userId, "quiet")).toMatchObject({
			marked: 1,
			told: 0,
		});
		await syncAchievementTiers(player.userId);
		expect(await toldOf(player)).toEqual([]);
	});

	test("a user without a profile is left alone", async () => {
		expect(
			await syncAchievementTiers(new mongoose.Types.ObjectId())
		).toMatchObject({ marked: 0, player: false });
		expect(await AchievementTierModel.countDocuments()).toBe(0);
	});
});

describe("contracts that players write (#6324)", () => {
	/** `count` finished runs, of a contract a player wrote or of others. */
	async function finish(player: Player, count: number, written: boolean) {
		const contract = written
			? await ContractModel.create({
					enabled: false,
					kind: "player",
					name: "Workshop",
				})
			: null;
		await ContractRunModel.collection.insertMany(
			Array.from({ length: count }, () => ({
				completedAt: new Date(),
				contractId: contract?._id ?? new mongoose.Types.ObjectId(),
				status: "rewarded",
				steamId: player.steamId,
				userId: player.userId,
			})) as never[]
		);
	}

	test("strike no coin, and the profile still counts them", async () => {
		const player = await knownPlayer();
		await finish(player, 5, true);
		await finish(player, 4, false);
		await syncAchievementTiers(player.userId);
		expect(await toldOf(player)).toEqual([]);
		const numbers = await achievementNumbersOf(player);
		expect(numbers.contractorCoin).toEqual({ contracts: 4, tier: -1 });
		expect(numbers.stats.contractsCompleted).toBe(9);
		await finish(player, 1, false);
		await syncAchievementTiers(player.userId);
		expect(await toldOf(player)).toEqual(["contractor:0"]);
	});

	test("a coin from before stays, and the next one needs its goal", async () => {
		const player = await knownPlayer();
		await finish(player, 25, true);
		// Noted while every contract counted: Bronze and Silver.
		await AchievementTierModel.insertMany(
			[0, 1].map((tier) => ({
				achievement: "contractor",
				markedAt: new Date(),
				tier,
				told: true,
				userId: player.userId,
			}))
		);
		await finish(player, 5, false);
		await syncAchievementTiers(player.userId);
		expect(await toldOf(player)).toEqual([]);
		expect((await achievementNumbersOf(player)).contractorCoin).toEqual({
			contracts: 5,
			tier: 1,
		});
		await finish(player, 95, false);
		await syncAchievementTiers(player.userId);
		expect(await toldOf(player)).toEqual(["contractor:2"]);
	});
});

describe("in game", () => {
	const joinServer = (player: Player, endedAt: Date | null) =>
		GamePresenceModel.create({
			endedAt,
			installId: "install",
			lastSeenAt: new Date(),
			serverId: new mongoose.Types.ObjectId(),
			sessionId: `install:${player.id}`,
			startedAt: new Date(),
			steamId: player.steamId,
			userId: player.userId,
		});

	test("only a player who is on a server gets the line", async () => {
		const [here, gone] = [await knownPlayer(), await knownPlayer()];
		await joinServer(here, null);
		await joinServer(gone, new Date());
		for (const player of [here, gone]) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			await setKills(player, 100);
			await syncAchievementTiers(player.userId);
			expect(await toldOf(player)).toEqual(["body-count:0"]);
		}
		const lines =
			await GamePlayerPushModel.find().lean<
				{ notice: { data: { text: string } }; steamId: string }[]
			>();
		expect(lines).toHaveLength(1);
		expect(lines[0]?.steamId).toBe(here.steamId);
		expect(lines[0]?.notice.data.text).toBe(
			"You earned the Bronze coin: Body Count. See !achievements."
		);
	});
});

describe("the moment a coin is earned", () => {
	const earnXp = (player: Player, xp: number, fail = false) =>
		withTransaction(async (session) => {
			await raiseCareerXp({
				line: { reason: "test" },
				milliXp: xp * 1000,
				session,
				userId: player.userId,
			});
			if (fail) {
				throw new Error("rolled back");
			}
		});

	test("nobody is told until the server starts it", async () => {
		const player = await knownPlayer();
		await setKills(player, 100);
		syncTiersSoon(player.userId);
		await achievementSyncsSettled();
		expect(await toldOf(player)).toEqual([]);
		expect(achievementRoutes()).toEqual([]);
	});

	test("only a step over a goal looks at the player", async () => {
		const player = await knownPlayer();
		await setKills(player, 100);
		startAchievementSync();
		const step = { achievement: "body-count", after: 99, before: 90 };
		tierStepsSoon(player.userId, [step]);
		await achievementSyncsSettled();
		expect(await toldOf(player)).toEqual([]);
		tierStepsSoon(player.userId, [{ ...step, after: 100 }]);
		await achievementSyncsSettled();
		expect(await toldOf(player)).toEqual(["body-count:0"]);
	});

	test("a level that reaches a goal is told, a rolled back one is not", async () => {
		const player = await knownPlayer();
		startAchievementSync();
		await expect(earnXp(player, xpForLevel(10), true)).rejects.toThrow(
			"rolled back"
		);
		await achievementSyncsSettled();
		expect(await toldOf(player)).toEqual([]);
		await earnXp(player, xpForLevel(10));
		await achievementSyncsSettled();
		expect(await toldOf(player)).toEqual(["climbing-the-ladder:0"]);
	});
});

describe("the change stream routes", () => {
	test("every route has its own name", () => {
		startAchievementSync();
		const names = achievementRoutes().map((route) => route.name);
		expect(names.length).toBeGreaterThan(15);
		expect(new Set(names).size).toBe(names.length);
	});

	test("a first post tells its author", async () => {
		const player = await knownPlayer();
		startAchievementSync();
		const id = await post(player);
		await routeOf("achievements:social_posts").onChanges([inserted(id)]);
		await achievementSyncsSettled();
		expect(await toldOf(player)).toEqual(["town-crier:0"]);
	});

	test("the tenth like tells the author", async () => {
		const [author, fan] = [await knownPlayer(), await knownPlayer()];
		const id = await post(author, { likeCount: 9 });
		await syncAchievementTiers(author.userId, "quiet");
		startAchievementSync();
		await likePost(id, fan, new Date());
		await PostModel.collection.updateOne(
			{ _id: id },
			{ $inc: { likeCount: 1 } }
		);
		await routeOf("achievements:social_posts.liked").onChanges([updated(id)]);
		await achievementSyncsSettled();
		expect(await toldOf(author)).toEqual(["crowd-favourite:0"]);
		expect(await toldOf(fan)).toEqual([]);
	});

	test("rows of a backfill are noted and not told", async () => {
		const player = await knownPlayer();
		startAchievementSync();
		const route = routeOf("achievements:contract_runs");
		const finish = async (at: Date) => {
			const { insertedId } = await contractDone(player, at);
			await route.onChanges([inserted(insertedId)]);
			await achievementSyncsSettled();
		};
		for (let i = 0; i < 5; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one after the other
			await finish(new Date(Date.now() - 30 * DAY_MS));
		}
		expect(await toldOf(player)).toEqual([]);
		// The next goal is 25: fill up to 24 without a word, then finish one now.
		await ContractRunModel.collection.insertMany(
			Array.from({ length: 19 }, () => ({
				completedAt: new Date(),
				contractId: new mongoose.Types.ObjectId(),
				status: "rewarded",
				steamId: player.steamId,
				userId: player.userId,
			})) as never[]
		);
		await finish(new Date());
		expect(await toldOf(player)).toEqual(["contractor:1"]);
	});

	test("a new profile is looked at without a word", async () => {
		const player = await makePlayer({ stats: { kills: 100 } });
		startAchievementSync();
		const profile = await ProfileModel.findOne({
			userId: player.userId,
		}).lean();
		await routeOf("achievements:profiles").onChanges([inserted(profile?._id)]);
		await achievementSyncsSettled();
		expect(await toldOf(player)).toEqual([]);
		await setKills(player, 1000);
		await syncAchievementTiers(player.userId);
		expect(await toldOf(player)).toEqual(["body-count:1"]);
	});
});

describe("the looks at every player", () => {
	test("the daily look leaves a missed coin for the next live look", async () => {
		const [fresh, known] = [
			await makePlayer({ stats: { kills: 100 } }),
			await knownPlayer(),
		];
		await titan3User(fresh, 1);
		await titan3User(known, 2);
		await setKills(known, 100);
		const { signal } = new AbortController();
		expect(await firstLookAtTiers(signal)).toEqual({
			failed: 0,
			marked: 1,
			players: 2,
		});
		await syncAchievementTiers(fresh.userId);
		await syncAchievementTiers(known.userId);
		expect(await toldOf(fresh)).toEqual([]);
		expect(await toldOf(known)).toEqual(["body-count:0"]);
	});

	test("the script notes everything, and a dry run nothing", async () => {
		const player = await knownPlayer();
		await titan3User(player, 1);
		await setKills(player, 100);
		const { signal } = new AbortController();
		const expected = { failed: 0, marked: 1, players: 1 };
		expect(await markAllTiers(signal, { write: false })).toEqual(expected);
		expect(await markAllTiers(signal, { write: true })).toEqual(expected);
		expect(await markAllTiers(signal, { write: true })).toMatchObject({
			marked: 0,
		});
		await syncAchievementTiers(player.userId);
		expect(await toldOf(player)).toEqual([]);
	});
});
