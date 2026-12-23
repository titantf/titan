// New medals and titles (#226): a medal arrives the moment it is earned,
// marked new, without the owner opening the inventory; the daily catch-up
// covers the rest; and the one-time marking of what players already held runs
// once, so it never brings back a mark its owner has cleared.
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

const {
	DonationModel,
	InventoryItemModel,
	MedalGrantModel,
	mongoose,
	NotificationModel,
	StoreItemModel,
	UserModel,
} = await import("@hype/db");
const { withTransaction } = await import("@hype/db/lib/tx");
await import("../../services");
const { medalRoutes } = await import("../../jobs/stream/medal-routes");
const { raiseCareerXp } = await import("../core/career-xp");
const { xpForLevel } = await import("../core/level");
const { markCopiesSeen, newCopyCount } = await import(
	"../inventory/new-copies"
);
const { BOARD_TITLE_KEYS } = await import("../titles/board-items");
const { makePlayer } = await import("../titles/testing");
const { catchUpMedals } = await import("./catch-up");
const { syncMedalItems } = await import("./items");
const { markHeldCopiesNew, NEW_MARKS_SINCE } = await import("./mark-held");
const { medalSyncsSettled, startMedalSync, stopMedalSync, syncMedalsSoon } =
	await import("./sync-soon");

type Player = Awaited<ReturnType<typeof makePlayer>>;

// Every player has career level 1 or more, so every player earns this one.
const FIRST = "career-0-1";
/** Career level 26. */
const SECOND = "career-1-1";
const DONOR = "donor-1";

const medalsOf = async (player: Player) =>
	(await MedalGrantModel.distinct("medal", { userId: player.userId })).map(
		String
	);

const earnXp = (player: Player, xp: number) =>
	withTransaction((session) =>
		raiseCareerXp({
			line: { reason: "test" },
			milliXp: xp * 1000,
			session,
			userId: player.userId,
		})
	);

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await clearTestDatabase();
});

afterEach(async () => {
	stopMedalSync();
	await medalSyncsSettled();
});

afterAll(async () => {
	await clearTestDatabase();
});

describe("a medal the moment it is earned", () => {
	test("nothing is handed out until the server starts it", async () => {
		const player = await makePlayer();
		syncMedalsSoon(player.userId);
		await medalSyncsSettled();
		expect(await medalsOf(player)).toEqual([]);
		expect(await medalRoutes()).toEqual([]);
	});

	test("a level that reaches a medal gives it, marked new, without a note", async () => {
		const player = await makePlayer({ score: xpForLevel(25) });
		await syncMedalItems(player.userId);
		await markCopiesSeen(player.userId);
		expect(await medalsOf(player)).not.toContain(SECOND);

		startMedalSync();
		await earnXp(player, 10);
		await medalSyncsSettled();
		expect(await medalsOf(player)).not.toContain(SECOND);
		expect(await newCopyCount(player.userId)).toBe(0);

		await earnXp(player, xpForLevel(26) - xpForLevel(25));
		await medalSyncsSettled();
		expect(await medalsOf(player)).toContain(SECOND);
		expect(await newCopyCount(player.userId)).toBe(1);
		expect(
			await NotificationModel.countDocuments({ recipientId: player.userId })
		).toBe(0);
	});

	test("XP that is rolled back gives nothing", async () => {
		const player = await makePlayer({ score: xpForLevel(25) });
		await syncMedalItems(player.userId);
		startMedalSync();
		await expect(
			withTransaction(async (session) => {
				await raiseCareerXp({
					line: { reason: "test" },
					milliXp: 100_000_000,
					session,
					userId: player.userId,
				});
				throw new Error("rolled back");
			})
		).rejects.toThrow("rolled back");
		await medalSyncsSettled();
		expect(await medalsOf(player)).not.toContain(SECOND);
	});
});

