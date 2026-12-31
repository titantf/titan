// Featured Items (#1430, #1613): any item the player has can be picked, a
// bounty head as its own copy; visitors get the picks in order, and what the
// player no longer has drops off. The order of the profile's sections too.
//   cd apps/server && bun test src/services/social/featured-items.test.ts
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { BOUNTY_HEAD_ITEM_TYPE } from "@hype/contracts/bounty-head-item";
import { FEATURED_ITEMS_MAX } from "@hype/contracts/featured-items";
import {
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
import { bountyHeadItemId } from "../bounty-heads/item";
import { featuredItemsSettings, saveFeaturedItems } from "./featured-items";
import { saveProfileSections } from "./profile-sections";
import { getProfileView, type ProfileView } from "./profiles";

let seq = 0;
async function makeUser(name: string) {
	seq += 1;
	const steamId = `7656119${String(8_100_000_000 + seq).padStart(10, "0")}`;
	const user = await UserModel.create({
		email: `${steamId}@steam.invalid`,
		name,
		steamId,
	});
	await ProfileModel.collection.insertOne({
		joinedAt: new Date(),
		name,
		steamId,
		userId: user._id,
	});
	return {
		id: String(user._id),
		objectId: user._id as mongoose.Types.ObjectId,
		steamId,
	};
}

const makeItem = async (name: string, quality: string, type = "Cosmetic") =>
	(await StoreItemModel.create({ name, quality, type }))._id;

const give = async (
	userId: mongoose.Types.ObjectId,
	itemId: mongoose.Types.ObjectId,
	extra: Record<string, unknown> = {}
) => {
	const { insertedId } = await InventoryItemModel.collection.insertOne({
		itemId,
		quantity: 1,
		userId,
		...extra,
	});
	return String(insertedId);
};

/** What somebody who is not signed in sees, or the player with this id. */
const visit = async (steamId: string, id?: string) =>
	(await getProfileView(
		steamId,
		id ? { id, name: "Viewer", role: "user" } : null
	)) as ProfileView;
const shownTo = async (steamId: string) =>
	(await visit(steamId)).featuredItems.map(({ name }) => name);

const failure = (run: Promise<unknown>) =>
	run.then(
		() => null,
		(error: { details?: unknown; status?: number }) => ({
			details: error.details,
			status: error.status,
		})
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
	if (mongoose.connection.name === testDatabaseName(SERVER_TEST_SCOPE)) {
		await clearTestDatabase();
	}
	await mongoose.disconnect();
});

