// HTTP checks of trading up (#342): ten items of one rarity make one random
// item of the next, the fee tops up what they are worth, and a refusal changes
// nothing.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/routes/trade-up.routes.test.ts
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import { createHmac, randomUUID } from "node:crypto";

import { TRADE_UP_COUNT } from "@hype/contracts/item-upgrades";
import {
	SITE_ITEM_TYPE,
	siteItemFunction,
	siteItemLegacyId,
} from "@hype/contracts/site-items";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";
process.env.GAME_REV_WATCHER = "false";

const {
	InventoryItemModel,
	BlueprintCraftModel,
	LedgerEntryModel,
	mongoose,
	ProfileModel,
	StoreItemModel,
} = await import("@hype/db");
const { credit, getBalances } = await import("@hype/db/lib/wallet");
const { createApp } = await import("../app");
const { ENV } = await import("../env.server");
const { auth } = await import("../services");
const { invalidateStoreCatalog } = await import(
	"../services/inventory/catalog-cache"
);
const { grantItems } = await import("../services/inventory/items");
const { clearCache } = await import("../services/stats/cache");

const app = createApp();
const ORIGIN = new URL(ENV.BETTER_AUTH_URL).origin;

interface User {
	cookie: string;
	steamId: string;
	userId: string;
}

let n = 76_561_198_358_500_000n;
let defs = 98_000;