describe("the change stream routes", () => {
	const routeOf = (routes: StreamRoute[], model: typeof DonationModel) => {
		const name = `medals:${model.collection.collectionName}`;
		const route = routes.find((r) => r.name === name);
		if (!route) {
			throw new Error(`no route ${name}`);
		}
		return route;
	};
	const inserted = (id: unknown): ChangeEvent => ({
		_id: { test: 1 },
		documentKey: { _id: id },
		operationType: "insert",
	});

	test("every route has its own name", async () => {
		startMedalSync();
		const names = (await medalRoutes()).map((route) => route.name);
		expect(names.length).toBeGreaterThan(10);
		expect(new Set(names).size).toBe(names.length);
	});

	test("a donation gives the donor medal at once, marked new", async () => {
		const [player, other] = [await makePlayer(), await makePlayer()];
		startMedalSync();
		const donation = await DonationModel.create({
			amountCents: 100_000,
			currency: "USD",
			date: new Date(),
			steamId: player.steamId,
			userId: player.userId,
		});
		const route = routeOf(await medalRoutes(), DonationModel);
		await route.onChanges([inserted(donation._id)]);
		await medalSyncsSettled();
		const medals = await medalsOf(player);
		expect(medals).toContain(FIRST);
		expect(medals).toContain(DONOR);
		expect(await newCopyCount(player.userId)).toBe(medals.length);
		expect(await medalsOf(other)).toEqual([]);
	});
});

describe("the daily catch-up", () => {
	test("syncs the players of Titan 3 only", async () => {
		const [here, away] = [await makePlayer(), await makePlayer()];
		await UserModel.collection.insertMany([
			{
				_id: here.userId,
				email: "here@steam.invalid",
				name: "here",
				steamId: here.steamId,
				titan3Number: 1,
			},
			{
				_id: away.userId,
				email: "away@steam.invalid",
				name: "away",
				steamId: away.steamId,
			},
		] as never[]);
		const { signal } = new AbortController();
		const first = await catchUpMedals(signal);
		expect(first).toMatchObject({ failed: 0, players: 1 });
		expect(first.granted).toBeGreaterThanOrEqual(1);
		expect(await medalsOf(here)).toContain(FIRST);
		expect(await medalsOf(away)).toEqual([]);
		expect(await catchUpMedals(signal)).toMatchObject({ granted: 0 });
	});
});

describe("the one-time marking", () => {
	const OLD = new Date(NEW_MARKS_SINCE.getTime() - 86_400_000);

	/** A copy as it was made at `createdAt`, without the mark. */
	async function heldCopy(
		player: Player,
		item: Record<string, unknown>,
		createdAt: Date
	) {
		const itemId = new mongoose.Types.ObjectId();
		await StoreItemModel.collection.insertOne({ _id: itemId, ...item });
		const _id = new mongoose.Types.ObjectId();
		await InventoryItemModel.collection.insertOne({
			_id,
			createdAt,
			itemId,
			steamId: player.steamId,
			userId: player.userId,
		} as never);
		return _id;
	}

	test("marks held medals and titles, once, and nothing else", async () => {
		const [a, b, c] = [
			await makePlayer(),
			await makePlayer(),
			await makePlayer(),
		];
		await heldCopy(a, { medalKey: FIRST, name: "medal" }, OLD);
		await heldCopy(b, { name: "title", titleKey: BOARD_TITLE_KEYS[0] }, OLD);
		await heldCopy(b, { name: "hat" }, OLD);
		// Arrived marked and was looked at by its owner: stays cleared.
		await heldCopy(c, { medalKey: SECOND, name: "seen" }, new Date());

		const expected = { already: false, medals: 1, players: 2, titles: 1 };
		expect(await markHeldCopiesNew({ write: false })).toEqual(expected);
		expect(await newCopyCount(a.userId)).toBe(0);

		expect(await markHeldCopiesNew({ write: true })).toEqual(expected);
		expect(await newCopyCount(a.userId)).toBe(1);
		expect(await newCopyCount(b.userId)).toBe(1);
		expect(await newCopyCount(c.userId)).toBe(0);

		// The owner looks at it; a second run does not mark it again.
		await markCopiesSeen(a.userId);
		expect(await markHeldCopiesNew({ write: true })).toMatchObject({
			already: true,
			medals: 0,
		});
		expect(await newCopyCount(a.userId)).toBe(0);
	});

	test("two runs at once mark once", async () => {
		const player = await makePlayer();
		await heldCopy(player, { medalKey: FIRST, name: "medal" }, OLD);
		const runs = await Promise.all([
			markHeldCopiesNew({ write: true }),
			markHeldCopiesNew({ write: true }),
		]);
		expect(runs.filter((run) => !run.already)).toHaveLength(1);
		expect(await newCopyCount(player.userId)).toBe(1);
	});
});