describe("featured items", () => {
	test("any item can be picked, and a visitor sees the picks in order", async () => {
		const owner = await makeUser("Picker");
		const plain = await makeItem("Plain hat", "Common");
		const shiny = await makeItem("Shiny hat", "Mythic");
		await give(owner.objectId, plain);
		await give(owner.objectId, shiny);
		// Nothing picked: the automatic set, from Mythic up.
		expect(await shownTo(owner.steamId)).toEqual(["Shiny hat"]);

		const before = await featuredItemsSettings(owner.id);
		expect(before.items).toEqual([]);
		expect(before.choices.map(({ name }) => name)).toEqual([
			"Shiny hat",
			"Plain hat",
		]);
		expect(before.shown.map(({ name }) => name)).toEqual(["Shiny hat"]);

		const picks = [String(plain), String(shiny)];
		expect((await saveFeaturedItems(owner.id, picks)).items).toEqual(picks);
		expect(await shownTo(owner.steamId)).toEqual(["Plain hat", "Shiny hat"]);

		// Sold: it is gone from the card, the rest stays.
		await InventoryItemModel.deleteMany({ itemId: plain });
		expect(await shownTo(owner.steamId)).toEqual(["Shiny hat"]);

		await saveFeaturedItems(owner.id, []);
		expect(await shownTo(owner.steamId)).toEqual(["Shiny hat"]);
	});

	test("a bounty head is picked as the copy it is", async () => {
		const owner = await makeUser("Hunter");
		const headId = await bountyHeadItemId();
		const head = (name: string, claimEventId: string) => ({
			bountyHead: {
				amountCents: 5000,
				claimEventId,
				claimedAt: new Date(),
				class: "spy",
				items: [],
				team: "red",
				victimName: name,
				victimSteamId: "76561198000000001",
			},
		});
		const first = await give(owner.objectId, headId, head("First", "test-1"));
		await give(owner.objectId, headId, head("Second", "test-2"));

		const { choices } = await featuredItemsSettings(owner.id);
		expect(choices).toHaveLength(2);
		expect(choices.every((c) => c.type === BOUNTY_HEAD_ITEM_TYPE)).toBe(true);
		// The heads have a shelf of their own: never in the automatic set.
		expect(await shownTo(owner.steamId)).toEqual([]);

		await saveFeaturedItems(owner.id, [first]);
		const { featuredItems } = await visit(owner.steamId);
		expect(featuredItems).toHaveLength(1);
		expect(featuredItems[0]).toMatchObject({
			head: { class: "spy", victim: { name: "First" } },
			id: first,
			itemId: String(headId),
		});
		const [mine] = (await visit(owner.steamId, owner.id)).featuredItems;
		expect(mine?.copyId).toBe(first);
		// The definition says nothing about whose head it is.
		expect(
			await failure(saveFeaturedItems(owner.id, [String(headId)]))
		).toMatchObject({ status: 400 });
	});

	test("an item shows what the copy has, but not from a private inventory", async () => {
		const owner = await makeUser("Collector");
		const title = await makeItem("Shiny title", "Mythic", "Title");
		const secret = await makeItem("Wrapped title", "Mythic", "Title");
		const wrap = { at: new Date(), by: owner.objectId };
		await give(owner.objectId, title, { level: 7, serial: 9_100_001 });
		await give(owner.objectId, title, {
			level: 42,
			serial: 9_100_002,
			unusual: 13,
		});
		await give(owner.objectId, title, {
			level: 99,
			serial: 9_100_003,
			unusual: 13,
			wrap,
		});
		await give(owner.objectId, secret, { level: 3, unusual: 13, wrap });

		const { featuredItems } = await visit(owner.steamId);
		expect(featuredItems).toHaveLength(1);
		expect(featuredItems[0]).toMatchObject({
			id: String(title),
			level: 42,
			serial: 9_100_002,
			unusual: { id: 13 },
		});
		const { choices, shown } = await featuredItemsSettings(owner.id);
		expect(choices).toHaveLength(1);
		expect(choices[0]).toMatchObject({ level: 42, unusual: { id: 13 } });
		expect(shown).toEqual((await visit(owner.steamId, owner.id)).featuredItems);

		await ProfileModel.collection.updateOne(
			{ userId: owner.objectId },
			{ $set: { "settings.privateInventory": true } }
		);
		const [hidden] = (await visit(owner.steamId)).featuredItems;
		expect(hidden?.name).toBe("Shiny title");
		expect(hidden).not.toHaveProperty("level");
		expect(hidden).not.toHaveProperty("serial");
		expect(hidden).not.toHaveProperty("unusual");

		// Its owner and moderators still see the copy, other players do not.
		const other = await makeUser("Somebody");
		const asRole = async (id: string, role: string) =>
			(
				(await getProfileView(owner.steamId, {
					id,
					name: "Viewer",
					role,
				})) as ProfileView
			).featuredItems[0];
		expect(await asRole(owner.id, "user")).toMatchObject({ level: 42 });
		expect(await asRole(other.id, "mod")).toMatchObject({
			level: 42,
			serial: 9_100_002,
			unusual: { id: 13 },
		});
		expect(await asRole(other.id, "user")).not.toHaveProperty("level");
	});

	test("the owner, and nobody else, is told which copy is shown (#5084)", async () => {
		const owner = await makeUser("Two copies");
		const other = await makeUser("Visitor");
		const badge = await makeItem("Shown badge", "Mythic", "Badge");
		const plain = await give(owner.objectId, badge, { level: 1 });
		const best = await give(owner.objectId, badge, { level: 9, unusual: 13 });
		await LoadoutSlotModel.collection.insertOne({
			inventoryId: new mongoose.Types.ObjectId(plain),
			itemId: badge,
			preset: 0,
			slot: 10,
			userId: owner.objectId,
		});

		const own = await visit(owner.steamId, owner.id);
		expect(own.featuredItems[0]).toMatchObject({ copyId: best, level: 9 });
		// The badge showcase is the copy in the loadout, not the best one.
		expect(own.badgeShowcase).toMatchObject({ copyId: plain, level: 1 });

		const seen = await visit(owner.steamId, other.id);
		expect(seen.featuredItems[0]).toMatchObject({ level: 9 });
		expect(seen.featuredItems[0]).not.toHaveProperty("copyId");
		expect(seen.badgeShowcase).not.toHaveProperty("copyId");

		// Gone: the card is about the copy that is left.
		await InventoryItemModel.deleteOne({
			_id: new mongoose.Types.ObjectId(best),
		});
		const [left] = (await visit(owner.steamId, owner.id)).featuredItems;
		expect(left).toMatchObject({ copyId: plain, level: 1 });
	});

	test("another player's item, a present, a repeat and too many are refused", async () => {
		const owner = await makeUser("Owner");
		const other = await makeUser("Other");
		const theirs = await makeItem("Their hat", "Common");
		const present = await makeItem("Secret hat", "Mythic");
		const mine = await makeItem("My hat", "Common");
		await give(other.objectId, theirs);
		await give(owner.objectId, mine);
		await give(owner.objectId, present, {
			wrap: { at: new Date(), by: other.objectId },
		});

		for (const wrong of [String(theirs), String(present), "x".repeat(24)]) {
			expect(
				// biome-ignore lint/performance/noAwaitInLoops: one save after the other
				await failure(saveFeaturedItems(owner.id, [String(mine), wrong]))
			).toEqual({ details: { items: [wrong] }, status: 400 });
		}
		expect(
			await failure(saveFeaturedItems(owner.id, [String(mine), String(mine)]))
		).toMatchObject({ status: 400 });
		const many = Array.from({ length: FEATURED_ITEMS_MAX + 1 }, () =>
			String(new mongoose.Types.ObjectId())
		);
		expect(await failure(saveFeaturedItems(owner.id, many))).toMatchObject({
			status: 400,
		});
		// Nothing was saved, and the present stays a secret.
		expect((await featuredItemsSettings(owner.id)).items).toEqual([]);
		expect(await shownTo(owner.steamId)).toEqual([]);
	});
});

describe("profile sections", () => {
	test("a visitor gets the saved order; none is the default again", async () => {
		const owner = await makeUser("Sorter");
		expect((await visit(owner.steamId)).sectionOrder).toEqual([]);

		const order = ["status", "medals", "featured-items"];
		expect(await saveProfileSections(owner.id, order)).toEqual({ order });
		expect((await visit(owner.steamId)).sectionOrder).toEqual(order);
		expect(
			await failure(saveProfileSections(owner.id, ["status", "status"]))
		).toMatchObject({ status: 400 });
		expect((await visit(owner.steamId)).sectionOrder).toEqual(order);

		await saveProfileSections(owner.id, []);
		expect((await visit(owner.steamId)).sectionOrder).toEqual([]);
	});
});
