// What an item's own definition tells about getting it (#1622), and the pure
// parts of the reward, chest and history sources. No database.
import { describe, expect, test } from "bun:test";
import { findFlairItem } from "@hype/contracts/flair-catalog";
import { LOOKALIKE_IDS } from "@hype/contracts/pose-lookalikes";
import {
	SITE_FLAIR_IDS,
	siteItemFunction,
	siteItemLegacyId,
} from "@hype/contracts/site-items";
import { mongoose, VOTING_TICKET_LEGACY_ITEM_ID } from "@hype/db";
import { STACK_OF_CHESTS_TABLE } from "@hype/game-contract";

import { stackChances } from "./container-ways";
import { HISTORY_FRESH_MS, waysOfHistory } from "./history-ways";
import { itemWays } from "./item-ways";
import { passName } from "./reward-ways";
import { type CatalogDoc, toCatalogItem } from "./view";
import { statusOf } from "./ways";

const SHOP_RE = /shop/iu;
const NOW = new Date("2026-12-20T12:00:00Z");

const doc = (over: Partial<CatalogDoc>): CatalogDoc => ({
	_id: new mongoose.Types.ObjectId(),
	name: "Test item",
	quality: "Common",
	type: "Miscellaneous",
	...over,
});

describe("itemWays", () => {
	test("a priced item is in the Shop, at its sale price", () => {
		const item = doc({ price: 500, sale: 0.5 });
		const { ways } = itemWays(item, NOW);
		expect(ways[0]).toMatchObject({
			href: `/shop?item=${String(item._id)}`,
			label: "Shop",
			price: { amount: 250, currency: "credits" },
			source: "shop",
			state: "now",
		});
	});

	test("a retired item was sold once and nothing gives it now", () => {
		const { ways } = itemWays(doc({ price: 500, retiredAt: NOW }), NOW);
		expect(ways.map((way) => way.label)).toContain("Was sold in the Shop");
		expect(statusOf(ways)).toBe("gone");
	});

	test("only an item on sale now names its shop (#5440)", () => {
		const row = (over: Partial<CatalogDoc>) => {
			const item = doc({ price: 500, ...over });
			return toCatalogItem(item, itemWays(item, NOW).ways);
		};
		expect(row({}).soldIn).toBe("shop");
		const past = [
			{ retiredAt: NOW },
			{ saleEndsAt: 1 },
			{ function: "Item_StackOfChests", sold: 3 },
			{ limitSold: 10, shopLimit: 10 },
		];
		for (const over of past) {
			const { soldIn, sources } = row(over);
			expect(soldIn).toBeNull();
			// The filter by source still finds it.
			expect(sources).toContain("shop");
		}
	});

	test("a sold-out item was sold, until there are more (#6705)", () => {
		const shopOf = (shopLimit: number) => {
			const item = doc({ limitSold: 10, price: 500, shopLimit });
			return itemWays(item, NOW).ways.find(({ source }) => source === "shop");
		};
		expect(shopOf(10)).toMatchObject({
			label: "Was sold in the Shop",
			state: "past",
		});
		expect(shopOf(11)).toMatchObject({ label: "Shop", state: "now" });
		expect(shopOf(0)).toMatchObject({ label: "Shop", state: "now" });
	});

	test("an item that gives a random item is in no shop, whatever its price", () => {
		const chests = { function: "Item_StackOfChests", price: 500 };
		const never = itemWays(doc(chests), NOW).ways.map((way) => way.label);
		expect(never.filter((label) => SHOP_RE.test(label))).toEqual([]);
		const sold = itemWays(doc({ ...chests, sold: 3 }), NOW).ways;
		expect(sold.find((way) => way.source === "shop")).toMatchObject({
			label: "Was sold in the Shop",
			state: "past",
		});
	});

	test("a rarity players enchant items to names enchanting (#298)", () => {
		const made = { enchanted: true, price: 0, quality: "Epic" };
		const { ways } = itemWays(doc(made), NOW);
		expect(ways).toHaveLength(1);
		expect(ways[0]).toMatchObject({
			href: "/docs/economy/upgrades#enchanting",
			label: "Enchanting",
			source: "craft",
			state: "now",
		});
		const retired = itemWays(doc({ ...made, retiredAt: NOW }), NOW).ways;
		expect(statusOf(retired)).toBe("gone");
	});

	test("a pose no longer sold was in the Shop, sold before or not (#1968)", () => {
		for (const id of LOOKALIKE_IDS) {
			const pose = {
				function: siteItemFunction({ id, source: "wardrobe" }),
				price: 6000,
				type: "Site Look",
			};
			for (const sold of [0, 2]) {
				const { ways } = itemWays(doc({ ...pose, sold }), NOW);
				expect(ways.map(({ label, state }) => [label, state])).toEqual([
					["Was sold in the Shop", "past"],
				]);
			}
		}
	});

	test("a weapon with random stats is found and unboxed (#1838)", () => {
		const { ways } = itemWays(doc({ weaponKey: "random:18:Rare" }), NOW);
		expect(ways.map((way) => way.label)).toEqual([
			"Found while playing",
			"Unboxed from any plain chest",
		]);
		expect(statusOf(ways)).toBe("now");
	});

	test("a weapon leads to its page in the Weapondex (#4586)", () => {
		const page = "/weapons/rocket-launcher";
		for (const weaponKey of ["random:18:Rare", "robot:18:Soldier:Common"]) {
			const { ways } = itemWays(doc({ weaponKey }), NOW, page);
			expect(ways.length).toBeGreaterThan(0);
			expect(new Set(ways.map((way) => way.href))).toEqual(new Set([page]));
		}
	});

	test("a head names the mode it was kept from (#4163, #4593)", () => {
		const from = (weaponKey: string) =>
			itemWays(doc({ price: 0, type: "Robot Head", weaponKey }), NOW).ways.map(
				(way) => way.label
			);
		expect(from("head:giant:3")).toEqual(["Kept from Mann vs. Machine"]);
		expect(from("head:buster")).toEqual(["Kept from Mann vs. Machine"]);
		expect(from("head:ff2:saxtonhale")).toEqual(["Kept from Freak Fortress"]);
		expect(from("head:sf:scp096")).toEqual(["Kept from Slender Fortress"]);
	});

	test("a pet comes from an egg or its parents, never from a chest (#3608)", () => {
		const pet = itemWays(doc({ type: "Pet" }), NOW).ways;
		expect(pet.map((way) => way.label)).toEqual(["Pet Eggs", "Pet breeding"]);
		expect(pet.some((way) => way.source === "chest")).toBe(false);
		const adopted = itemWays(doc({ isTradable: false, type: "Pet" }), NOW).ways;
		expect(adopted.map((way) => way.label)).toEqual(["Was adopted"]);
	});

	test("a found pet egg says where it drops and how often (#2001)", () => {
		const egg = (fn: string) =>
			itemWays(doc({ function: fn, type: "Pet Egg" }), NOW).ways;
		const found = egg("PetEgg_common").find(
			(way) => way.label === "Found while playing"
		);
		expect(found).toMatchObject({
			detail:
				"This egg 1 time in 81, every 10 minutes on a team, never while AFK",
			href: "/drops",
			source: "drop",
			state: "now",
		});
		const labels = egg("PetEgg_common").map((way) => way.label);
		expect(labels).not.toContain("Defeated Legends");
		expect(egg("PetEgg_mythic").map((way) => way.label)).toContain(
			"Defeated Legends"
		);
		// The one the shop sells is not found.
		expect(egg("").filter((way) => way.href === "/drops")).toEqual([]);
	});

	test("a retired reward says it was one", () => {
		const ticket = { legacyId: VOTING_TICKET_LEGACY_ITEM_ID };
		expect(statusOf(itemWays(doc(ticket), NOW).ways)).toBe("now");
		const { ways } = itemWays(doc({ ...ticket, retiredAt: NOW }), NOW);
		expect(ways).toHaveLength(1);
		expect(ways[0]).toMatchObject({
			label: "Community votes (before it was retired)",
			state: "past",
		});
	});
});

