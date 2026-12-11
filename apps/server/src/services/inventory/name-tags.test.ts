// The name tag slot after the name (slot 60) next to the front tag (slot 3):
// the equip move between the two slots, the tags every surface reads
// (`loadNameTags`), and the author shapes that carry them. Runs against the
// shared test database (src/testing/db.ts).
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/inventory/name-tags.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import { NAME_TAG_SLOT } from "@hype/contracts/name-tags";
import {
	GameLoadoutRollModel,
	InventoryItemModel,
	LoadoutSlotModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
	UserModel,
} from "@hype/db";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
	SERVER_TEST_SCOPE,
	testDatabaseName,
} from "../../testing/db";
import { loadAuthors as loadChatAuthors } from "../chat/authors";
import { searchUsers } from "../core/search";
import { loadUserCards } from "../core/user-cards";
import { loadAuthors as loadForumAuthors } from "../forum/authors";
import { loadAuthors as loadSocialAuthors } from "../social/authors";
import { getProfileView } from "../social/profiles";
import { clearCache } from "../stats/cache";
import type { Owner } from "./items";
import { sellItem } from "./items";
import { equipItem, randomizeSlot } from "./loadout";
import { loadNameTags } from "./name-tags";
import { grantItems } from "./testing";

const { back: BACK, front: FRONT } = NAME_TAG_SLOT;

let owner: Owner & { userId: mongoose.Types.ObjectId };
let seq = 0;

async function tagItem(name: string, fn = "", type = "Name Tag") {
	seq += 1;
	return await StoreItemModel.create({
		function: fn,
		legacyId: 90_000 + seq,
		name,
		price: 1000,
		quality: "Rare",
		type,
	});
}

async function owned(name: string, fn = "") {
	const item = await tagItem(name, fn);
	const [inventoryId] = await grantItems(owner, item._id);
	return { inventoryId: String(inventoryId), item };
}

const tagsOf = async (preset?: number) =>
	(await loadNameTags([{ preset, userId: owner.userId }])).get(
		String(owner.userId)
	);

beforeAll(async () => {
	if (mongoose.connection.readyState !== 1) {
		await mongoose.connect(SERVER_TEST_DB_URL);
	}
	if (mongoose.connection.name !== testDatabaseName(SERVER_TEST_SCOPE)) {
		throw new Error(`Refusing to run against ${mongoose.connection.name}`);
	}
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	await Promise.all([
		StoreItemModel.deleteMany({}),
		InventoryItemModel.deleteMany({}),
		LoadoutSlotModel.deleteMany({}),
		GameLoadoutRollModel.deleteMany({}),
		ProfileModel.deleteMany({}),
		UserModel.deleteMany({}),
	]);
	clearCache("social:profile:");
	seq += 1;
	const steamId = `7656119${String(8_100_000_000 + seq).padStart(10, "0")}`;
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name: "Kettle Drum",
		steamId,
	});
	const userId = user._id as mongoose.Types.ObjectId;
	owner = { steamId, userId };
	await ProfileModel.create({ name: "Kettle Drum", steamId, userId });
});

describe("equip", () => {
	test("a tag picked for the other slot moves there, in that preset only", async () => {
		const sir = await owned("Name Tag: Sir", "e7b53b");
		await equipItem(owner, sir.inventoryId, 0, FRONT);
		await equipItem(owner, sir.inventoryId, 1, FRONT);
		const moved = await equipItem(owner, sir.inventoryId, 0, BACK);
		expect(moved.movedFrom).toBe(FRONT);
		const rows = await LoadoutSlotModel.find({ userId: owner.userId }).lean();
		expect(rows.map((r) => [r.preset, r.slot]).sort()).toEqual([
			[0, BACK],
			[1, FRONT],
		]);
		expect(await tagsOf(0)).toEqual({
			back: { color: "e7b53b", text: "Sir" },
			front: null,
		});
	});

	test("two different tags fill both slots; other slots never move anything", async () => {
		const sir = await owned("Name Tag: Sir");
		const dust = await owned("Name Tag: *of Dustbowl", "cf7336");
		expect((await equipItem(owner, sir.inventoryId, 0, FRONT)).movedFrom).toBe(
			null
		);
		expect(
			(await equipItem(owner, dust.inventoryId, 0, BACK)).movedFrom
		).toBeNull();
		// A passive name tag slot is not one of the two: no move.
		expect((await equipItem(owner, sir.inventoryId, 0, 44)).movedFrom).toBe(
			null
		);
		expect(await LoadoutSlotModel.countDocuments({ preset: 0 })).toBe(3);
		expect(await tagsOf(0)).toEqual({
			back: { color: "cf7336", text: "of Dustbowl" },
			front: { color: "", text: "Sir" },
		});
	});

	test("only a name tag fits the slot after the name", async () => {
		const dye = await tagItem("Red Dye", "ff0000", "Chat Dye");
		const [id] = await grantItems(owner, dye._id);
		await expect(equipItem(owner, String(id), 0, BACK)).rejects.toThrow();
	});
});

