// Medals as items (#769): a medal's store item is made once, a sync gives
// one copy per earned medal and is idempotent (also when two run at once),
// and no gateway path lets a medal copy leave its owner.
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

const { InventoryItemModel, MedalGrantModel, mongoose, StoreItemModel } =
	await import("@hype/db");
const { withTransaction } = await import("@hype/db/lib/tx");
await import("../../services");
const { MEDAL_ITEM_TYPE, medalItemDef } = await import(
	"@hype/contracts/medal-items"
);
const { handOver, moveToMarket } = await import("../inventory/item-gateway");
const { holdFromInventory } = await import("../inventory/item-gateway-hold");
const { assertMarketable, giftBlockReason } = await import(
	"../market/tradable"
);
const { tradeInventory } = await import("../market/trade-partner");
const { ensureMedalDefinition, refreshMedalItems, syncMedalItems } =
	await import("./items");
const { MEDAL_LOCKED_MESSAGE, staysWithOwner } = await import("./locked");
const { alignMedalRarities } = await import("./rarity");
const { makePlayer } = await import("../titles/testing");

// Every player has career level 1 or more, so every player earns this one.
const FIRST = "career-0-1";

beforeAll(async () => {
	await resetTestDatabase();
}, 120_000);

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
});

const copiesOf = (userId: InstanceType<typeof mongoose.Types.ObjectId>) =>
	InventoryItemModel.find({ userId }).lean<
		{ _id: InstanceType<typeof mongoose.Types.ObjectId>; itemId: unknown }[]
	>();

describe("ensureMedalDefinition", () => {
	test("makes a free medal item that cannot be traded, once", async () => {
		const def = medalItemDef(FIRST);
		if (!def) {
			throw new Error("no first medal");
		}
		const made = await ensureMedalDefinition(def);
		expect(made.created).toBe(true);
		const item = await StoreItemModel.findById(made._id).lean();
		expect(item).toMatchObject({
			function: `medal:${FIRST}`,
			image: `art/medals/${FIRST}.webp`,
			isGiftable: false,
			isMarketable: false,
			isTradable: false,
			medalKey: FIRST,
			name: "Civilian I",
			price: 0,
			quality: "Uncommon",
			type: MEDAL_ITEM_TYPE,
		});
		const again = await ensureMedalDefinition(def);
		expect(String(again._id)).toBe(String(made._id));
		expect(await StoreItemModel.countDocuments({ medalKey: FIRST })).toBe(1);
	});
});

describe("syncMedalItems", () => {
	test("gives one copy per earned medal, and nothing the second time", async () => {
		const player = await makePlayer();
		const first = await syncMedalItems(player.userId);
		expect(first.player).toBe(true);
		expect(first.earned).toBeGreaterThanOrEqual(1);
		expect(first.granted).toBe(first.earned);
		expect(first.held).toBe(0);
		const grant = await MedalGrantModel.findOne({
			medal: FIRST,
			userId: player.userId,
		}).lean();
		expect(grant?.serial).toBeGreaterThan(0);
		expect(await copiesOf(player.userId)).toHaveLength(first.earned);

		const second = await syncMedalItems(player.userId);
		expect(second).toMatchObject({
			created: 0,
			earned: first.earned,
			granted: 0,
			held: first.earned,
		});
		expect(await copiesOf(player.userId)).toHaveLength(first.earned);
	});

	test("two syncs at once still give one copy each", async () => {
		const player = await makePlayer();
		const [a, b] = await Promise.all([
			syncMedalItems(player.userId),
			syncMedalItems(player.userId),
		]);
		expect(a.granted + b.granted).toBe(a.earned);
		expect(await copiesOf(player.userId)).toHaveLength(a.earned);
		expect(
			await MedalGrantModel.countDocuments({ userId: player.userId })
		).toBe(a.earned);
	});

	test("an account without a profile has nothing to sync", async () => {
		const result = await syncMedalItems(new mongoose.Types.ObjectId());
		expect(result).toMatchObject({ earned: 0, granted: 0, player: false });
	});

	test("the read hook syncs once and then waits its turn", async () => {
		const player = await makePlayer();
		const wait = { now: 1_000_000, waitMs: 60_000 };
		await refreshMedalItems(player.userId, wait);
		const after = (await copiesOf(player.userId)).length;
		expect(after).toBeGreaterThanOrEqual(1);
		await MedalGrantModel.deleteMany({ userId: player.userId });
		await refreshMedalItems(player.userId, { ...wait, now: 1_060_000 });
		expect(
			await MedalGrantModel.countDocuments({ userId: player.userId })
		).toBe(0);
	});
});

