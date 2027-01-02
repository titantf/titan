// What the game gets to show of the chests that opened by themselves, in the
// level-up panel (#7029) and in the line for the whole server (#7055), on a
// real database: the chest, its item, each once.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	setDefaultTimeout,
	test,
} from "bun:test";
import type { ItemDef } from "@hype/contracts/inventory";
import {
	GamePlayerPushModel,
	GamePresenceModel,
	GlobalLineModel,
	InventoryItemModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";
import { AutoOpenedNotice } from "@hype/game-contract";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
// The reward handlers, as in the running server.
await import("../game");
const { jobsOf, joins, makeEgg, openings, playerWith, turn } = await import(
	"../../testing/auto-open-fixtures"
);
const {
	expireClaim,
	makeChest,
	makeEmptyChest,
	makeItem,
	mustClaim,
	ownedOf,
	workOneGroup,
} = await import("../../testing/bulk-job-fixtures");
const { grantItems } = await import("../inventory/testing");
const { sweepArrivals } = await import("./auto");
const { addOpened, moreThanBest, openedItems, wholeName } = await import(
	"./auto-opened"
);
const { runBulkJobs } = await import("./worker");

setDefaultTimeout(120_000);

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	await resetTestDatabase();
});

beforeEach(async () => {
	await clearTestDatabase();
});

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

/** The notices about openings, in the shape the plugin reads. */
async function told(): Promise<AutoOpenedNotice[]> {
	const rows = await GamePlayerPushModel.find()
		.sort({ _id: 1 })
		.lean<{ notice: { data: Record<string, unknown> } }[]>();
	return rows
		.map(({ notice }) => notice.data)
		.filter((data) => data.opened)
		.map((data) => AutoOpenedNotice.parse(data));
}

/** The quality and name of every item the player has. */
async function itemsOf(userId: mongoose.Types.ObjectId) {
	const rows = await InventoryItemModel.find({ userId }).lean();
	const items = await StoreItemModel.find({
		_id: { $in: rows.map(({ itemId }) => itemId) },
	}).lean();
	return items.map(({ name, quality }) => ({ name, quality }));
}

describe("the level-up panel can say what was in the chest", () => {
	test("one chest: its name, the item and the rarity", async () => {
		const owner = await playerWith("autoOpenChests");
		await joins(owner);
		const chest = await makeChest();
		await grantItems(owner, chest._id);
		await runBulkJobs();
		const [notice, ...more] = await told();
		expect(more).toEqual([]);
		expect(notice?.opened).toMatchObject({
			count: 1,
			items: [{ from: chest.name, given: 1, qty: 1 }],
			kind: "chests",
			more: 0,
		});
		const [item] = notice?.opened.items ?? [];
		// "Shiny" or "Unusual" can stand before the name.
		expect(
			(await itemsOf(owner.userId)).some(
				({ name, quality }) =>
					item?.name.endsWith(name) && item.quality === quality
			)
		).toBe(true);
	});

	test("chests of several kinds: each has its own line", async () => {
		const owner = await playerWith("autoOpenChests");
		await joins(owner);
		const rare = await makeChest();
		await makeItem({ price: 900, quality: "Legendary" });
		const other = await makeEmptyChest("Legendary");
		await grantItems(owner, rare._id, 2);
		await grantItems(owner, other._id);
		await runBulkJobs();
		const [notice] = await told();
		expect(notice?.opened).toMatchObject({ count: 3, more: 2 });
		const chests = Object.fromEntries(
			notice?.opened.items.map(({ from, qty }) => [from, qty]) ?? []
		);
		expect(chests).toEqual({ [other.name]: 1, [rare.name]: 2 });
	});

	test("the best item comes first, and a bonus counts as an item", () => {
		const gain = (from: string, name: string, quality: string) => ({
			from,
			item: { itemId: name, name, price: 100, quality } as ItemDef,
		});
		const first = addOpened([], [gain("Rare Chest", "Hat", "Rare")]);
		const all = addOpened(first, [
			gain("Epic Chest", "Trail", "Epic"),
			gain("Rare Chest", "Cape", "Mythic"),
			{ ...gain("Rare Chest", "Set", "Common"), bonus: true },
		]);
		expect(openedItems(all)).toEqual([
			{ from: "Rare Chest", given: 3, name: "Cape", qty: 2, quality: "Mythic" },
			{ from: "Epic Chest", given: 1, name: "Trail", qty: 1, quality: "Epic" },
		]);
		expect(moreThanBest(all)).toBe(3);
	});

	test("the next chest on the same result tells only of itself", async () => {
		const owner = await playerWith("autoOpenChests");
		await joins(owner);
		const first = await makeChest();
		const second = await makeChest();
		await grantItems(owner, first._id, 2);
		await runBulkJobs();
		await grantItems(owner, second._id);
		await runBulkJobs();
		expect(await jobsOf(owner)).toMatchObject([{ done: 3 }]);
		expect(
			(await told()).map(({ opened }) =>
				opened.items.map(({ from, qty }) => [from, qty])
			)
		).toEqual([[[first.name, 2]], [[second.name, 1]]]);
	});

	test("a server restart in the middle: every chest once, told once", async () => {
		const owner = await playerWith("autoOpenChests");
		await joins(owner);
		const chest = await makeChest();
		const ids = await grantItems(owner, chest._id, 15);
		await sweepArrivals();
		await workOneGroup();
		await expireClaim(String((await mustClaim())._id));
		await Promise.all([runBulkJobs(), runBulkJobs()]);
		expect(await openings(ids)).toBe(15);
		expect((await told()).map(({ opened }) => opened)).toMatchObject([
			{ count: 15, items: [{ from: chest.name, qty: 15 }] },
		]);
	});

	test("a Pet Egg: the pet", async () => {
		const owner = await playerWith("autoHatchEggs");
		await joins(owner);
		await grantItems(owner, (await makeEgg())._id);
		await runBulkJobs();
		expect((await told()).map(({ opened }) => opened)).toMatchObject([
			{ count: 1, items: [{ from: "Pet Egg", qty: 1 }], kind: "eggs" },
		]);
	});
});

