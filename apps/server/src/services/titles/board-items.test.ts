// Board titles as items (#945, #843): each title of the day and each region
// owner title is one item that moves to each new holder. The old holder's
// copy ends ("revoked"), the new holder gets one with one "New title" note,
// a repeat winner keeps theirs, nobody keeps it while the title rests, and a
// staff revoke takes it back at once. Nothing is ever equipped.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const {
	DailyTitleModel,
	InventoryItemModel,
	ItemHistoryModel,
	LoadoutSlotModel,
	NotificationModel,
	StoreItemModel,
	TitleGrantModel,
} = await import("@hype/db");
const { isTitleKey } = await import("@hype/contracts/title-keys");
const { ALL_TITLES, regionOwnerId } = await import(
	"@hype/contracts/titles-catalog"
);
await import("../../services");
const { runTitleAwards } = await import("./award");
const {
	BOARD_TITLE_DEFINITIONS,
	BOARD_TITLE_KEYS,
	boardTitleKey,
	boardTitlesBackfilled,
	runBoardTitleSync,
} = await import("./board-items");
const { activeTitleKeys, ensureGrant } = await import("./grants");
const { addDays, dayPeriod, utcDayKey, weekPeriod } = await import("./periods");
const { markCopiesSeen, newCopyCount } = await import(
	"../inventory/new-copies"
);
const { revokeTitle } = await import("./revoke");
const t = await import("./testing");

type Player = Awaited<ReturnType<typeof t.makePlayer>>;

const GIFT = "leaderboard.daily.gift-giver";
const SEA = "leaderboard.region.sea";
/** A Monday long past: the sync reads the clock it is given. */
const D0 = "2026-11-02";

const noon = (day: string) =>
	new Date(dayPeriod(day).start.getTime() + 12 * 3_600_000);

/** The row of a title for one day; no player = the title rests. */
function dayRow(titleId: string, day: string, player?: Player) {
	const period = dayPeriod(day);
	return DailyTitleModel.collection.insertOne({
		awardedAt: period.start,
		boostPct: 0,
		day,
		endsAt: period.end,
		period: "day",
		startsAt: period.start,
		titleId,
		value: player ? 5 : 0,
		...(player ? { steamId: player.steamId, userId: player.userId } : {}),
	});
}

const copies = (player: Player) =>
	InventoryItemModel.countDocuments({ userId: player.userId });
const notices = (player: Player) =>
	NotificationModel.countDocuments({
		recipientId: player.userId,
		type: "title.granted",
	});

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
});

describe("keys and items", () => {
	test("every board title has a registry key and an item", async () => {
		expect(boardTitleKey("gift-giver")).toBe(GIFT);
		expect(boardTitleKey(regionOwnerId("sea"))).toBe(SEA);
		expect(boardTitleKey("no-such-title")).toBeNull();
		expect(BOARD_TITLE_KEYS).toHaveLength(ALL_TITLES.length);
		expect(BOARD_TITLE_KEYS.every(isTitleKey)).toBe(true);

		await runBoardTitleSync({ now: noon(D0) });
		await runBoardTitleSync({ now: noon(D0) });
		const items = await StoreItemModel.find(
			{ titleKey: { $in: [...BOARD_TITLE_KEYS] } },
			{ function: 1, name: 1, titleKey: 1 }
		).lean();
		expect(items).toHaveLength(BOARD_TITLE_DEFINITIONS.length);
		const byKey = new Map(items.map((i) => [i.titleKey, i]));
		expect(byKey.get(GIFT)).toMatchObject({
			function: "F2695C",
			name: "Title: Secret Saxton",
		});
		expect(byKey.get(SEA)).toMatchObject({
			function: "35D6BE",
			name: "Title: SEA Owner",
		});
	});
});