/** A signed-in player with a profile and credits. */
async function makeUser(cents = 10_000_000): Promise<User> {
	n += 1n;
	const steamId = String(n);
	const ctx = await auth.$context;
	const user = await ctx.internalAdapter.createUser(
		{
			email: `${steamId}@steam.invalid`,
			emailVerified: false,
			name: `trader-${steamId.slice(-5)}`,
			role: "user",
		},
		{ method: "admin" }
	);
	await ProfileModel.create({
		name: `Trader ${steamId.slice(-5)}`,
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

const PATH = "/api/blueprints/trade-up-common/craft";
const PRICE = 1000;

/** What came out: two Uncommon trails, so 4000 on average. */
const makeResults = async () => [
	await makeItem({ price: 3000, quality: "Uncommon" }),
	await makeItem({ price: 5000, quality: "Uncommon" }),
];
const AVERAGE = 4000;

const picksOf = (ids: readonly string[]) =>
	Object.fromEntries(ids.map((id, at) => [`item:${at}`, id]));
const tradeUp = (user: User, ids: readonly string[], fee = 0, key?: string) =>
	call(user, PATH, { fee, inputs: picksOf(ids) }, key);

describe("the trade-ups on the Blueprints page", () => {
	test("list what can come out, each as likely, and nothing kept out of drops", async () => {
		const made = await makeResults();
		const [base] = made;
		// A variant that enchanting made, one for Titan+, and a free one.
		await makeItem({
			enchanted: true,
			parentId: base?._id,
			price: 9000,
			quality: "Uncommon",
		});
		await makeItem({ plusOnly: true, quality: "Uncommon" });
		await makeItem({ price: 0, quality: "Uncommon" });
		await makeItem({ quality: "Uncommon", type: "Chest" });
		clearCache();
		const { json } = await call(null, "/api/blueprints");
		const recipe = json.blueprints.find(
			({ id }: { id: string }) => id === "trade-up-common"
		);
		expect(recipe).toMatchObject({
			inputs: [{ count: TRADE_UP_COUNT, match: { quality: "Common" } }],
			output: { average: AVERAGE, kind: "pool", quality: "Uncommon" },
		});
		const { entries } = recipe.output;
		expect(
			entries.map((entry: { item: { itemId: string } }) => entry.item.itemId)
		).toEqual(made.map(({ _id }) => String(_id)));
		expect(
			new Set(entries.map((entry: { weight: number }) => entry.weight)).size
		).toBe(1);
	});

	test("a player sees the plain copies with what they count for", async () => {
		const ann = await makeUser();
		const [plain = "", painted = "", shiny = "", worn = ""] = await give(
			ann,
			(await makeItem({ price: PRICE }))._id,
			4
		);
		await change(worn, { onPet: new mongoose.Types.ObjectId() });
		await change(shiny, { shiny: true });
		await change(painted, { customName: { at: new Date(), text: "Mine" } });
		const { json } = await call(ann, "/api/blueprints/me");
		expect(json.inventory).toMatchObject([{ id: plain, worth: PRICE }]);
	});
});

describe("trading up", () => {
	test("uses ten items up and gives one of the next rarity, once", async () => {
		const ann = await makeUser();
		const made = await makeResults();
		const ids = await give(ann, (await makeItem({ price: PRICE }))._id, 11);
		const start = await creditsOf(ann);
		const key = randomUUID();
		// Ten of 1000 are worth more than 4000, so it costs nothing.
		const done = await tradeUp(ann, ids.slice(0, 10), 0, key);
		expect(done.status).toBe(200);
		const { inventoryId, record } = done.json;
		expect(made.map(({ _id }) => String(_id))).toContain(record.result.itemId);
		expect(record.destroyed).toHaveLength(TRADE_UP_COUNT);
		expect(await left(ids)).toBe(1);
		expect(await creditsOf(ann)).toBe(start);
		const again = await tradeUp(ann, ids.slice(0, 10), 0, key);
		expect(again.json.inventoryId).toBe(inventoryId);

		// The saved craft has the roll and how many items it was between.
		const crafts = await BlueprintCraftModel.find({}).lean();
		expect(crafts).toHaveLength(1);
		expect(crafts[0]?.pool).toMatchObject({ size: made.length });
		expect(crafts[0]?.pool?.roll).toBeGreaterThanOrEqual(0);
		expect(crafts[0]?.pool?.roll).toBeLessThan(1);
		// The shop's buy-back counts what went in.
		const copy = await InventoryItemModel.findById(inventoryId).orFail().lean();
		expect(copy.paidPrice).toBe(10 * PRICE);
	});

	test("cheap items cost the difference, at the price the player saw", async () => {
		const ann = await makeUser();
		await makeResults();
		const ids = await give(ann, (await makeItem({ price: 100 }))._id, 10);
		const start = await creditsOf(ann);
		const fee = AVERAGE - 10 * 100;
		const blind = await tradeUp(ann, ids);
		expect(blind.status).toBe(409);
		expect(blind.json.error.code).toBe("CRAFT_FEE_CHANGED");
		expect(await left(ids)).toBe(10);
		expect(await creditsOf(ann)).toBe(start);

		const done = await tradeUp(ann, ids, fee);
		expect(done.status).toBe(200);
		expect(await creditsOf(ann)).toBe(start - fee);
		const [entry] = await LedgerEntryModel.find({
			reason: "inventory.trade-up",
		}).lean();
		expect(entry?.delta).toBe(-fee);
		const copy = await InventoryItemModel.findById(done.json.inventoryId)
			.orFail()
			.lean();
		expect(copy.paidPrice).toBe(AVERAGE);
	});

	test("without the credits nothing is used up", async () => {
		const ann = await makeUser(0);
		await makeResults();
		const ids = await give(ann, (await makeItem({ price: 100 }))._id, 10);
		const { json, status } = await tradeUp(ann, ids, AVERAGE);
		expect(status).toBe(400);
		expect(json.error.code).toBe("INSUFFICIENT_FUNDS");
		expect(await left(ids)).toBe(10);
		expect(await BlueprintCraftModel.countDocuments({})).toBe(0);
	});

	test("an item that may not go in stops all of it", async () => {
		const ann = await makeUser();
		const bob = await makeUser();
		await makeResults();
		const common = await makeItem({ price: PRICE });
		const ids = await give(ann, common._id, 9);
		const [favourite = "", painted = "", worn = ""] = await give(
			ann,
			common._id,
			3
		);
		// A pet title that a pet wears.
		await change(worn, { onPet: new mongoose.Types.ObjectId() });
		await change(favourite, { favourite: true });
		await change(painted, { customName: { at: new Date(), text: "Mine" } });
		const [bobs = ""] = await give(bob, common._id);
		const [rare = ""] = await give(
			ann,
			(await makeItem({ quality: "Rare" }))._id
		);
		const [bound = ""] = await give(
			ann,
			(await makeItem({ isTradable: false }))._id
		);
		const twice = ids[0] ?? "";
		for (const bad of [favourite, painted, worn, bobs, rare, bound, twice]) {
			// biome-ignore lint/performance/noAwaitInLoops: one try after the other
			const tried = await tradeUp(ann, [...ids, bad], AVERAGE);
			expect(tried.status).toBe(409);
			expect(tried.json.error.code).toBe("CRAFT_INPUTS_CHANGED");
		}
		expect((await tradeUp(ann, ids, AVERAGE)).status).toBe(409);
		expect(await left([...ids, worn])).toBe(10);
		expect(await BlueprintCraftModel.countDocuments({})).toBe(0);
	});

	test("one copy of a look worn on the website stays out (#6703)", async () => {
		const ann = await makeUser();
		await makeResults();
		const look = { id: "stance-1", source: "wardrobe" } as const;
		const stance = await makeItem({
			function: siteItemFunction(look),
			legacyId: siteItemLegacyId(look),
			price: PRICE,
			type: SITE_ITEM_TYPE,
		});
		const ids = await give(ann, stance._id, 11);
		const offered = async () =>
			(await call(ann, "/api/blueprints/me")).json.inventory.map(
				(item: { id: string }) => item.id
			);
		expect(await offered()).toHaveLength(11);
		await ProfileModel.updateOne(
			{ userId: ann.userId },
			{ $set: { wardrobe: { stance: look.id } } }
		);
		const [kept = "", ...spare] = ids.toSorted();
		expect((await offered()).toSorted()).toEqual(spare);
		const tried = await tradeUp(ann, [kept, ...spare.slice(1)]);
		expect(tried.status).toBe(409);
		expect(tried.json.error.code).toBe("CRAFT_INPUTS_CHANGED");
		expect(await left(ids)).toBe(11);
		expect((await tradeUp(ann, spare)).status).toBe(200);
		expect(await left([kept])).toBe(1);
	});

	test("two at once with the same item make one", async () => {
		const ann = await makeUser();
		await makeResults();
		const ids = await give(ann, (await makeItem({ price: PRICE }))._id, 19);
		const tries = await Promise.all([
			tradeUp(ann, ids.slice(0, 10)),
			tradeUp(ann, ids.slice(9)),
		]);
		expect(tries.map(({ status }) => status).sort()).toEqual([200, 409]);
		expect(await left(ids)).toBe(9);
	});

	test("what comes out takes over the longest hold", async () => {
		const ann = await makeUser();
		await makeResults();
		const ids = await give(ann, (await makeItem({ price: PRICE }))._id, 10);
		const heldUntil = new Date(Date.now() + 2 * 86_400_000);
		await change(ids[3] ?? "", { heldUntil });
		const { json } = await tradeUp(ann, ids);
		const copy = await InventoryItemModel.findById(json.inventoryId)
			.orFail()
			.lean();
		expect(copy.heldUntil?.getTime()).toBe(heldUntil.getTime());
	});
});