describe("looks a player earns (#438)", () => {
	const waysOf = (id: string, now = NOW) =>
		itemWays(
			doc({ legacyId: siteItemLegacyId({ id, source: "flair" }), price: 0 }),
			now
		);

	test("every one says how to get it, or that it comes later", () => {
		for (const id of SITE_FLAIR_IDS) {
			if (findFlairItem(id)?.source.kind === "shop") {
				continue;
			}
			const { planned, ways } = waysOf(id);
			expect({ id, told: planned || ways.length > 0 }).toEqual({
				id,
				told: true,
			});
		}
	});

	test("the goal is in the line", () => {
		expect(waysOf("hat-crown").ways[0]).toMatchObject({
			detail: "Achievement: reach level 100, in total.",
			state: "now",
		});
		expect(waysOf("hat-hard-hat").ways[0]).toMatchObject({
			href: "/battlepass",
			state: "now",
		});
	});

	test("an event look names its event; a Titan hat is over after its week", () => {
		expect(waysOf("banner-legend-1").ways[0]).toMatchObject({
			label: "Defeat the 7 Legends",
			state: "now",
		});
		const inWeek = new Date("2027-11-12T00:00:00Z");
		const later = new Date("2027-12-12T00:00:00Z");
		expect(waysOf("hat-titan-2027", inWeek).ways[0]?.state).toBe("now");
		expect(waysOf("hat-titan-2027", later).ways[0]?.state).toBe("past");
	});

	test("a birthday hat is given while its year lasts in any time zone (#3296)", () => {
		const hat = (year: number, at: string) => {
			const id = `hat-birthday-${year}`;
			const { planned, ways } = waysOf(id, new Date(at));
			return planned ? "planned" : ways[0]?.state;
		};
		const both = (time: string) => [hat(2026, time), hat(2027, time)];
		expect(both("2026-12-31T09:59:59Z")).toEqual(["now", "planned"]);
		expect(both("2026-12-31T10:00:00Z")).toEqual(["now", "now"]);
		expect(both("2027-01-01T11:59:59Z")).toEqual(["now", "now"]);
		expect(both("2027-01-01T12:00:00Z")).toEqual(["past", "now"]);
	});

	test("the cap of Smissmas Sleigh Run comes from its campaign, in December", () => {
		const cap = (time: string) => waysOf("hat-sleigh-2026", new Date(time));
		expect(cap("2026-12-20T12:00:00Z").ways[0]).toMatchObject({
			href: "/contracts/campaign",
			state: "now",
		});
		expect(cap("2027-01-01T00:00:00Z").ways[0]?.state).toBe("past");
		expect(cap("2027-12-20T12:00:00Z").ways[0]?.state).toBe("past");
	});
});

