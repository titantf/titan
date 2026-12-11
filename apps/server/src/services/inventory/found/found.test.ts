// The found-items inbox: one writer, one exactly-once claim across the
// website and the game, own entries only, oldest first and capped, derived
// awards announced once, and the inventory grant sites that write entries.
// Runs against the local replica set (src/testing/db.ts).
import {
	afterAll,
	afterEach,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { FOUND_LIST_LIMIT } from "@hype/contracts/found";
import {
	BankItemModel,
	FoundEntryModel,
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	ServerLogModel,
	StoreItemModel,
} from "@hype/db";
import { FOUND_CLAIM_MAX } from "@hype/game-contract";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../../testing/db";
import { openChest } from "../chests";
import { awardHeldItems, holdItems } from "../holds";
import type { Owner } from "../items";
import { grantItems } from "../testing";
import { grantTitanium } from "../titanium";
import {
	claimFound,
	claimFoundForGame,
	listFound,
	markFoundSeen,
	recordFound,
	registerDerivedAwardCheck,
	unregisterDerivedAwardCheck,
} from ".";

let owner: Owner;
let other: Owner;
let seq = 0;

async function makeItem(fields: Record<string, unknown> = {}) {
	seq += 1;
	const [doc] = await StoreItemModel.create([
		{ name: `Item ${seq}`, quality: "Rare", type: "Miscellaneous", ...fields },
	]);
	if (!doc) {
		throw new Error("create failed");
	}
	return doc;
}

/** `n` unseen gifts for `to`, one inventory row each, created a second apart. */
async function unseen(to: Owner, n: number) {
	const item = await makeItem();
	const ids = await grantItems(to, item._id, n);
	const start = Date.UTC(2026, 0, 1);
	for (const [i, id] of ids.entries()) {
		// biome-ignore lint/performance/noAwaitInLoops: distinct createdAt per entry
		await recordFound(
			{
				from: { name: "Gifter" },
				method: "gift",
				recipients: [
					{ ...to, refs: [{ id: String(id), itemId: item._id, kind: "item" }] },
				],
			},
			undefined,
			new Date(start + i * 1000)
		);
	}
	return { ids: ids.map(String), item };
}

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await Promise.all(
		[
			StoreItemModel,
			InventoryItemModel,
			BankItemModel,
			LoadoutSlotModel,
			ProfileModel,
			ServerLogModel,
			NotificationModel,
			FoundEntryModel,
		].map((m) => m.createCollection().then(() => m.syncIndexes()))
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		StoreItemModel.deleteMany({}),
		InventoryItemModel.deleteMany({}),
		BankItemModel.deleteMany({}),
		LoadoutSlotModel.deleteMany({}),
		ProfileModel.deleteMany({}),
		ServerLogModel.deleteMany({}),
		NotificationModel.deleteMany({}),
		FoundEntryModel.deleteMany({}),
	]);
	owner = {
		steamId: "76561197960265729",
		userId: new mongoose.Types.ObjectId(),
	};
	other = {
		steamId: "76561197960265731",
		userId: new mongoose.Types.ObjectId(),
	};
	await ProfileModel.create([
		{ name: "Owner", steamId: owner.steamId, userId: owner.userId },
		{ name: "Other", steamId: other.steamId, userId: other.userId },
	]);
});

