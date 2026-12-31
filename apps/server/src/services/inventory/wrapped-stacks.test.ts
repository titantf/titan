// The presents a player wrapped and still has (#1778): never in the stack of
// the plain copies, one stack for each item inside, found with the filter for
// presents, and for nobody else a word on what is inside.
//   cd apps/server && bun src/scripts/test-run.ts bun test --isolate src/services/inventory/wrapped-stacks.test.ts
import { beforeEach, describe, expect, test } from "bun:test";

import { PRESENT_NAME, PRESENT_TYPE } from "@hype/contracts/gift-wrap";
import { unusualRollEffects } from "@hype/contracts/unusual-effect-list";
import { InventoryItemModel, mongoose } from "@hype/db";

import {
	currentOwner,
	makeItem,
	setupInventoryDatabase,
} from "./inventory.fixtures";
import { type Owner, setFavourite, setFavouriteForItem } from "./items";
import { type ListInventoryInput, listInventory } from "./queries";

setupInventoryDatabase();

const TITLE = "Player Title";
const [EFFECT] = unusualRollEffects(TITLE);
if (!EFFECT) {
	throw new Error("A title needs an effect");
}

let owner: Owner;
let title: Awaited<ReturnType<typeof makeItem>>;
let chest: Awaited<ReturnType<typeof makeItem>>;

const give = async (
	item: typeof title,
	fields: Record<string, unknown> = {}
) => {
	const copy = await InventoryItemModel.create({
		itemId: item._id,
		steamId: owner.steamId,
		userId: owner.userId,
		...fields,
	});
	return String(copy._id);
};

const wrappedBy = (by: unknown) => ({ wrap: { at: new Date(), by } });

const list = (
	input: Partial<ListInventoryInput> = {},
	viewer: string | null = String(owner.userId)
) =>
	listInventory(
		owner.userId,
		{ facets: true, limit: 50, mode: "group", order: 1, page: 1, ...input },
		viewer ? { id: viewer } : null
	);

type Page = Awaited<ReturnType<typeof list>>;
const rowsOf = (page: Page) =>
	page.items
		.map(({ count, id, wrap }) => ({ count, id, wrapped: Boolean(wrap) }))
		.sort((a, b) => a.id.localeCompare(b.id));
const presentsIn = (page: Page) =>
	page.facets?.types.find(({ value }) => value === PRESENT_TYPE)?.count;

let ids: {
	chest: string;
	effect: string;
	plain: string;
	twins: [string, string];
};

beforeEach(async () => {
	owner = currentOwner();
	title = await makeItem({ name: "Boss Title", price: 100, type: TITLE });
	chest = await makeItem({ name: "Haunted Chest", price: 100, type: "Trail" });
	const own = wrappedBy(owner.userId);
	ids = {
		plain: await give(title),
		twins: [await give(title, own), await give(title, own)],
		effect: await give(title, { ...own, unusual: EFFECT.id }),
		chest: await give(chest, own),
	};
});

describe("the presents a player wrapped", () => {
	test("grouped: apart from the plain copy, one tile for each inside", async () => {
		const page = await list();
		expect(page.total).toBe(4);
		expect(rowsOf(page)).toEqual([
			{ count: 1, id: ids.plain, wrapped: false },
			{ count: 2, id: ids.twins[0], wrapped: true },
			{ count: 1, id: ids.effect, wrapped: true },
			{ count: 1, id: ids.chest, wrapped: true },
		]);
		expect(page.items.every(({ wrap }) => !wrap || wrap.self)).toBe(true);
		expect(presentsIn(page)).toBe(3);
	});

	test("the filter for presents lists them, grouped and one by one", async () => {
		const grouped = await list({ category: PRESENT_TYPE });
		expect(grouped.total).toBe(3);
		expect(rowsOf(grouped).every(({ wrapped }) => wrapped)).toBe(true);
		const single = await list({ category: PRESENT_TYPE, mode: "inspect" });
		expect(rowsOf(single).map(({ id }) => id)).toEqual([
			...ids.twins,
			ids.effect,
			ids.chest,
		]);
		expect(presentsIn(single)).toBe(4);
		expect(presentsIn(await list({ mode: "inspect" }))).toBe(4);
	});

	test("a tile opens to its own copies", async () => {
		const copies = async (unusual: string, category?: string) =>
			rowsOf(
				await list({
					category,
					item: String(title._id),
					mode: "inspect",
					unusual,
				})
			).map(({ id }) => id);
		expect(await copies("none")).toEqual([ids.plain]);
		expect(await copies("none", PRESENT_TYPE)).toEqual([...ids.twins]);
		expect(await copies(String(EFFECT.id), PRESENT_TYPE)).toEqual([ids.effect]);
		// The item in general: every copy, once.
		const all = await list({ item: String(title._id), mode: "inspect" });
		expect(all.total).toBe(4);
	});

	test("the shop takes none of them", async () => {
		expect(rowsOf(await list({ mode: "sell" }))).toEqual([
			{ count: 1, id: ids.plain, wrapped: false },
		]);
	});
});

