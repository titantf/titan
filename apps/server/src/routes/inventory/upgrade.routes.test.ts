// HTTP checks of enchanting (#298) and combining (#265): the price is paid and
// the roll is made once, the copy stays the same one, and duplicates and XP
// change together or not at all.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/routes/inventory/upgrade.routes.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import { combineXp, ENCHANT_STEPS } from "@hype/contracts/item-upgrades";
import { addItemXp, ITEM_MAX_LEVEL } from "@hype/contracts/item-xp";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const {
	InventoryItemModel,
	ItemHistoryModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} = await import("@hype/db");
const { credit, getBalances } = await import("@hype/db/lib/wallet");
const { createApp } = await import("../../app");
const { ENV } = await import("../../env.server");
const { auth } = await import("../../services");
const { invalidateStoreCatalog } = await import(
	"../../services/inventory/catalog-cache"
);
const { grantItems } = await import("../../services/inventory/items");
const { clearCache } = await import("../../services/stats/cache");
const { isNeverDropped } = await import("../../services/inventory/variants");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface User {
	cookie: string;
	steamId: string;
	userId: string;
}

let n = 76_561_198_358_400_000n;
let defs = 97_000;

/** A signed-in player with a profile and credits. */
async function makeUser(cents = 10_000_000): Promise<User> {
	n += 1n;
	const steamId = String(n);
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `upgrader-${steamId.slice(-5)}`,
			role: "user",
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `Upgrader ${steamId.slice(-5)}`,
		steamId,
		userId: user.id,
	});
	if (cents > 0) {
		await credit(user.id, "credits", cents, { reason: "admin" });
	}
	const session = await ctx.internalAdapter.createSession(user.id);
	const signature = createHmac("sha256", ENV.BETTER_AUTH_SECRET)
		.update(session.token)
		.digest("base64");
	return {
		cookie: `hype.session_token=${encodeURIComponent(`${session.token}.${signature}`)}`,
		steamId,
		userId: user.id,
	};
}

async function call(
	user: User | null,
	path: string,
	body?: object,
	key: string = randomUUID()
) {
	const res = await app.request(path, {
		headers: {
			"content-type": "application/json",
			origin: ORIGIN,
			...(body ? { "idempotency-key": key } : {}),
			...(user ? { cookie: user.cookie } : {}),
		},
		...(body ? { body: JSON.stringify(body), method: "POST" } : {}),
	});
	const text = await res.text();
	return { json: text ? JSON.parse(text) : null, status: res.status };
}

/** A trail the shop sells, unless told otherwise. */
async function makeItem(fields: object = {}) {
	defs += 1;
	const def = await StoreItemModel.create({
		legacyId: defs,
		name: `Test Trail ${defs}`,
		price: 1000,
		quality: "Common",
		type: "Trail",
		...fields,
	});
	invalidateStoreCatalog();
	return def;
}

const give = async (
	user: User,
	itemId: Parameters<typeof grantItems>[1],
	count = 1
): Promise<string[]> =>
	(
		await grantItems(user, itemId, count, undefined, {
			cause: { origin: "drop" },
		})
	).map(String);

const creditsOf = async (user: User): Promise<number> =>
	(await getBalances(user.userId))?.credits ?? 0;

/** How many of these copies are still there. */
const left = (ids: readonly string[]) =>
	InventoryItemModel.countDocuments({ _id: { $in: ids } });

const change = (id: string, fields: object) =>
	InventoryItemModel.updateOne({ _id: id }, { $set: fields });

beforeAll(async () => {
	await mongoose.connection.asPromise();
}, 60_000);
beforeEach(async () => {
	await clearTestDatabase();
	clearCache();
	invalidateStoreCatalog();
});
afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

const upgradesOf = (user: User, id: string) =>
	call(user, `/api/inventory/items/${id}/upgrades`);
const enchant = (user: User, id: string, cost: number, key?: string) =>
	call(user, `/api/inventory/items/${id}/enchant`, { cost }, key);
const combine = (
	user: User,
	id: string,
	copies: readonly string[],
	key?: string
) => call(user, `/api/inventory/items/${id}/combine`, { copies }, key);

const { chance: CHANCE, cost: COST } = ENCHANT_STEPS.Common;

/** Tries until one works; 90% each, so 20 failures in a row never happen. */
async function enchantUntilItWorks(user: User, id: string) {
	for (let tries = 1; tries <= 20; tries += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: one try after the other
		const { json, status } = await enchant(user, id, COST);
		expect(status).toBe(200);
		if (json.worked) {
			return { item: json.item, tries };
		}
	}
	throw new Error("no try worked");
}

