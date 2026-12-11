// Text item types (owner seq 2119 and 2286) and the live item counter:
// equip checks, a player's own text on a blank item (with the abuse cases),
// the function the game receives, and item numbers. Runs against the shared
// test replica set (src/testing/db.ts).
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { ITEM_EFFECT_SLOTS } from "@hype/contracts/item-effects";
import {
	BankItemModel,
	InventoryItemModel,
	ItemCounterModel,
	ItemHistoryModel,
	ItemTextModel,
	LoadoutSlotModel,
	MarketListingModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { LOADOUT_SLOTS as GAME_SLOTS } from "@hype/game-contract";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";
import { loadLoadoutSection } from "../game/items/sections";
import { LOADOUT_SLOTS } from "./catalog";
import { InventoryError } from "./errors";
import {
	itemCounterBaseline,
	readItemCount,
	resetItemCounterCache,
} from "./item-counter";
import { reserveSerials } from "./item-history";
import { clearItemText, getItemText, setItemText } from "./item-text";
import type { Owner } from "./items";
import { equipItem } from "./loadout";
import { grantItems } from "./testing";

const oid = () => new mongoose.Types.ObjectId();
let owner: Owner & { userId: mongoose.Types.ObjectId };
let other: Owner & { userId: mongoose.Types.ObjectId };
let n = 0;

async function makeItem(type: string, fn: string) {
	n += 1;
	const [doc] = await StoreItemModel.create([
		{ function: fn, name: `${type} ${n}`, quality: "Common", type },
	]);
	if (!doc) {
		throw new Error("create failed");
	}
	return doc;
}

async function give(o: Owner, type: string, fn: string) {
	const item = await makeItem(type, fn);
	const [id] = await grantItems(o, item._id, 1);
	if (!id) {
		throw new Error("grant failed");
	}
	return { inventoryId: String(id), item };
}

const slotOf = (key: string) => {
	const s = ITEM_EFFECT_SLOTS.find((x) => x.key === key);
	if (!s) {
		throw new Error(key);
	}
	return s.slot;
};

async function rejects(p: Promise<unknown>, code: string) {
	const error = await p.then(
		() => null,
		(e: unknown) => e
	);
	expect(error).toBeInstanceOf(InventoryError);
	expect((error as InventoryError).code).toBe(code);
}

async function gameSlots(o: Owner & { userId: mongoose.Types.ObjectId }) {
	const section = await loadLoadoutSection({
		profile: { gameSettings: { loadoutPreset: 0 } } as never,
		steamId: o.steamId,
		userId: o.userId,
	});
	return section.slots;
}

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await Promise.all(
		[
			StoreItemModel,
			InventoryItemModel,
			BankItemModel,
			LoadoutSlotModel,
			ItemTextModel,
			ItemCounterModel,
			ItemHistoryModel,
			MarketListingModel,
			ProfileModel,
		].map((m) => m.createCollection().then(() => m.syncIndexes()))
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	await Promise.all(
		[
			StoreItemModel,
			InventoryItemModel,
			BankItemModel,
			LoadoutSlotModel,
			ItemTextModel,
			ItemCounterModel,
			ItemHistoryModel,
			MarketListingModel,
		].map((m) => m.collection.deleteMany({}))
	);
	resetItemCounterCache();
	owner = { steamId: "76561198000000001", userId: oid() };
	other = { steamId: "76561198000000002", userId: oid() };
});

describe("slots", () => {
	test("the website and the game contract list the same text slots", () => {
		for (const s of ITEM_EFFECT_SLOTS) {
			expect(GAME_SLOTS[s.key]?.id).toBe(s.slot);
			expect(GAME_SLOTS[s.key]?.category).toBe(s.spec.type);
			const site = LOADOUT_SLOTS.find((d) => d.slot === s.slot);
			expect(site?.category).toBe(s.spec.type);
		}
		const ids = LOADOUT_SLOTS.map((d) => d.slot);
		expect(new Set(ids).size).toBe(ids.length);
	});
});