describe("moving", () => {
	test("the first run gives today's holders their items silently", async () => {
		const [giver, owner] = await t.makePlayers(2);
		await dayRow("gift-giver", D0, giver);
		const week = weekPeriod(D0);
		await DailyTitleModel.collection.insertOne({
			awardedAt: week.start,
			boostPct: 15,
			day: D0,
			endsAt: week.end,
			period: "week",
			startsAt: week.start,
			steamId: owner.steamId,
			titleId: regionOwnerId("sea"),
			userId: owner.userId,
			value: 90_000,
		});

		const first = await runBoardTitleSync({ now: noon(D0) });
		expect(first).toMatchObject({ backfill: true, failed: 0, granted: 2 });
		expect(await boardTitlesBackfilled()).toBe(true);
		expect(await activeTitleKeys(giver.userId)).toEqual([GIFT]);
		expect(await activeTitleKeys(owner.userId)).toEqual([SEA]);
		expect(await NotificationModel.countDocuments({})).toBe(0);
		expect(await LoadoutSlotModel.countDocuments({})).toBe(0);

		const again = await runBoardTitleSync({ now: noon(D0) });
		expect(again).toMatchObject({ backfill: false, granted: 0, revoked: 0 });
	});

	test("the item moves to each new holder, with its history", async () => {
		const [a, b] = await t.makePlayers(2);
		await dayRow("gift-giver", D0, a);
		await runBoardTitleSync({ now: noon(D0) });

		// Past midnight, before the award: the item stays where it is.
		const d1 = addDays(D0, 1);
		expect(await runBoardTitleSync({ now: dayPeriod(d1).start })).toMatchObject(
			{ granted: 0, revoked: 0 }
		);
		expect(await activeTitleKeys(a.userId)).toEqual([GIFT]);

		// B won it: A's copy ends, B gets one and one notice.
		await dayRow("gift-giver", d1, b);
		expect(await runBoardTitleSync({ now: noon(d1) })).toMatchObject({
			granted: 1,
			revoked: 1,
		});
		expect(await activeTitleKeys(a.userId)).toEqual([]);
		expect(await copies(a)).toBe(0);
		expect(await activeTitleKeys(b.userId)).toEqual([GIFT]);
		expect(await copies(b)).toBe(1);
		expect(await notices(b)).toBe(1);
		expect(await notices(a)).toBe(0);
		expect(await ItemHistoryModel.countDocuments({ event: "revoked" })).toBe(1);

		// B wins again: nothing moves, no second notice.
		const d2 = addDays(D0, 2);
		await dayRow("gift-giver", d2, b);
		expect(await runBoardTitleSync({ now: noon(d2) })).toMatchObject({
			granted: 0,
			revoked: 0,
		});
		expect(await notices(b)).toBe(1);

		// Nobody reached the minimum: the title rests, nobody keeps the item.
		const d3 = addDays(D0, 3);
		await dayRow("gift-giver", d3);
		expect(await runBoardTitleSync({ now: noon(d3) })).toMatchObject({
			revoked: 1,
		});
		expect(await activeTitleKeys(b.userId)).toEqual([]);

		// Owner history: every holder, in order.
		const history = await TitleGrantModel.find({ key: GIFT })
			.sort({ grantedAt: 1, _id: 1 })
			.lean();
		expect(history.map((g) => String(g.userId))).toEqual([a.id, b.id]);
		expect(history.every((g) => g.removedAt instanceof Date)).toBe(true);
		expect(await LoadoutSlotModel.countDocuments({})).toBe(0);
	});

	test("the title is new each time it moves to a holder", async () => {
		const [a, b] = await t.makePlayers(2);
		const award = async (offset: number, winner: Player) => {
			const day = addDays(D0, offset);
			await dayRow("gift-giver", day, winner);
			await runBoardTitleSync({ now: noon(day) });
		};
		await award(0, a);
		expect(await newCopyCount(a.userId)).toBe(1);
		expect(await markCopiesSeen(a.userId)).toBe(1);

		// A wins again: the same copy stays, seen.
		await award(1, a);
		expect(await newCopyCount(a.userId)).toBe(0);

		await award(2, b);
		expect(await newCopyCount(a.userId)).toBe(0);
		expect(await newCopyCount(b.userId)).toBe(1);

		// Back to A, who held it before: new again.
		await award(3, a);
		expect(await newCopyCount(a.userId)).toBe(1);
		expect(await newCopyCount(b.userId)).toBe(0);
	});

	test("a grant staff made by hand is left alone", async () => {
		const [a, b] = await t.makePlayers(2);
		await runBoardTitleSync({ now: noon(D0) });
		await ensureGrant({ key: GIFT, source: "staff", userId: a.userId });
		await dayRow("gift-giver", D0, b);
		expect(await runBoardTitleSync({ now: noon(D0) })).toMatchObject({
			granted: 1,
			revoked: 0,
		});
		expect(await activeTitleKeys(a.userId)).toEqual([GIFT]);
	});

	test("a staff revoke takes the item back at once", async () => {
		const [cheat, staff] = await t.makePlayers(2);
		const today = utcDayKey(new Date());
		const { insertedId } = await dayRow("gift-giver", today, cheat);
		await runBoardTitleSync();
		expect(await activeTitleKeys(cheat.userId)).toEqual([GIFT]);

		await revokeTitle(
			String(insertedId),
			{ id: staff.id, name: "Admin" },
			"Gifting to alts"
		);
		expect(await activeTitleKeys(cheat.userId)).toEqual([]);
		expect(await copies(cheat)).toBe(0);
		// The revoked row stays the latest: nobody gets the item until it moves.
		expect(await runBoardTitleSync()).toMatchObject({ granted: 0 });
	});
});

describe("the scheduled award", () => {
	test("gives the items to the new winners after the titles", async () => {
		const now = new Date();
		const yesterday = addDays(utcDayKey(now), -1);
		const [giver, r1, r2, r3] = await t.makePlayers(4);
		const at = dayPeriod(yesterday).start;
		await Promise.all(
			[r1, r2, r3].map((to, i) =>
				t.gift(giver, to, new Date(at.getTime() + (i + 1) * 3_600_000))
			)
		);
		const result = await runTitleAwards(now);
		expect(result.items).toMatchObject({ backfill: true, failed: 0 });
		expect(await activeTitleKeys(giver.userId)).toContain(GIFT);
		expect(await LoadoutSlotModel.countDocuments({})).toBe(0);
	});
});
