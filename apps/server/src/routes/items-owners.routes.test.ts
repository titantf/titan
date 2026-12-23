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
import type { CatalogOwners } from "@hype/contracts/item-catalog-schemas";

import {
	clearTestDatabase,
	resetTestDatabase,
	SERVER_TEST_DB_URL,
} from "../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { mongoose, ProfileModel } = await import("@hype/db");
const { routeHarness } = await import("../testing/route-harness");
const { giveCopy, makeStoreItem } = await import(
	"../services/inventory/history-test-helpers"
);
const { OWNERS_CACHE_PREFIX } = await import("../services/item-catalog/owners");
const { clearCache } = await import("../services/stats/cache");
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
