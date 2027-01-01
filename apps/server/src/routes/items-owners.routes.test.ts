// GET /api/items/catalog/:ref/owners through the real app (#1078): most
// copies first, in pages, with totals. A player with a private inventory or
// profile counts in the totals and is never named, for anybody.
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";
import type {
	CatalogDetail,
	CatalogOwners,
} from "@hype/contracts/item-catalog-schemas";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { InventoryItemModel, mongoose, ProfileModel } = await import("@hype/db");
const { routeHarness } = await import("../testing/route-harness");
const { giveCopy, makeStoreItem } = await import(
	"../services/inventory/history-test-helpers"
);
const { loadHolders, OWNERS_CACHE_PREFIX } = await import(
	"../services/item-catalog/owners"
);
const { cached, clearCache } = await import("../services/stats/cache");
const { get, makeUser } = await routeHarness();

type User = Awaited<ReturnType<typeof makeUser>>;

let one: User;
let three: User;
let two: User;
let hidden: User;
let staff: User;
let itemId: string;

const setPrivate = (user: User, setting: string, value: boolean) =>
	ProfileModel.updateOne(
		{ userId: new mongoose.Types.ObjectId(user.id) },
		{ $set: { [`settings.${setting}`]: value } }
	);

const owners = (query = "", viewer?: User) =>
	get<CatalogOwners>(`/api/items/catalog/${itemId}/owners${query}`, viewer);

async function give(user: User, count: number): Promise<void> {
	const player = {
		name: user.name,
		steamId: user.steamId,
		userId: new mongoose.Types.ObjectId(user.id),
	};
	for (let i = 0; i < count; i += 1) {
		// biome-ignore lint/performance/noAwaitInLoops: serials are handed out one at a time
		await giveCopy(player, new mongoose.Types.ObjectId(itemId));
	}
}

beforeAll(async () => {
	await resetTestDatabase();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
});

beforeEach(async () => {
	await clearTestDatabase();
	clearCache(OWNERS_CACHE_PREFIX);
	one = await makeUser("One Copy Demo");
	three = await makeUser("Three Copies Medic");
	two = await makeUser("Two Copies Sniper");
	hidden = await makeUser("Hidden Heavy");
	staff = await makeUser("Staff Spy", "admin");
	itemId = String((await makeStoreItem({ name: "Owned Hat" }))._id);
	await give(one, 1);
	await give(three, 3);
	await give(two, 2);
	await give(hidden, 4);
}, 60_000);

const listed = (body: CatalogOwners) =>
	body.items.map((row) => [row.player.name, row.copies]);