describe("equip", () => {
	test("a valid text item equips into its own slot only", async () => {
		const { inventoryId } = await give(owner, "Hud Title", "#FFD700|Night Owl");
		const res = await equipItem(owner, inventoryId, 0, slotOf("hudtitle"));
		expect(res.item.type).toBe("Hud Title");
		await rejects(
			equipItem(owner, inventoryId, 0, slotOf("deadtag")),
			"WRONG_SLOT"
		);
	});

	test("Join Team Message does not fit the Join Message slot", async () => {
		const { inventoryId } = await give(
			owner,
			"Join Team Message",
			"#FFFFFF|{name} sided with {team}"
		);
		await rejects(
			equipItem(owner, inventoryId, 0, slotOf("joinmessage")),
			"WRONG_SLOT"
		);
		await equipItem(owner, inventoryId, 0, slotOf("jointeammessage"));
	});

	test("an item whose stored text breaks the rules cannot be equipped", async () => {
		for (const fn of [
			"#FFFFFF|Admin",
			"#123456|Fine",
			"Fine",
			"#FFFFFF|<b>x</b>",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one case after the other, each checked on its own
			const { inventoryId } = await give(owner, "Hud Title", fn);
			await rejects(
				equipItem(owner, inventoryId, 0, slotOf("hudtitle")),
				"INVALID_ITEM_TEXT"
			);
		}
	});

	test("a copy of another player cannot be equipped", async () => {
		const { inventoryId } = await give(other, "Dead Tag", "#FF4040|*GHOST*");
		await rejects(
			equipItem(owner, inventoryId, 0, slotOf("deadtag")),
			"ITEM_NOT_FOUND"
		);
	});

	test("chat bubbles fill the eight quick slots", async () => {
		for (let i = 1; i <= 8; i += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one case after the other, each checked on its own
			const { inventoryId } = await give(owner, "Chat Bubble", `|Phrase ${i}`);
			await equipItem(owner, inventoryId, 0, slotOf(`chatbubble${i}`));
		}
		const slots = await gameSlots(owner);
		expect(slots.chatbubble8?.function).toBe("#FFFFFF|Phrase 8");
	});
});

describe("own text of a blank item", () => {
	test("set, read, show in game, clear", async () => {
		const { inventoryId } = await give(owner, "Hud Title", "#4BDEFF|");
		expect((await getItemText(owner, inventoryId)).editable).toBe(true);
		await equipItem(owner, inventoryId, 0, slotOf("hudtitle"));
		// Blank and no text yet: the game shows nothing.
		expect((await gameSlots(owner)).hudtitle?.function).toBe("");
		const view = await setItemText(owner, inventoryId, "  Night Owl ");
		expect(view).toMatchObject({
			function: "#4BDEFF|Night Owl",
			text: "Night Owl",
		});
		expect((await gameSlots(owner)).hudtitle?.function).toBe(
			"#4BDEFF|Night Owl"
		);
		await clearItemText(owner, inventoryId);
		expect((await gameSlots(owner)).hudtitle?.function).toBe("");
	});

	test("one text per player per item, the other owner's text is their own", async () => {
		const item = await makeItem("Dead Tag", "#FFFFFF|");
		const [mine] = await grantItems(owner, item._id, 2);
		const [theirs] = await grantItems(other, item._id, 1);
		await setItemText(owner, String(mine), "*GHOST*");
		await setItemText(owner, String(mine), "*BOO*");
		await setItemText(other, String(theirs), "*ZZZ*");
		expect(await ItemTextModel.countDocuments({ userId: owner.userId })).toBe(
			1
		);
		expect((await getItemText(owner, String(mine))).text).toBe("*BOO*");
		expect((await getItemText(other, String(theirs))).text).toBe("*ZZZ*");
	});

	test("abuse: staff imitation, markup, control characters, length", async () => {
		const { inventoryId } = await give(owner, "Spectator Tag", "#FFFFFF|");
		for (const text of [
			"Admin",
			"4dm1n",
			"A d m i n",
			"[SM]",
			"Console",
			"{red}x",
			"x\u0001",
			"x‮y",
			"discord.gg/x",
			"x".repeat(11),
			"",
			"   ",
		]) {
			// biome-ignore lint/performance/noAwaitInLoops: one case after the other, each checked on its own
			await rejects(setItemText(owner, inventoryId, text), "INVALID_TEXT");
		}
		expect(await ItemTextModel.countDocuments({})).toBe(0);
	});

	test("abuse: a template must name the player, team only where allowed", async () => {
		const join = await give(owner, "Join Message", "#FFFFFF|");
		await rejects(
			setItemText(owner, join.inventoryId, "Hello all"),
			"INVALID_TEXT"
		);
		await rejects(
			setItemText(owner, join.inventoryId, "{name} joined {team}"),
			"INVALID_TEXT"
		);
		await setItemText(owner, join.inventoryId, "{name} rolled in");
		const team = await give(owner, "Join Team Message", "#FFFFFF|");
		await setItemText(owner, team.inventoryId, "{name} sided with {team}");
	});

	test("abuse: not on a fixed item, a divider, a bubble or someone else's copy", async () => {
		const fixed = await give(owner, "Hud Title", "#FFFFFF|Fixed");
		await rejects(setItemText(owner, fixed.inventoryId, "Mine"), "NOT_BLANK");
		const divider = await give(owner, "Prefix Divider", "#FFFFFF|»");
		await rejects(setItemText(owner, divider.inventoryId, "»"), "NOT_BLANK");
		const bubble = await give(owner, "Chat Bubble", "#FFFFFF|gg");
		await rejects(setItemText(owner, bubble.inventoryId, "lol"), "NOT_BLANK");
		const hat = await give(owner, "Hat", "");
		await rejects(
			setItemText(owner, hat.inventoryId, "Mine"),
			"NOT_A_TEXT_ITEM"
		);
		const theirs = await give(other, "Hud Title", "#FFFFFF|");
		await rejects(
			setItemText(owner, theirs.inventoryId, "Mine"),
			"ITEM_NOT_FOUND"
		);
		await rejects(getItemText(owner, theirs.inventoryId), "ITEM_NOT_FOUND");
		expect(await ItemTextModel.countDocuments({})).toBe(0);
	});

	test("a stored text that a later rule refuses is not sent to the game", async () => {
		const { inventoryId, item } = await give(owner, "Hud Title", "#FFFFFF|");
		await equipItem(owner, inventoryId, 0, slotOf("hudtitle"));
		await ItemTextModel.create({
			itemId: item._id,
			text: "Admin",
			userId: owner.userId,
		});
		expect((await gameSlots(owner)).hudtitle?.function).toBe("");
	});
});

describe("item counter", () => {
	test("grants take serials; the counter starts at the legacy baseline", async () => {
		const item = await makeItem("Hat", "");
		await InventoryItemModel.create({
			itemId: item._id,
			legacyId: 5000,
			quantity: 1,
			steamId: owner.steamId,
			userId: owner.userId,
		});
		expect(await itemCounterBaseline()).toBe(5000);
		await grantItems(owner, item._id, 3);
		const count = await readItemCount();
		expect(count.latestId).toBe(5003);
		expect(count.total).toBe(4);
	});

	test("concurrent reservations never share a number", async () => {
		await reserveSerials(1);
		const batches = await Promise.all(
			Array.from({ length: 20 }, () => reserveSerials(5))
		);
		const all = batches.flat();
		expect(new Set(all).size).toBe(100);
		expect(Math.max(...all)).toBe((await readItemCount()).latestId);
	});

	test("no count takes no number", async () => {
		expect(await reserveSerials(0)).toEqual([]);
	});

	test("banked and listed copies count as existing", async () => {
		const before = (await readItemCount()).total;
		const item = await makeItem("Hat", "");
		await BankItemModel.collection.insertOne({
			deleted: false,
			itemId: item._id,
			userId: owner.userId,
		});
		await BankItemModel.collection.insertOne({
			deleted: true,
			itemId: item._id,
			userId: owner.userId,
		});
		await MarketListingModel.collection.insertOne({
			itemId: item._id,
			status: "active",
		});
		await MarketListingModel.collection.insertOne({
			itemId: item._id,
			status: "sold",
		});
		expect((await readItemCount()).total).toBe(before + 2);
	});
});