describe("the line for the whole server (#7055)", () => {
	const SONG =
		"Spawn Music: God Rest Ye Merry, Gentlemen (Titan Christmas Collection)";

	test("a name is never cut in the middle", () => {
		expect(wholeName(SONG)).toBe(SONG);
		expect(wholeName(`The Long Version of ${SONG}`)).toBe(
			"The Long Version of Spawn Music: God Rest Ye Merry, Gentlemen"
		);
		const noBrackets = "Hat ".repeat(30).trim();
		expect(wholeName(noBrackets)).toBe(noBrackets);
	});

	/** The servers a line to all servers about `steamId` skips. */
	const skips = async (steamId: string) =>
		(await GlobalLineModel.find({ steamId }).lean()).map(({ saidOn }) =>
			String(saidOn ?? "")
		);

	test("the line on all servers skips the server that printed it", async () => {
		const owner = await playerWith("autoOpenChests");
		await joins(owner);
		const here = await GamePresenceModel.findOne({
			steamId: owner.steamId,
		}).lean();
		await makeItem({ price: 900, quality: "Legendary" });
		const chest = await makeEmptyChest("Legendary");
		await grantItems(owner, chest._id);
		await runBulkJobs();
		expect(await told()).toHaveLength(1);
		expect(await skips(owner.steamId)).toEqual([String(here?.serverId)]);
	});

	test("a player who is not on a server: every server hears it", async () => {
		const owner = await playerWith("autoOpenChests");
		await makeItem({ price: 900, quality: "Legendary" });
		const chest = await makeEmptyChest("Legendary");
		await grantItems(owner, chest._id);
		await runBulkJobs();
		expect(await told()).toEqual([]);
		expect(await skips(owner.steamId)).toEqual([""]);
	});
});

describe("a chest that did not open", () => {
	const KEPT = "Your new chest did not open. It is in your inventory.";

	test("the setting went off in between: the player hears where it is", async () => {
		const owner = await playerWith("autoOpenChests");
		await joins(owner);
		const chest = await makeChest();
		await grantItems(owner, chest._id);
		await sweepArrivals();
		await turn(owner, "autoOpenChests", false);
		await runBulkJobs();
		expect(await ownedOf(owner.userId, [chest._id])).toBe(1);
		expect(await told()).toEqual([
			{ opened: { count: 0, items: [], kind: "chests", more: 0 }, text: KEPT },
		]);
	});

	test("a chest that is gone by then is not called closed", async () => {
		const owner = await playerWith("autoOpenChests");
		await joins(owner);
		const chest = await makeChest();
		const [id] = await grantItems(owner, chest._id);
		await sweepArrivals();
		await InventoryItemModel.deleteOne({ _id: id });
		await runBulkJobs();
		expect(await told()).toEqual([]);
	});
});