describe("loadNameTags", () => {
	test("reads the active preset, and nothing for a player without tags", async () => {
		const sir = await owned("Name Tag: Sir");
		await equipItem(owner, sir.inventoryId, 2, BACK);
		expect(await tagsOf(0)).toBeUndefined();
		expect((await tagsOf(2))?.back?.text).toBe("Sir");
		// A preset out of range reads preset 0.
		expect(await tagsOf(99)).toBeUndefined();
	});

	test("a tag shows only while the player owns it and it is a name tag", async () => {
		const sir = await owned("Name Tag: Sir");
		await equipItem(owner, sir.inventoryId, 0, BACK);
		await sellItem(owner, sir.inventoryId);
		expect(await tagsOf(0)).toBeUndefined();
		// A row written around the rules (legacy data): an owned item that is
		// not a name tag never shows as one.
		const trail = await tagItem("Fire", "", "Trail");
		await grantItems(owner, trail._id);
		await LoadoutSlotModel.create({
			itemId: trail._id,
			preset: 0,
			slot: FRONT,
			steamId: owner.steamId,
			userId: owner.userId,
		});
		expect(await tagsOf(0)).toBeUndefined();
	});

	test("a random slot shows its last roll while that copy is a favourite", async () => {
		const sir = await owned("Name Tag: Sir");
		await randomizeSlot(owner, 0, FRONT);
		expect(await tagsOf(0)).toBeUndefined();
		const roll = {
			inventoryId: new mongoose.Types.ObjectId(sir.inventoryId),
			slot: "0:nametag",
			steamId: owner.steamId,
			userId: owner.userId,
		};
		await GameLoadoutRollModel.create(roll);
		expect(await tagsOf(0)).toBeUndefined();
		await InventoryItemModel.updateOne(
			{ _id: roll.inventoryId },
			{ $set: { favourite: true } }
		);
		expect((await tagsOf(0))?.front?.text).toBe("Sir");
	});

	test("the same tag never shows twice: the rolled side gives way", async () => {
		const sir = await owned("Name Tag: Sir");
		await InventoryItemModel.updateMany({}, { $set: { favourite: true } });
		await equipItem(owner, sir.inventoryId, 0, BACK);
		await randomizeSlot(owner, 0, FRONT);
		await GameLoadoutRollModel.create({
			inventoryId: new mongoose.Types.ObjectId(sir.inventoryId),
			slot: "0:nametag",
			steamId: owner.steamId,
			userId: owner.userId,
		});
		expect(await tagsOf(0)).toEqual({
			back: { color: "", text: "Sir" },
			front: null,
		});
	});

	test("one batched read for many players", async () => {
		const sir = await owned("Name Tag: Sir");
		await equipItem(owner, sir.inventoryId, 0, FRONT);
		const stranger = new mongoose.Types.ObjectId();
		const tags = await loadNameTags([
			{ userId: owner.userId },
			{ userId: stranger },
			{ userId: "not-an-id" },
		]);
		expect([...tags.keys()]).toEqual([String(owner.userId)]);
	});
});

describe("every author shape carries the tags", () => {
	const SIR = { color: "e7b53b", text: "Sir" };
	const DUST = { color: "cf7336", text: "of Dustbowl" };

	beforeEach(async () => {
		const sir = await owned("Name Tag: Sir", "e7b53b");
		const dust = await owned("Name Tag: *of Dustbowl", "cf7336");
		await equipItem(owner, sir.inventoryId, 0, FRONT);
		await equipItem(owner, dust.inventoryId, 0, BACK);
	});

	test("user cards, by user id and by SteamID", async () => {
		const byUser = await loadUserCards([owner.userId]);
		expect(byUser.get(String(owner.userId))?.tags).toEqual({
			back: DUST,
			front: SIR,
		});
		const bySteam = await loadUserCards([owner.steamId], { by: "steamId" });
		expect(bySteam.get(owner.steamId)?.tags?.back).toEqual(DUST);
	});

	test("chat, forum and social authors", async () => {
		const chat = await loadChatAuthors([owner.steamId]);
		expect(chat.get(owner.steamId)?.tags?.back).toEqual(DUST);
		const forum = await loadForumAuthors([owner.userId]);
		expect(forum.get(String(owner.userId))?.tags?.front).toEqual(SIR);
		const social = await loadSocialAuthors([owner.userId]);
		expect(social.get(String(owner.userId))?.tags?.back).toEqual(DUST);
	});

	test("player search and the profile header", async () => {
		await ProfileModel.createIndexes();
		const [hit] = await searchUsers("Kettle", 5);
		expect(hit?.tags).toEqual({ back: DUST, front: SIR });
		const view = await getProfileView(owner.steamId, null);
		expect(view.user.tags).toEqual({ back: DUST, front: SIR });
	});

	test("the tags follow the active preset", async () => {
		await ProfileModel.updateOne(
			{ userId: owner.userId },
			{ $set: { "gameSettings.loadoutPreset": 1 } }
		);
		const cards = await loadUserCards([owner.userId]);
		expect(cards.get(String(owner.userId))?.tags).toBeNull();
	});
});