describe("enchanting", () => {
	test("shows the price and the chance of the next rarity", async () => {
		const ann = await makeUser();
		const item = await makeItem();
		const [id = ""] = await give(ann, item._id);
		const { json, status } = await upgradesOf(ann, id);
		expect(status).toBe(200);
		expect(json.enchant).toEqual({
			chance: CHANCE,
			closed: null,
			cost: COST,
			from: "Common",
			to: "Uncommon",
		});
	});

	test("keeps the copy, and makes a rarity no drop or shop has", async () => {
		const ann = await makeUser();
		const item = await makeItem();
		const [id = ""] = await give(ann, item._id);
		await change(id, { level: 12, levelXp: 34 });
		const before = await InventoryItemModel.findById(id).orFail().lean();
		const start = await creditsOf(ann);

		const { item: made, tries } = await enchantUntilItWorks(ann, id);
		expect(made).toMatchObject({ name: item.name, quality: "Uncommon" });
		expect(await creditsOf(ann)).toBe(start - tries * COST);

		const after = await InventoryItemModel.findById(id).orFail().lean();
		expect(after).toMatchObject({ level: 12, levelXp: 34 });
		expect(String(after.itemId)).toBe(made.itemId);
		const variant = await StoreItemModel.findById(after.itemId).orFail().lean();
		expect(variant).toMatchObject({ enchanted: true, price: 0 });
		expect(String(variant.parentId)).toBe(String(item._id));
		expect(isNeverDropped(variant)).toBe(true);

		// Its history goes on under the same number.
		const events = await ItemHistoryModel.find({ event: "enchanted" }).lean();
		expect(events).toHaveLength(1);
		if (typeof before.serial === "number") {
			expect(after.serial).toBe(before.serial);
		}
		expect(events[0]?.serial).toBe(after.serial as number);
		// Every try is in the ledger with its chance and its roll.
		const paid = await LedgerEntryModel.find({
			reason: "inventory.enchant",
		}).lean();
		expect(paid).toHaveLength(tries);
		for (const { meta } of paid) {
			const { chance, roll, worked } = meta as {
				chance: number;
				roll: number;
				worked: boolean;
			};
			expect(chance).toBe(CHANCE);
			expect(worked).toBe(roll < CHANCE);
		}
	});

	test("the same press sent twice is one try", async () => {
		const ann = await makeUser();
		const [id = ""] = await give(ann, (await makeItem())._id);
		const start = await creditsOf(ann);
		const key = randomUUID();
		const first = await enchant(ann, id, COST, key);
		const again = await enchant(ann, id, COST, key);
		expect(again.json).toEqual(first.json);
		expect(await creditsOf(ann)).toBe(start - COST);
	});

	test("costs at least what the shop would pay more for it", async () => {
		const ann = await makeUser();
		const base = await makeItem({ price: 1000 });
		await makeItem({
			name: base.name,
			parentId: base._id,
			price: 81_000,
			quality: "Uncommon",
		});
		const [id = ""] = await give(ann, base._id);
		const { json } = await upgradesOf(ann, id);
		expect(json.enchant.cost).toBe(80_000);
		const cheap = await enchant(ann, id, COST);
		expect(cheap.status).toBe(409);
		expect(cheap.json.error.code).toBe("UPGRADE_CHANGED");
		for (let tries = 0; tries < 20; tries += 1) {
			// biome-ignore lint/performance/noAwaitInLoops: one try after the other
			if ((await enchant(ann, id, 80_000)).json.worked) {
				break;
			}
		}
		// The buy-back counts the price before and the one try that worked.
		const after = await InventoryItemModel.findById(id).orFail().lean();
		expect(after.paidPrice).toBe(81_000);
	});

	test("takes nothing from a player who can not pay", async () => {
		const ann = await makeUser(COST - 1);
		const item = await makeItem();
		const [id = ""] = await give(ann, item._id);
		const { json, status } = await enchant(ann, id, COST);
		expect(status).toBe(400);
		expect(json.error.code).toBe("INSUFFICIENT_FUNDS");
		expect(await creditsOf(ann)).toBe(COST - 1);
		const after = await InventoryItemModel.findById(id).orFail().lean();
		expect(String(after.itemId)).toBe(String(item._id));
	});

	test("is not for the top, crafted and staff rarities, or a chest", async () => {
		const ann = await makeUser();
		const start = await creditsOf(ann);
		const made = [
			await makeItem({ quality: "Mythic" }),
			await makeItem({ quality: "Holy" }),
			await makeItem({ quality: "Titanium" }),
			await makeItem({ type: "Chest" }),
			await makeItem({ isTradable: false }),
		];
		for (const { _id } of made) {
			// biome-ignore lint/performance/noAwaitInLoops: one try after the other
			const [id = ""] = await give(ann, _id);
			expect((await upgradesOf(ann, id)).json.enchant).toBeNull();
			const tried = await enchant(ann, id, COST);
			expect(tried.status).toBe(400);
			expect(tried.json.error.code).toBe("NOT_UPGRADEABLE");
		}
		expect(await creditsOf(ann)).toBe(start);
	});

	test("only for its owner, signed in", async () => {
		const ann = await makeUser();
		const bob = await makeUser();
		const [id = ""] = await give(ann, (await makeItem())._id);
		expect((await enchant(bob, id, COST)).status).toBe(404);
		expect((await upgradesOf(bob, id)).status).toBe(404);
		expect(
			(await call(null, `/api/inventory/items/${id}/upgrades`)).status
		).toBe(401);
	});
});

