/// <reference types="bun" />

/** The shop stock of #932: valid texts, at least 8 on sale per category, one insert each. */
import { beforeEach, describe, expect, test } from "bun:test";
import { parseEffectFunction } from "@hype/contracts/item-effect-functions";
import { itemEffectOf } from "@hype/contracts/item-effects";
import { SHOP_ITEM_CATEGORIES } from "@hype/contracts/shop-categories";
import { TITLE_FUNCTION_FORMAT } from "@hype/contracts/staff-item-kind-title";
import { StoreItemModel } from "@hype/db";

import { shopCatalogFilter } from "../commerce/items";
import {
	BUILDING_TITLE_ITEMS,
	ensureBuildingTitleItems,
} from "./building-title-items";
import { STARTER_BUBBLES, starterFunction } from "./chat-bubbles";
import { makeItem, setupInventoryDatabase } from "./inventory.fixtures";
import { MUSIC_ITEMS } from "./music-items";
import { ensureReleasedItems } from "./released-items";
import {
	BUBBLE_FIRST_ID,
	BUBBLE_STOCK_ITEMS,
	ensureTextItemStock,
	fixSpectatorTagText,
	oldSpectatorTagText,
	STOCK_ROWS_MAX,
	TEXT_STOCK_ITEMS,
} from "./text-item-stock";
import { TEXT_ITEM_STOCK } from "./text-item-stock-rows";
import { ensureShopTitleItems, SHOP_TITLE_ITEMS } from "./title-shop-items";

setupInventoryDatabase();

const TEXT = [...TEXT_STOCK_ITEMS, ...BUBBLE_STOCK_ITEMS];
const TITLES = [...BUILDING_TITLE_ITEMS, ...SHOP_TITLE_ITEMS];
const ALL = [...TEXT, ...TITLES, ...MUSIC_ITEMS];

const CATEGORIES = [
	"Join Message",
	"Join Team Message",
	"Leave Message",
	"Death Card",
	"Spectator Tag",
	"Dead Tag",
	"Chat Bubble",
	"Hud Title",
	"Prefix Divider",
	"Spawn Music",
	"Player Title",
	"Building Title",
];

/** Why a text item's function is refused, or null. */
const problemOf = (type: string, fn: string): string | null => {
	const spec = itemEffectOf(type);
	if (!spec) {
		return "not a text item";
	}
	const parsed = parseEffectFunction(spec, fn);
	if (!parsed.ok) {
		return parsed.problem;
	}
	return parsed.value.text === "" ? "blank" : null;
};

const onSale = (type: string) =>
	StoreItemModel.countDocuments({ ...shopCatalogFilter, type });

describe("the stock", () => {
	test("every text follows the rules of its type", () => {
		const problems = TEXT.flatMap((i) => {
			const problem = problemOf(i.type, i.function);
			return problem ? [`${i.name}: ${problem}`] : [];
		});
		expect(problems).toEqual([]);
	});

	test("every title has a colour the game reads", () => {
		for (const item of TITLES) {
			expect(item.function, item.name).toMatch(TITLE_FUNCTION_FORMAT);
		}
	});

	test("ids and names are unique, and the id ranges never meet", () => {
		expect(new Set(ALL.map((i) => i.legacyId)).size).toBe(ALL.length);
		expect(new Set(ALL.map((i) => i.name)).size).toBe(ALL.length);
		for (const category of TEXT_ITEM_STOCK) {
			expect(category.rows.length).toBeLessThanOrEqual(STOCK_ROWS_MAX);
		}
		expect(Math.max(...TEXT_STOCK_ITEMS.map((i) => i.legacyId))).toBeLessThan(
			BUBBLE_FIRST_ID
		);
	});

	test("a sold title is never Common, which would be re-graded", () => {
		expect(SHOP_TITLE_ITEMS.some((i) => i.quality === "Common")).toBe(false);
	});
});

describe("the ensure steps", () => {
	beforeEach(async () => {
		await StoreItemModel.deleteMany({});
	});

	test("put at least 8 items of every category on sale, once", async () => {
		const run = async () =>
			(await ensureTextItemStock()) +
			(await ensureShopTitleItems()) +
			(await ensureBuildingTitleItems()) +
			(await ensureReleasedItems(MUSIC_ITEMS));
		expect(await run()).toBe(ALL.length);
		expect(await run()).toBe(0);
		for (const category of CATEGORIES) {
			expect(SHOP_ITEM_CATEGORIES as readonly string[]).toContain(category);
			// biome-ignore lint/performance/noAwaitInLoops: twelve small counts
			expect(await onSale(category), category).toBeGreaterThanOrEqual(8);
		}
	});

	test("a Chat Bubble that was seeded before is not added again", async () => {
		const bubble = STARTER_BUBBLES.find((b) => b.price > 0);
		if (!bubble) {
			throw new Error("no bubble on sale");
		}
		await StoreItemModel.create({
			function: starterFunction(bubble),
			name: bubble.phrase,
			price: bubble.price,
			quality: bubble.quality,
			type: bubble.type,
		});
		expect(await ensureTextItemStock()).toBe(TEXT.length - 1);
		expect(await ensureTextItemStock()).toBe(0);
	});

	test("a listed tag gets the new text once; a staff edit stays", async () => {
		const [first, second] = TEXT_STOCK_ITEMS.filter(
			(i) => i.type === "Spectator Tag"
		);
		if (!(first && second)) {
			throw new Error("no Spectator Tags");
		}
		const old = await makeItem({
			description: oldSpectatorTagText(first.function.split("|")[1] ?? ""),
			function: first.function,
			type: first.type,
		});
		const edited = await makeItem({
			description: "Staff text.",
			function: second.function,
			type: second.type,
		});
		const textOf = async (id: unknown) => {
			const item = await StoreItemModel.findById(id, { description: 1 }).lean();
			return item?.description;
		};
		expect(await fixSpectatorTagText()).toBe(1);
		expect(await textOf(old._id)).toBe(first.description);
		expect(first.description).toContain("instead of *SPEC*");
		expect(await textOf(edited._id)).toBe("Staff text.");
		expect(await fixSpectatorTagText()).toBe(0);
	});
});