describe("favouriting a whole stack (#4270)", () => {
	const favourites = async () =>
		(await InventoryItemModel.find({ favourite: true }).lean())
			.map(({ _id }) => String(_id))
			.sort();

	test("the plain copies and the presents are marked apart", async () => {
		const foreign = await give(title, wrappedBy(new mongoose.Types.ObjectId()));
		const mark = (on: boolean, wrapped?: boolean) =>
			setFavouriteForItem(owner, title._id, on, null, false, wrapped);
		expect(await mark(true, false)).toMatchObject({ updated: 1 });
		expect(await favourites()).toEqual([ids.plain]);
		expect(await mark(false, false)).toMatchObject({ updated: 1 });
		expect(await mark(true, true)).toMatchObject({ updated: 2 });
		expect(await favourites()).toEqual([...ids.twins].sort());
		// Not said which: every one but the present from somebody else.
		expect(await mark(true)).toMatchObject({ updated: 3 });
		expect(await favourites()).toEqual([ids.plain, ...ids.twins].sort());
		expect(await favourites()).not.toContain(foreign);
	});

	test("a present from somebody else is marked alone", async () => {
		const foreign = await give(title, wrappedBy(new mongoose.Types.ObjectId()));
		await setFavourite(owner, foreign, true);
		expect(await favourites()).toEqual([foreign]);
	});
});

describe("anyone else", () => {
	const views: Partial<ListInventoryInput>[] = [
		{ mode: "inspect" },
		{ presents: true },
		{ category: PRESENT_TYPE, mode: "inspect" },
		{ category: PRESENT_TYPE, presents: true },
	];

	test("gets the presents without what is inside", async () => {
		const visitor = String(new mongoose.Types.ObjectId());
		for (const viewer of [visitor, null]) {
			for (const view of views) {
				// biome-ignore lint/performance/noAwaitInLoops: one page at a time
				const page = await list(view, viewer);
				const presents = page.items.filter(({ wrap }) => wrap);
				expect(presents).toHaveLength(4);
				expect(presents.every(({ name }) => name === PRESENT_NAME)).toBe(true);
				expect(presentsIn(page)).toBe(4);
				const sent = JSON.stringify(page);
				expect(sent).not.toContain("Haunted Chest");
				// Nor does a count name the type of the chest inside.
				expect(sent).not.toContain('"Trail"');
				expect(page.facets).not.toHaveProperty("unusual");
			}
		}
	});

	test("finds none of them with another filter", async () => {
		const visitor = String(new mongoose.Types.ObjectId());
		const asked: Partial<ListInventoryInput>[] = [
			{ category: "Trail" },
			{ search: "haunted" },
			{ item: String(chest._id) },
			{ unusual: "any" },
		];
		const pages = await Promise.all(
			asked.flatMap((view) =>
				(["inspect", "group"] as const).map((mode) =>
					list({ ...view, mode, presents: true }, visitor)
				)
			)
		);
		expect(pages.map(({ total }) => total)).toEqual(pages.map(() => 0));
	});

	test("pages run on from the presents to the rest", async () => {
		const pages = await Promise.all(
			[1, 2, 3].map((page) => list({ limit: 2, mode: "inspect", page }, null))
		);
		const seen = pages.flatMap(({ items }) => items.map(({ id }) => id));
		expect(seen).toHaveLength(5);
		expect(new Set(seen).size).toBe(5);
		expect(seen.at(-1)).toBe(ids.plain);
	});
});