describe("combining", () => {
	test("uses the duplicates up once and levels the copy", async () => {
		const ann = await makeUser();
		const item = await makeItem({ quality: "Rare" });
		const [id = "", ...copies] = await give(ann, item._id, 6);
		const { json } = await upgradesOf(ann, id);
		const ids = json.combine.duplicates.map((copy: { id: string }) => copy.id);
		expect(ids.sort()).toEqual([...copies].sort());
		const { level, xp } = json.combine;
		const gives = combineXp("Rare", { level: 1, xp: 0 });
		const gained = json.combine.duplicates.reduce(
			(sum: number, copy: { gives: number }) => sum + copy.gives,
			0
		);
		expect(gained).toBeGreaterThanOrEqual(copies.length * gives);

		const key = randomUUID();
		const made = await combine(ann, id, copies, key);
		expect(made.status).toBe(200);
		const want = addItemXp({ level, xp }, gained);
		expect(made.json).toMatchObject({ ...want, used: 5 });
		expect(await left(copies)).toBe(0);
		const again = await combine(ann, id, copies, key);
		expect(again.json).toEqual(made.json);

		const after = await InventoryItemModel.findById(id).orFail().lean();
		expect(after).toMatchObject({ level: want.level, levelXp: want.xp });
		expect(
			await ItemHistoryModel.countDocuments({ event: "used", via: "combine" })
		).toBe(5);
		expect(await ItemHistoryModel.countDocuments({ event: "combined" })).toBe(
			1
		);
	});

	test("one copy that may not go in stops all of it", async () => {
		const ann = await makeUser();
		const bob = await makeUser();
		const item = await makeItem();
		const other = await makeItem();
		const [
			id = "",
			good = "",
			favourite = "",
			painted = "",
			named = "",
			shiny = "",
			worn = "",
		] = await give(ann, item._id, 7);
		// A pet title that a pet wears.
		await change(worn, { onPet: new mongoose.Types.ObjectId() });
		await change(shiny, { shiny: true });
		await change(favourite, { favourite: true });
		await change(painted, {
			paint: { at: new Date(), key: "team", spec: "FF0000" },
		});
		await change(named, { customName: { at: new Date(), text: "Mine" } });
		const [bobs = ""] = await give(bob, item._id);
		const [wrong = ""] = await give(ann, other._id);
		const before = await InventoryItemModel.findById(id).orFail().lean();

		const { json } = await upgradesOf(ann, id);
		expect(
			json.combine.duplicates.map((copy: { id: string }) => copy.id)
		).toEqual([good]);
		const kept = [favourite, painted, named, shiny, worn, bobs, wrong, id];
		for (const bad of kept) {
			// biome-ignore lint/performance/noAwaitInLoops: one try after the other
			const tried = await combine(ann, id, [good, bad]);
			expect(tried.status).toBe(409);
			expect(tried.json.error.code).toBe("UPGRADE_CHANGED");
		}
		expect(await left([good, ...kept])).toBe(9);
		const after = await InventoryItemModel.findById(id).orFail().lean();
		expect(after.level).toBe(before.level);
	});

	test("two at once with the same duplicate use it once", async () => {
		const ann = await makeUser();
		const [a = "", b = "", shared = ""] = await give(
			ann,
			(await makeItem())._id,
			3
		);
		const tries = await Promise.all([
			combine(ann, a, [shared]),
			combine(ann, b, [shared]),
		]);
		expect(tries.map(({ status }) => status).sort()).toEqual([200, 409]);
		expect(await left([a, b, shared])).toBe(2);
	});

	test("the copy takes over the longest hold of what went in", async () => {
		const ann = await makeUser();
		const [id = "", free = "", held = ""] = await give(
			ann,
			(await makeItem())._id,
			3
		);
		const heldUntil = new Date(Date.now() + 2 * 86_400_000);
		await change(held, { heldUntil });
		expect((await combine(ann, id, [free, held])).status).toBe(200);
		const after = await InventoryItemModel.findById(id).orFail().lean();
		expect(after.heldUntil?.getTime()).toBe(heldUntil.getTime());
	});

	test("nothing goes into a copy at the highest level", async () => {
		const ann = await makeUser();
		const [id = "", other = ""] = await give(ann, (await makeItem())._id, 2);
		await change(id, { level: ITEM_MAX_LEVEL });
		expect((await upgradesOf(ann, id)).json.combine.closed).toContain(
			String(ITEM_MAX_LEVEL)
		);
		const tried = await combine(ann, id, [other]);
		expect(tried.status).toBe(409);
		expect(tried.json.error.code).toBe("UPGRADE_BLOCKED");
		expect(await left([other])).toBe(1);
	});
});
