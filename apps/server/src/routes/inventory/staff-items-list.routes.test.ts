// The staff Items list on six known items: search, every filter, every sort,
// the counts for the chips and tiles, pages, and the facts of one item.
import {
	afterAll,
	beforeAll,
	describe,
	expect,
	setSystemTime,
	test,
} from "bun:test";

import {
	ITEM_KIND_GROUPS,
	itemKindGroupOf,
} from "@hype/contracts/staff-item-kinds";
import type { StaffItemPage } from "@hype/contracts/staff-items";

import { clearStaffItemFactCaches } from "../../services/inventory/staff-items/facts";
import {
	OWNED_MAX_AGE_MS,
	ownedByItem,
} from "../../services/inventory/staff-items/owned-counts";
import {
	type Cast,
	call,
	db,
	detailOf,
	eachInTurn,
	giveCopies,
	ITEMS,
	seedItem,
	setUpCast,
	tearDown,
} from "../../testing/staff-items-harness";

let cast: Cast;
type SeedKey = "alpha" | "bravo" | "charlie" | "delta" | "echo" | "foxtrot";

/** Each seeded item's id, by its key in SEEDS (filled in beforeAll). */
const id = {} as Record<SeedKey, string>;

const SEEDS: [SeedKey, Record<string, unknown>][] = [
	[
		"alpha",
		{
			featured: true,
			function: "E7B53B",
			name: "Alpha Tag",
			price: 100,
			type: "Name Tag",
		},
	],
	[
		"bravo",
		{
			function: "1400",
			loadoutSlot: 6,
			name: "Bravo Call",
			price: 300,
			quality: "Rare",
			sale: 0.5,
			sold: 9,
			type: "Battle Call",
		},
	],
	[
		"charlie",
		{
			function: "Item_Nuke",
			isTradable: true,
			name: "Charlie Nuke",
			price: 0,
			quality: "Epic",
			type: "Consumable",
		},
	],
	[
		"delta",
		{
			function: "Chest",
			isMarketable: true,
			name: "Delta Chest",
			price: 250,
			quality: "Rare",
			sold: 3,
			type: "Chest",
		},
	],
	[
		"echo",
		{
			function: "Item_Gift10",
			isGiftable: true,
			name: "Echo Gift",
			price: 1000,
		},
	],
	[
		"foxtrot",
		{
			name: "Foxtrot Relic",
			price: 900,
			quality: "Legendary",
			retiredAt: new Date(),
			type: "Passive",
		},
	],
];

async function list(query = ""): Promise<StaffItemPage> {
	const res = await call("GET", `${ITEMS}${query}`, { user: cast.admin });
	expect([query, res.status]).toEqual([query, 200]);
	return (await res.json()) as StaffItemPage;
}

const names = async (query: string) =>
	(await list(query)).items.map((item) => item.name.split(" ")[0]);

beforeAll(async () => {
	cast = await setUpCast();
	const { Types } = db.mongoose;
	const DAY_MS = 86_400_000;
	await eachInTurn(SEEDS, async ([key, fields]) => {
		id[key] = await seedItem(fields);
	});
	// "Newest" order: alpha is the oldest, foxtrot the newest.
	await eachInTurn(
		SEEDS.map(([key], index) => ({ index, key })),
		async ({ index, key }) => {
			await db.StoreItemModel.collection.updateOne(
				{ _id: new Types.ObjectId(id[key]) },
				{ $set: { createdAt: new Date(Date.now() - (10 - index) * DAY_MS) } }
			);
		}
	);
	await giveCopies(cast.member, id.bravo, 3);
	await giveCopies(cast.mod, id.bravo, 2);
	await giveCopies(cast.member, id.alpha, 1);
	// One copy a game holds, and one that left its hold (not counted).
	await db.BankItemModel.create({
		itemId: id.bravo,
		locked: true,
		lockRef: { refId: new Types.ObjectId(), refType: "Coinflip" },
		userId: cast.member.id,
	});
	await db.BankItemModel.create({
		deleted: true,
		itemId: id.bravo,
		userId: cast.member.id,
	});
	await db.MarketListingModel.create([
		{ itemId: id.delta, price: 500, sellerId: cast.member.id },
		{ itemId: id.delta, price: 400, sellerId: cast.mod.id },
		{ itemId: id.delta, price: 1, sellerId: cast.mod.id, status: "sold" },
	]);
	await db.ChallengeRewardModel.create({
		challengeId: new Types.ObjectId(),
		itemId: id.alpha,
		quantity: 2,
	});
	await db.BattlepassRewardModel.create({
		campaignId: new Types.ObjectId(),
		itemId: id.delta,
		level: 12,
	});
	clearStaffItemFactCaches();
}, 120_000);

