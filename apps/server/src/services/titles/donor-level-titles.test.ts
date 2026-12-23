// Donor level titles (#676): a donor holds exactly their level's title from
// the lifetime total of payments and trade bot gifts; a new payment moves it
// up with no staff action. Past donors get theirs in a silent backfill of its
// own (no "New title" notice), and a rerun changes nothing.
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
	DonationModel,
	FxRateModel,
	mongoose,
	NotificationModel,
	RoleLevelModel,
	StoreItemModel,
	TitleGrantModel,
	TradeBotDonationModel,
} = await import("@hype/db");
await import("../../services");
const { activeTitleKeys } = await import("./grants");
const {
	DONOR_LEVEL_TITLE_DEFINITIONS,
	DONOR_LEVEL_TITLE_KEYS,
	donorLevelOf,
	donorTotals,
} = await import("./donor-level-titles");
const {
	donorLevelTitlesBackfilled,
	ROLE_TITLE_BACKFILL_ID,
	runRoleTitleSync,
	syncRoleTitlesOf,
} = await import("./role-sync");
const { makePlayer } = await import("./testing");

type Player = Awaited<ReturnType<typeof makePlayer>>;

let seq = 0;

/** A payment of `cents` in `currency` on `day`. */
const pay = (player: Player, cents: number, currency = "USD", day = "") => {
	seq += 1;
	return DonationModel.collection.insertOne({
		amountCents: cents,
		createdAt: new Date(),
		currency,
		date: day ? new Date(`${day}T12:00:00.000Z`) : new Date(),
		months: 1,
		steamId: player.steamId,
		type: "plus",
		userId: player.userId,
	});
};

/** A trade bot gift worth `cents`, in `state`. */
const gift = (player: Player, cents: number, state = "received") => {
	seq += 1;
	return TradeBotDonationModel.collection.insertOne({
		_id: `offer-${seq}`,
		items: [],
		state,
		steamId: player.steamId,
		valueCents: cents,
	} as never);
};

const keysOf = async (player: Player) =>
	(await activeTitleKeys(player.userId)).sort();

const notices = (player: Player) =>
	NotificationModel.countDocuments({
		recipientId: player.userId,
		type: "title.granted",
	});

/** The role titles' backfill ran long before the donor titles existed. */
const oldBackfillDone = () =>
	mongoose.connection
		.collection<{ _id: string; at: Date; changed: number }>("data_migrations")
		.insertOne({ _id: ROLE_TITLE_BACKFILL_ID, at: new Date(), changed: 0 });

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
});

describe("lifetime total", () => {
	test("payments at their day's rate plus received gifts", async () => {
		await FxRateModel.create({ day: "2024-01-10", perUsd: { SGD: 1.25 } });
		const donor = await makePlayer();
		await pay(donor, 2000);
		await pay(donor, 1250, "SGD", "2024-01-11");
		await gift(donor, 500);
		await gift(donor, 9900, "reversed");
		await gift(donor, 9900, "released");
		const nobody = await makePlayer();
		const totals = await donorTotals();
		expect(totals.get(donor.id)).toBe(2000 + 1000 + 500);
		expect(totals.has(nobody.id)).toBe(false);
		expect(await donorLevelOf(donor.id)).toEqual({
			level: 2,
			name: "Backer",
			next: { cents: 7500, name: "Patron" },
		});
		expect(await donorLevelOf(nobody.id)).toBeNull();
		expect(await donorLevelOf("not-an-id")).toBeNull();
	});
});

describe("donor titles", () => {
	test("one per level, in the donor badge's emerald", async () => {
		await runRoleTitleSync();
		const items = await StoreItemModel.find(
			{ titleKey: { $in: [...DONOR_LEVEL_TITLE_KEYS] } },
			{ function: 1, name: 1, titleKey: 1 }
		).lean();
		expect(items).toHaveLength(DONOR_LEVEL_TITLE_DEFINITIONS.length);
		const byKey = new Map(items.map((i) => [i.titleKey, i]));
		expect(byKey.get("donor.1")).toMatchObject({
			function: "2FA36B",
			name: "Title: Supporter",
		});
		expect(byKey.get("donor.5")?.name).toBe("Title: Titan");
	});

	test("past donors get theirs silently, once", async () => {
		await oldBackfillDone();
		const patron = await makePlayer();
		await pay(patron, 8000);
		const backer = await makePlayer();
		await gift(backer, 3000);

		// Before the donor backfill the per-player sync leaves them alone.
		await syncRoleTitlesOf(patron.userId);
		expect(await keysOf(patron)).toEqual([]);

		const first = await runRoleTitleSync();
		expect(first).toMatchObject({ backfill: false, donorBackfill: true });
		expect(await donorLevelTitlesBackfilled()).toBe(true);
		expect(await keysOf(patron)).toEqual(["donor.3"]);
		expect(await keysOf(backer)).toEqual(["donor.2"]);
		const grant = await TitleGrantModel.findOne({ key: "donor.3" }).lean();
		expect(grant?.source).toBe("backfill");
		expect(await notices(patron)).toBe(0);
		expect(await notices(backer)).toBe(0);

		const second = await runRoleTitleSync();
		expect(second).toMatchObject({
			donorBackfill: false,
			granted: 0,
			revoked: 0,
		});
	});

	test("a new payment moves the level, with a notice", async () => {
		const donor = await makePlayer();
		await pay(donor, 100);
		await runRoleTitleSync();
		expect(await keysOf(donor)).toEqual(["donor.1"]);
		expect(await notices(donor)).toBe(0);

		await pay(donor, 2400);
		expect(await runRoleTitleSync()).toMatchObject({
			granted: 1,
			revoked: 1,
		});
		expect(await keysOf(donor)).toEqual(["donor.2"]);
		expect(await notices(donor)).toBe(1);

		// A refund removes the payment's row: the level goes back.
		await DonationModel.deleteMany({ amountCents: 2400 });
		await syncRoleTitlesOf(donor.userId);
		expect(await keysOf(donor)).toEqual(["donor.1"]);
	});

	test("a level staff set is the least a player has (#1431)", async () => {
		await runRoleTitleSync();
		const donor = await makePlayer();
		const byHand = { role: "donor" as const, userId: donor.userId };
		await RoleLevelModel.create({
			...byHand,
			level: 2,
			reason: "Hosted a server",
			setAt: new Date(),
			setBy: donor.userId,
		});
		await syncRoleTitlesOf(donor.userId);
		expect(await keysOf(donor)).toEqual(["donor.2"]);
		expect((await donorLevelOf(donor.id))?.name).toBe("Backer");

		await pay(donor, 8000);
		await syncRoleTitlesOf(donor.userId);
		expect(await keysOf(donor)).toEqual(["donor.3"]);
		await RoleLevelModel.deleteOne(byHand);
		expect((await donorLevelOf(donor.id))?.name).toBe("Patron");
	});
});