describe("alignMedalRarities", () => {
	test("changes the rarity in place: same copies, serials and grants", async () => {
		const player = await makePlayer();
		await syncMedalItems(player.userId);
		// As the medals were before #1478.
		await StoreItemModel.updateMany(
			{ type: MEDAL_ITEM_TYPE },
			{ $set: { quality: "Common" } }
		);
		await StoreItemModel.create({
			name: "Hat",
			price: 100,
			quality: "Common",
			type: "Cosmetic",
		});
		const held = () =>
			Promise.all([
				InventoryItemModel.find({}).sort({ _id: 1 }).lean(),
				MedalGrantModel.find({}).sort({ _id: 1 }).lean(),
			]);
		const before = await held();
		const medals = await StoreItemModel.countDocuments({
			type: MEDAL_ITEM_TYPE,
		});
		expect(medals).toBeGreaterThanOrEqual(1);

		expect(await alignMedalRarities()).toEqual({ updated: medals });
		expect(await held()).toEqual(before);
		const items = await StoreItemModel.find({ type: MEDAL_ITEM_TYPE }).lean();
		for (const item of items) {
			expect(item.quality as string | undefined).toBe(
				medalItemDef(item.medalKey ?? "")?.quality
			);
		}
		const hat = await StoreItemModel.findOne({ name: "Hat" }).lean();
		expect(hat?.quality).toBe("Common");

		expect(await alignMedalRarities()).toEqual({ updated: 0 });
		expect((await syncMedalItems(player.userId)).granted).toBe(0);
	});
});

describe("a medal stays with its owner", () => {
	const refId = () => new mongoose.Types.ObjectId();

	test("the gateway refuses to trade, list or stake it", async () => {
		const owner = await makePlayer();
		const other = await makePlayer();
		await syncMedalItems(owner.userId);
		const [copy] = await copiesOf(owner.userId);
		if (!copy) {
			throw new Error("no medal copy");
		}
		const locked = { code: "MEDAL_LOCKED" };
		await expect(
			withTransaction((session) =>
				handOver(
					copy._id,
					owner.userId,
					{ steamId: other.steamId, userId: other.userId },
					{ event: "traded", ref: { id: refId(), type: "TradeOffer" } },
					session
				)
			)
		).rejects.toMatchObject(locked);
		await expect(
			withTransaction((session) =>
				moveToMarket(
					{ _id: copy._id, userId: owner.userId },
					{ id: refId(), price: 100 },
					session
				)
			)
		).rejects.toMatchObject(locked);
		await expect(
			withTransaction((session) =>
				holdFromInventory(
					String(owner.userId),
					[String(copy._id)],
					{ refId: refId(), refType: "Coinflip" },
					session
				)
			)
		).rejects.toMatchObject(locked);
		const still = await InventoryItemModel.findById(copy._id).lean();
		expect(String(still?.userId)).toBe(String(owner.userId));
	});

	test("the lists of items to trade or sell leave it out", async () => {
		const owner = await makePlayer();
		await syncMedalItems(owner.userId);
		expect((await copiesOf(owner.userId)).length).toBeGreaterThan(0);
		expect(await tradeInventory(owner.userId)).toEqual([]);
		expect(staysWithOwner({ type: MEDAL_ITEM_TYPE })).toBe(true);
		expect(staysWithOwner({ legacyId: null, type: "Hat" })).toBe(false);
	});

	test("the market and gift rules refuse it by type", () => {
		expect(() => assertMarketable({ type: MEDAL_ITEM_TYPE })).toThrow(
			MEDAL_LOCKED_MESSAGE
		);
		expect(giftBlockReason({ type: MEDAL_ITEM_TYPE })).toBe(
			MEDAL_LOCKED_MESSAGE
		);
		expect(giftBlockReason({ function: "Chest", type: "Hat" })).toBeNull();
	});
});