describe("recordFound", () => {
	test("one items notification per recipient, none for seen batches, no duplicate entries", async () => {
		const item = await makeItem({ name: "Crown" });
		const ids = await grantItems(owner, item._id, 2);
		const refs = ids.map((id) => ({
			id: String(id),
			itemId: item._id,
			kind: "item" as const,
		}));
		const batch = {
			method: "reward" as const,
			recipients: [{ ...owner, refs }],
		};
		expect(await recordFound(batch)).toBe(2);
		// A retried write of the same grant makes nothing new.
		expect(await recordFound(batch)).toBe(0);
		expect(await FoundEntryModel.countDocuments()).toBe(2);
		const notes = await NotificationModel.find().lean();
		expect(notes).toHaveLength(1);
		expect(notes[0]).toMatchObject({
			category: "items",
			message: "Crown and 1 more",
			title: "You earned a reward!",
			type: "items.found",
		});
		const [seenId] = await grantItems(other, item._id, 1);
		await recordFound({
			method: "drop",
			recipients: [
				{
					...other,
					refs: [{ id: String(seenId), itemId: item._id, kind: "item" }],
				},
			],
			seenOn: "game",
		});
		expect(await NotificationModel.countDocuments()).toBe(1);
		const live = await FoundEntryModel.findOne({ userId: other.userId }).lean();
		expect(live?.seenOn).toBe("game");
		expect(live?.seenAt).toBeInstanceOf(Date);
		expect(await listFound(other)).toEqual([]);
	});

	test("a gift names the sender", async () => {
		await unseen(owner, 1);
		const note = await NotificationModel.findOne().lean();
		expect(note?.title).toBe("You received a gift!");
		expect(note?.message).toBe(`Gifter has sent you: Item ${seq}`);
	});
});

describe("claim", () => {
	test("web and game racing claim every entry exactly once", async () => {
		const { ids } = await unseen(owner, 12);
		const entries = await FoundEntryModel.find({}, { _id: 1 }).lean();
		const all = entries.map((e) => String(e._id));
		const [web, game] = await Promise.all([
			markFoundSeen(owner, all),
			claimFound(owner.userId, "game"),
		]);
		const gameIds = game.map((e) => String(e._id));
		expect(web.seen + gameIds.length).toBe(ids.length);
		expect(web.ids.filter((id) => gameIds.includes(id))).toEqual([]);
		expect(await FoundEntryModel.countDocuments({ seenAt: null })).toBe(0);
		// Nothing is ever returned twice.
		expect(await claimFound(owner.userId, "game")).toEqual([]);
		expect((await markFoundSeen(owner, all)).seen).toBe(0);
	});

	test("only the caller's own entries are marked seen", async () => {
		await unseen(other, 3);
		const theirs = (await FoundEntryModel.find({}, { _id: 1 }).lean()).map(
			(e) => String(e._id)
		);
		const res = await markFoundSeen(owner, theirs);
		expect(res).toEqual({ ids: [], seen: 0 });
		expect(await FoundEntryModel.countDocuments({ seenAt: null })).toBe(3);
		expect(await listFound(owner)).toEqual([]);
		expect(await listFound(other)).toHaveLength(3);
	});

	test("unseen entries are listed oldest first, at most the limit", async () => {
		await unseen(owner, FOUND_LIST_LIMIT + 5);
		const list = await listFound(owner);
		expect(list).toHaveLength(FOUND_LIST_LIMIT);
		const oldest = await FoundEntryModel.find({ userId: owner.userId })
			.sort({ createdAt: 1 })
			.limit(FOUND_LIST_LIMIT)
			.lean();
		expect(list.map((i) => i.id)).toEqual(oldest.map((e) => String(e._id)));
		expect(list[0]).toMatchObject({ from: "Gifter", method: "gift" });
		const game = await claimFoundForGame(owner);
		expect(game).toHaveLength(FOUND_LIST_LIMIT);
		expect(await listFound(owner)).toHaveLength(5);
	});

	test("the game claim limit matches the website list limit", () => {
		expect(FOUND_CLAIM_MAX).toBe(FOUND_LIST_LIMIT);
	});
});