test("a pass is named once as a battle pass", () => {
	expect(passName("Killing Camp")).toBe("Killing Camp Battle Pass");
	expect(passName("The Winter Battle Pass")).toBe("Winter Battle Pass");
});

test("the Stack of Chests' chances add up to 100%", () => {
	const chances = stackChances(STACK_OF_CHESTS_TABLE);
	const total = chances.reduce((sum, row) => sum + row.chance, 0);
	expect(chances).toHaveLength(STACK_OF_CHESTS_TABLE.length);
	expect(total).toBeCloseTo(100, 6);
	expect(chances.every((row) => row.chance > 0)).toBe(true);
});

describe("waysOfHistory", () => {
	const box = doc({ legacyId: 900, name: "Old Chest" });
	const item = doc({});
	const docs = new Map([box, item].map((d) => [String(d._id), d]));
	const row = (origin: "chest" | "drop", last: number) => ({
		_id: { itemId: item._id, origin },
		last: new Date(last),
		sources: origin === "chest" ? [box._id] : [],
	});
	const tell = (origin: "chest" | "drop", last: number) =>
		waysOfHistory([row(origin, last)], docs, NOW).ways.get(String(item._id));

	test("old copies tell how it was given out, and name the chest", () => {
		const old = NOW.getTime() - HISTORY_FRESH_MS - 1;
		expect(tell("drop", old)?.[0]).toMatchObject({
			label: "Was a drop",
			state: "past",
		});
		expect(tell("chest", old)?.[0]).toMatchObject({
			href: "/items/900-old-chest",
			label: "Was in the Old Chest",
			state: "past",
		});
	});

	test("a copy from this month: the source still gives it", () => {
		expect(tell("drop", NOW.getTime() - 1000)?.[0]?.state).toBe("now");
	});
});