describe("GET /api/items/catalog/:ref/owners", () => {
	test("lists every owner, most copies first, with totals", async () => {
		const { body, status } = await owners();
		expect(status).toBe(200);
		expect(listed(body)).toEqual([
			[hidden.name, 4],
			[three.name, 3],
			[two.name, 2],
			[one.name, 1],
		]);
		expect(body).toMatchObject({ copies: 10, owners: 4, pages: 1, total: 4 });
		expect(body.items[0]?.player.steamId).toBe(hidden.steamId);
	});

	test("pages through the owners", async () => {
		const first = await owners("?limit=3");
		const second = await owners("?limit=3&page=2");
		expect(first.body).toMatchObject({ page: 1, pages: 2, total: 4 });
		expect(first.body.items).toHaveLength(3);
		expect(listed(second.body)).toEqual([[one.name, 1]]);
		expect(second.body).toMatchObject({ copies: 10, owners: 4, page: 2 });
	});

	for (const setting of ["privateInventory", "privateProfile"]) {
		test(`a player with ${setting} counts in the totals and is never named`, async () => {
			await setPrivate(hidden, setting, true);
			for (const viewer of [undefined, one, hidden, staff]) {
				// biome-ignore lint/performance/noAwaitInLoops: one viewer at a time keeps failures readable
				const { body } = await owners("", viewer);
				expect(listed(body)).toEqual([
					[three.name, 3],
					[two.name, 2],
					[one.name, 1],
				]);
				expect(body).toMatchObject({ copies: 10, owners: 4, total: 3 });
				const text = JSON.stringify(body);
				expect(text).not.toContain(hidden.name);
				expect(text).not.toContain(hidden.steamId);
			}
		});
	}

	test("a player who goes private is gone before the count is refreshed", async () => {
		expect(listed((await owners()).body)[0]).toEqual([hidden.name, 4]);
		await setPrivate(hidden, "privateInventory", true);
		const { body } = await owners();
		expect(JSON.stringify(body)).not.toContain(hidden.name);
		expect(JSON.stringify(body)).not.toContain(hidden.steamId);
	});

	test("owners with as many copies are listed by user id", async () => {
		await give(one, 1);
		const { body } = await owners();
		const tied = [one, two].sort((a, b) => (a.id < b.id ? -1 : 1));
		expect(listed(body)).toEqual([
			[hidden.name, 4],
			[three.name, 3],
			...tied.map((user): [string, number] => [user.name, 2]),
		]);
	});

	test("an owner without a profile counts in the totals only", async () => {
		await InventoryItemModel.collection.insertOne({
			itemId: new mongoose.Types.ObjectId(itemId),
			quantity: 5,
			userId: new mongoose.Types.ObjectId(),
		});
		const { body } = await owners();
		expect(body).toMatchObject({ copies: 15, owners: 5, total: 4 });
		expect(listed(body)[0]).toEqual([hidden.name, 4]);
	});

	test("the kept count has no object for each owner (#5724)", async () => {
		await owners();
		const kept = await cached<unknown>(
			`${OWNERS_CACHE_PREFIX}${itemId}`,
			60_000,
			() => Promise.reject(new Error("the count was not kept"))
		);
		expect(kept).toEqual({
			copies: 10,
			namedCopies: [4, 3, 2, 1],
			namedIds: [hidden, three, two, one].map((user) => user.id).join(""),
			owners: 4,
		});
	});

	test("the count is the same when the owners are read in parts", async () => {
		await setPrivate(three, "privateInventory", true);
		const id = new mongoose.Types.ObjectId(itemId);
		const whole = await loadHolders(id);
		expect(whole).toMatchObject({
			copies: 10,
			namedCopies: [4, 2, 1],
			owners: 4,
		});
		for (const part of [1, 2, 3, 4]) {
			// biome-ignore lint/performance/noAwaitInLoops: one size at a time keeps failures readable
			expect(await loadHolders(id, part)).toEqual(whole);
		}
	});

	test("an item nobody owns has an empty list", async () => {
		const other = await makeStoreItem({ name: "Lonely Hat" });
		const { body } = await get<CatalogOwners>(
			`/api/items/catalog/${String(other._id)}/owners`
		);
		expect(body).toMatchObject({ copies: 0, items: [], owners: 0, total: 0 });
	});

	test("answers 404 for an item that does not exist", async () => {
		const id = String(new mongoose.Types.ObjectId());
		const { status } = await get(`/api/items/catalog/${id}/owners`);
		expect(status).toBe(404);
	});
});

describe("GET /api/items/catalog/:ref", () => {
	test("says which items are chests that list what is inside", async () => {
		const chest = await makeStoreItem({ function: "Chest", name: "Chest" });
		const opened = await get<CatalogDetail>(`/api/items/catalog/${chest._id}`);
		expect(opened.status).toBe(200);
		expect(opened.body.chest).toBe(true);
		const hat = await get<CatalogDetail>(`/api/items/catalog/${itemId}`);
		expect(hat.body.chest).toBe(false);
	});

	test("says which items have a place in the Collection Book (#6477)", async () => {
		const inBook = async (type: string) => {
			const { _id } = await makeStoreItem({ name: `A ${type}`, type });
			const { body } = await get<CatalogDetail>(`/api/items/catalog/${_id}`);
			return body.inBook;
		};
		expect(await inBook("Chat Dye")).toBe(true);
		expect(await inBook("Pet")).toBe(false);
	});
});