describe("derived awards", () => {
	const KEY = "test-medal";
	let medal: Awaited<ReturnType<typeof makeItem>>;
	beforeEach(async () => {
		medal = await makeItem({ name: "Legacy Medal", quality: "Legendary" });
		registerDerivedAwardCheck({
			key: KEY,
			owned: async (who) =>
				String(who.userId) === String(owner.userId)
					? [{ id: String(medal._id), itemId: medal._id, kind: "item" }]
					: [],
		});
	});
	afterEach(() => unregisterDerivedAwardCheck(KEY));

	test("listed once, recorded and claimed by the website, never again", async () => {
		const list = await listFound(owner);
		expect(list).toHaveLength(1);
		expect(list[0]).toMatchObject({ method: "legacy", name: "Legacy Medal" });
		const id = list[0]?.id ?? "";
		expect(id.startsWith("derived:item:")).toBe(true);
		expect((await markFoundSeen(owner, [id])).seen).toBe(1);
		expect(await listFound(owner)).toEqual([]);
		expect(await claimFoundForGame(owner)).toEqual([]);
		const entry = await FoundEntryModel.findOne({ method: "legacy" }).lean();
		expect(entry).toMatchObject({ permanent: true, seenOn: "web" });
		// Derived awards never notify (the claim follows at once).
		expect(await NotificationModel.countDocuments()).toBe(0);
		expect(await listFound(other)).toEqual([]);
	});

	test("website and game at once: one entry, shown on one surface", async () => {
		const [web, game] = await Promise.allSettled([
			markFoundSeen(owner, [`derived:item:${String(medal._id)}`]),
			claimFoundForGame(owner),
		]);
		const webSeen = web.status === "fulfilled" ? web.value.seen : 0;
		const gameSeen = game.status === "fulfilled" ? game.value.length : 0;
		expect(webSeen + gameSeen).toBe(1);
		expect(await FoundEntryModel.countDocuments({ method: "legacy" })).toBe(1);
	});

	test("a derived id the player does not own is ignored", async () => {
		const res = await markFoundSeen(other, [
			`derived:item:${String(medal._id)}`,
		]);
		expect(res.seen).toBe(0);
		expect(await FoundEntryModel.countDocuments()).toBe(0);
	});
});

describe("grant sites", () => {
	test("a staff Titanium grant waits unseen with one items notification", async () => {
		const base = await makeItem({ name: "Crown", type: "Badge" });
		const staff = {
			name: "Mod",
			steamId: "76561197960265735",
			userId: new mongoose.Types.ObjectId(),
		};
		const res = await grantTitanium(staff, owner, base._id);
		const entry = await FoundEntryModel.findOne().lean();
		expect(entry).toMatchObject({ method: "staff", seenAt: null });
		expect(entry?.ref).toEqual({ id: res.inventoryId, kind: "item" });
		const note = await NotificationModel.findOne().lean();
		expect(note).toMatchObject({
			category: "items",
			type: "inventory.titanium",
		});
		// A variant keeps its base's name; the quality is shown beside it.
		expect((await listFound(owner))[0]).toMatchObject({
			name: "Crown",
			quality: "Titanium",
		});
	});

	test("a chest opened on the website is written seen there", async () => {
		await makeItem({ price: 500, quality: "Rare" });
		await makeItem({ price: 500, quality: "Epic" });
		const chest = await makeItem({ function: "Chest", price: 100 });
		const [id] = await grantItems(owner, chest._id, 1);
		const opened = await openChest(owner, String(id));
		const entry = await FoundEntryModel.findOne().lean();
		expect(entry).toMatchObject({ method: "crate", seenOn: "web" });
		expect(entry?.ref?.id).toBe(opened.inventoryId);
		expect(await NotificationModel.countDocuments()).toBe(0);
	});

	test("a won pot writes only the other players' stakes", async () => {
		const item = await makeItem({ price: 100 });
		const [mine] = await grantItems(owner, item._id, 1);
		const [theirs] = await grantItems(other, item._id, 1);
		const ref = { refId: new mongoose.Types.ObjectId(), refType: "Jackpot" };
		const session = await mongoose.startSession();
		try {
			await session.withTransaction(async () => {
				await holdItems(owner.userId, [String(mine)], ref, session);
				await holdItems(other.userId, [String(theirs)], ref, session);
				await awardHeldItems(ref, owner, session, {
					found: { method: "reward", silent: true },
				});
			});
		} finally {
			await session.endSession();
		}
		// The winner's own stake is back under its id; the won copy is a new row.
		const won = await InventoryItemModel.findOne({
			_id: { $ne: mine },
			userId: owner.userId,
		}).lean();
		expect(await InventoryItemModel.countDocuments()).toBe(2);
		const entries = await FoundEntryModel.find().lean();
		expect(entries).toHaveLength(1);
		expect(entries[0]?.ref).toEqual({
			id: String(won?._id),
			kind: "item",
		});
		expect(await NotificationModel.countDocuments()).toBe(0);
		expect(await listFound(owner)).toHaveLength(1);
	});
});