afterAll(tearDown);

describe("GET /api/inventory/admin/items", () => {
	test("default: every item, name A to Z, with counts and totals", async () => {
		const page = await list();
		expect(page.items.map((i) => i.name)).toEqual([
			"Alpha Tag",
			"Bravo Call",
			"Charlie Nuke",
			"Delta Chest",
			"Echo Gift",
			"Foxtrot Relic",
		]);
		expect(page).toMatchObject({ limit: 50, page: 1, pages: 1, total: 6 });
		expect(page.counts.quality).toEqual({
			Common: 2,
			Epic: 1,
			Legendary: 1,
			Rare: 2,
		});
		expect(page.stats).toEqual({ retired: 1, rewards: 2, shop: 3, total: 6 });
	});

	test("rows carry price with sale, owned, listed, sold, state and kind", async () => {
		const { items } = await list();
		const row = (key: SeedKey) => items.find((i) => i.id === id[key]);
		expect(row("bravo")).toMatchObject({
			group: "sound",
			kind: "battleCall",
			listed: 0,
			owned: 5,
			price: 300,
			sale: 0.5,
			salePrice: 150,
			sold: 9,
			state: "shop",
		});
		expect(row("delta")).toMatchObject({ kind: "chest", listed: 2, owned: 0 });
		expect(row("charlie")).toMatchObject({ state: "hidden" });
		expect(row("foxtrot")?.state).toBe("retired");
		expect(row("foxtrot")?.retiredAt).not.toBeNull();
		// Explicit DTO: no Mongo internals.
		expect(Object.keys(row("alpha") ?? {})).not.toContain("_id");
		expect(Object.keys(row("alpha") ?? {})).not.toContain("__v");
	});

	test("search: name, QUALITY NAME, item id", async () => {
		expect(await names("?q=bravo")).toEqual(["Bravo"]);
		expect(await names("?q=rare%20bravo")).toEqual(["Bravo"]);
		expect(await names(`?q=${id.echo}`)).toEqual(["Echo"]);
		expect(await names("?q=nothing-like-this")).toEqual([]);
		// The chip counts follow the search, not the quality filter.
		expect((await list("?q=bravo&quality=Epic")).counts.quality).toEqual({
			Rare: 1,
		});
	});

	test("type, quality and slot filters", async () => {
		expect(await names("?type=Chest")).toEqual(["Delta"]);
		expect(await names("?quality=Rare")).toEqual(["Bravo", "Delta"]);
		expect(await names("?slot=6")).toEqual(["Bravo"]);
		expect((await list("?quality=Rare")).counts.quality.Common).toBe(2);
	});

	test("state filter", async () => {
		const expected: Record<string, string[]> = {
			discounted: ["Bravo"],
			featured: ["Alpha"],
			giftable: ["Echo"],
			// Delta has a price, but the shop sells no random item (#1770).
			hidden: ["Charlie", "Delta"],
			marketable: ["Delta"],
			retired: ["Foxtrot"],
			shop: ["Alpha", "Bravo", "Echo"],
			tradable: ["Charlie"],
		};
		await eachInTurn(Object.entries(expected), async ([state, want]) => {
			expect([state, await names(`?state=${state}`)]).toEqual([state, want]);
		});
	});

	test("a pose the shop stopped selling is not in the shop (#1968)", async () => {
		const pose = await seedItem({
			function: "Site_Wardrobe:avatar-tough-crowd",
			name: "Golf Pose",
			price: 6000,
			type: "Site Look",
		});
		expect((await list("?q=golf")).items[0]?.state).toBe("hidden");
		expect(await names("?q=golf&state=hidden")).toEqual(["Golf"]);
		expect(await names("?q=golf&state=shop")).toEqual([]);
		await db.StoreItemModel.deleteOne({ _id: pose });
	});

	test("an Iconic item is not in the shop, whatever its price (#6707)", async () => {
		const iconic = await seedItem({
			name: "Golf Prize",
			price: 6000,
			quality: "Iconic",
			sale: 0.5,
		});
		const page = await list("?q=golf");
		expect(page.items[0]?.state).toBe("hidden");
		expect(page.stats.shop).toBe(3);
		expect(await names("?q=golf&state=hidden")).toEqual(["Golf"]);
		expect(await names("?q=golf&state=shop")).toEqual([]);
		expect(await names("?q=golf&state=discounted")).toEqual([]);
		await db.StoreItemModel.deleteOne({ _id: iconic });
	});

	test("an item outside its first and last day is not in the shop", async () => {
		const DAY_MS = 86_400_000;
		const seasonal = { price: 500, sale: 0.25, type: "Name Tag" };
		const ids = [
			await seedItem({
				...seasonal,
				name: "Golf Over",
				saleEndsAt: Date.now() - DAY_MS,
			}),
			await seedItem({
				...seasonal,
				name: "Hotel Golf Later",
				saleStartsAt: Date.now() + DAY_MS,
			}),
			await seedItem({
				...seasonal,
				name: "India Golf Now",
				saleEndsAt: Date.now() + DAY_MS,
				saleStartsAt: Date.now() - DAY_MS,
			}),
		];
		const page = await list("?q=golf");
		expect(page.items.map((i) => [i.state, i.saleWindow])).toEqual([
			["hidden", "ended"],
			["hidden", "soon"],
			["shop", "on"],
		]);
		expect(page.stats.shop).toBe(4);
		expect(await names("?q=golf&state=shop")).toEqual(["India"]);
		expect(await names("?q=golf&state=discounted")).toEqual(["India"]);
		expect(await names("?q=golf&state=hidden")).toEqual(["Golf", "Hotel"]);
		await db.StoreItemModel.deleteMany({ _id: { $in: ids } });
	});

	test("Common finds an item stored without a quality, as it is counted", async () => {
		const plain = await seedItem({ name: "Golf Plain", price: 0 });
		await db.StoreItemModel.collection.updateOne(
			{ _id: new db.mongoose.Types.ObjectId(plain) },
			{ $unset: { quality: "" } }
		);
		const page = await list("?q=golf&quality=Common");
		expect(page.counts.quality).toEqual({ Common: 1 });
		expect(page.items.map((i) => i.name)).toEqual(["Golf Plain"]);
		expect(await names("?q=golf&quality=Rare")).toEqual([]);
		await db.StoreItemModel.deleteOne({ _id: plain });
	});

	test("kind filter matches the kind every row reports", async () => {
		const all = (await list()).items;
		await eachInTurn(ITEM_KIND_GROUPS, async (group) => {
			const want = all
				.filter((item) => itemKindGroupOf(item.type, item.function) === group)
				.map((item) => item.name.split(" ")[0]);
			expect(want.length).toBe(1);
			expect([group, await names(`?kind=${group}`)]).toEqual([group, want]);
		});
	});

	test("sorts", async () => {
		const expected: Record<string, string[]> = {
			name: ["Alpha", "Bravo", "Charlie", "Delta", "Echo", "Foxtrot"],
			newest: ["Foxtrot", "Echo", "Delta", "Charlie", "Bravo", "Alpha"],
			owned: ["Bravo", "Alpha", "Charlie", "Delta", "Echo", "Foxtrot"],
			priceHigh: ["Echo", "Foxtrot", "Bravo", "Delta", "Alpha", "Charlie"],
			priceLow: ["Charlie", "Alpha", "Delta", "Bravo", "Foxtrot", "Echo"],
			sold: ["Bravo", "Delta", "Alpha", "Charlie", "Echo", "Foxtrot"],
		};
		await eachInTurn(Object.entries(expected), async ([sort, want]) => {
			expect([sort, await names(`?sort=${sort}`)]).toEqual([sort, want]);
		});
	});

	test("pages, and the owned order pages too", async () => {
		const page = await list("?limit=2&page=2");
		expect(page.items.map((i) => i.name)).toEqual([
			"Charlie Nuke",
			"Delta Chest",
		]);
		expect(page).toMatchObject({ limit: 2, page: 2, pages: 3, total: 6 });
		expect(await names("?sort=owned&limit=2&page=1")).toEqual([
			"Bravo",
			"Alpha",
		]);
	});

	test("the list keeps its counts for a while (#2182)", async () => {
		const echo = new db.mongoose.Types.ObjectId(id.echo);
		const owned = async () => (await ownedByItem([echo])).get(id.echo);
		expect(await owned()).toBe(0);
		await giveCopies(cast.member, id.echo, 2);
		expect(await owned()).toBe(0);
		// Long past its age the list waits for a new count.
		setSystemTime(new Date(Date.now() + OWNED_MAX_AGE_MS));
		try {
			expect(await owned()).toBe(2);
		} finally {
			setSystemTime();
			clearStaffItemFactCaches();
			await db.InventoryItemModel.deleteMany({ itemId: echo });
		}
	});

	test("bad filter values are refused", async () => {
		await eachInTurn(
			["?sort=cheapest", "?state=secret", "?kind=weapon", "?limit=500"],
			async (query) => {
				const res = await call("GET", `${ITEMS}${query}`, { user: cast.admin });
				expect([query, res.status]).toEqual([query, 400]);
			}
		);
	});
});

describe("GET /api/inventory/admin/items/:id", () => {
	test("copies, owners, held copies and listings", async () => {
		const bravo = await detailOf(id.bravo, cast.admin);
		expect(bravo.facts).toMatchObject({
			heldCopies: 1,
			listed: 0,
			lowestListing: null,
			ownedCopies: 5,
			ownedPlayers: 2,
			sold: 9,
		});
		const delta = await detailOf(id.delta, cast.admin);
		expect(delta.facts).toMatchObject({ listed: 2, lowestListing: 400 });
	});

	test("where it is used as a reward", async () => {
		const delta = await detailOf(id.delta, cast.admin);
		expect(delta.facts.rewards).toContainEqual(
			expect.objectContaining({ detail: "level 12", source: "battlePass" })
		);
		expect(delta.facts.rewards.map((r) => r.label)).toContain(
			"Plain Rare chests"
		);
		const alpha = await detailOf(id.alpha, cast.admin);
		expect(alpha.facts.rewards).toContainEqual(
			expect.objectContaining({ detail: "x2", source: "challenge" })
		);
		// A retired item is in no random pool; a consumable is in the drop pool
		// whatever its price.
		const foxtrot = await detailOf(id.foxtrot, cast.admin);
		expect(foxtrot.facts.rewards.filter((r) => r.source === "pool")).toEqual(
			[]
		);
		const charlie = await detailOf(id.charlie, cast.admin);
		expect(
			charlie.facts.rewards.some((r) => r.label.includes("consumable pool"))
		).toBe(true);
	});

	test("the stored values and an unknown id", async () => {
		const { item } = await detailOf(id.alpha, cast.admin);
		expect(item.values).toMatchObject({
			featured: true,
			function: "E7B53B",
			name: "Alpha Tag",
			type: "Name Tag",
		});
		expect(item.kind).toBe("nameTag");
		const missing = String(new db.mongoose.Types.ObjectId());
		expect(
			(await call("GET", `${ITEMS}/${missing}`, { user: cast.admin })).status
		).toBe(404);
		expect(
			(await call("GET", `${ITEMS}/not-an-id`, { user: cast.admin })).status
		).toBe(400);
	});
});
