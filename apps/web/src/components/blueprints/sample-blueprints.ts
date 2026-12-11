// SAMPLE DATA, all made up. Twelve blueprints proposed for titan's items,
// with real item art under made-up names. Nothing here is decided: the
// recipes, the pools and the weights are proposals for the owner.
import { CARDS, ITEMS } from "./sample-items";
import type {
	Blueprint,
	BlueprintInput,
	CraftItemDef,
	PoolEntry,
} from "./types";

export { CARDS, ITEMS } from "./sample-items";

const any = (
	id: string,
	count: number,
	quality: string,
	more: Partial<BlueprintInput> = {}
): BlueprintInput => ({ count, id, match: { quality }, ...more });
const exact = (item: CraftItemDef, count: number): BlueprintInput => ({
	count,
	id: item.itemId,
	item,
	match: { itemId: item.itemId },
});
const pool = (
	items: readonly CraftItemDef[],
	weights?: readonly number[]
): PoolEntry[] => items.map((item, i) => ({ item, weight: weights?.[i] ?? 1 }));

const I = ITEMS;
const UNCOMMON = [
	I.donuts,
	I.beerMug,
	I.fairyLights,
	I.queueCutter,
	I.basket,
	I.escapeTicket,
];
const RARE = [
	I.colorBolt,
	I.blueLightning,
	I.biohazard,
	I.crown,
	I.blade,
	I.spaceWarp,
	I.reanimator,
];
const RARE_TRAILS = RARE.slice(0, 5);
const EPIC = [
	I.dna,
	I.energyBall,
	I.doubleRainbow,
	I.arrowRainbow,
	I.magicCircle,
	I.abyss,
];
const LEGENDARY = [I.dragon, I.midnight, I.saxxy, I.beast, I.pandora];

type Draft = Omit<Blueprint, "dailyLimit" | "number"> & {
	dailyLimit?: number;
};

const DRAFTS: Draft[] = [
	{
		category: "scrap",
		description: "Turn two spare Common items into one Scrap Dust.",
		id: "grind-common",
		inputs: [any("in", 2, "Common")],
		name: "Grind Commons",
		output: { item: I.dust, kind: "fixed", quantity: 1 },
	},
	{
		category: "scrap",
		description: "Two Uncommon items are worth three Scrap Dust.",
		id: "grind-uncommon",
		inputs: [any("in", 2, "Uncommon")],
		name: "Grind Uncommons",
		output: { item: I.dust, kind: "fixed", quantity: 3 },
	},
	{
		category: "scrap",
		description:
			"Three Scrap Dust make one Refined Dust, the fee of the bigger blueprints.",
		id: "refine-dust",
		inputs: [exact(I.dust, 3)],
		name: "Refine Dust",
		output: { item: I.refined, kind: "fixed", quantity: 1 },
	},
	{
		category: "upgrade",
		description:
			"Three copies of the same Common item become one Uncommon item.",
		id: "combine-duplicates",
		inputs: [any("in", 3, "Common", { same: true })],
		name: "Combine Duplicates",
		output: { entries: pool(UNCOMMON), kind: "pool", quality: "Uncommon" },
	},
	{
		category: "upgrade",
		description: "Four Uncommon items of any type become one Rare item.",
		id: "combine-uncommon",
		inputs: [any("in", 4, "Uncommon")],
		name: "Combine Uncommons",
		output: {
			entries: pool(RARE, [22, 22, 18, 18, 10, 6, 4]),
			kind: "pool",
			quality: "Rare",
		},
	},
	{
		category: "upgrade",
		description: "Five Rare items and one Refined Dust become one Epic item.",
		id: "combine-rare",
		inputs: [any("in", 5, "Rare"), exact(I.refined, 1)],
		name: "Combine Rares",
		output: {
			entries: pool(EPIC, [25, 25, 20, 15, 10, 5]),
			kind: "pool",
			quality: "Epic",
		},
	},
	{
		category: "upgrade",
		dailyLimit: 3,
		description:
			"Five Epic items and three Refined Dust become one Legendary item. Nothing above Legendary can be crafted.",
		id: "legendary-forge",
		inputs: [any("in", 5, "Epic"), exact(I.refined, 3)],
		name: "Legendary Forge",
		output: {
			entries: pool(LEGENDARY, [30, 25, 20, 15, 10]),
			kind: "pool",
			quality: "Legendary",
		},
	},
	{
		category: "reroll",
		description:
			"Swap a Rare trail for a different Rare trail. Costs one Scrap Dust.",
		id: "reroll-rare-trail",
		inputs: [
			any("in", 1, "Rare", { match: { quality: "Rare", type: "Trail" } }),
			exact(I.dust, 1),
		],
		name: "Re-roll a Rare Trail",
		output: {
			entries: pool(RARE_TRAILS),
			kind: "pool",
			noRepeat: true,
			quality: "Rare",
		},
	},
	{
		category: "reroll",
		dailyLimit: 5,
		description:
			"Swap an Epic item for a different Epic item. Costs one Refined Dust.",
		id: "reroll-epic",
		inputs: [any("in", 1, "Epic"), exact(I.refined, 1)],
		name: "Re-roll an Epic",
		output: {
			entries: pool(EPIC),
			kind: "pool",
			noRepeat: true,
			quality: "Epic",
		},
	},
	{
		category: "sets",
		description:
			"One of each card of Series 1 makes a Supply Crate. Today this is the Craft button on the Trading Cards page.",
		id: "the-nine",
		inputs: CARDS.map((card) => ({
			...exact(card, 1),
			group: "One of each card of Series 1, The Nine",
		})),
		name: "The Nine",
		output: { item: I.crate, kind: "fixed", quantity: 1 },
	},
	{
		category: "sets",
		description: "Five Supply Chest Fragments make one whole Supply Chest.",
		id: "supply-chest",
		inputs: [exact(I.fragment, 5)],
		name: "Supply Chest",
		output: { item: I.chest, kind: "fixed", quantity: 1 },
	},
	{
		category: "sets",
		description: "Three Double XP Elixirs make one Triple XP Elixir.",
		id: "triple-xp",
		inputs: [exact(I.doubleXp, 3)],
		name: "Triple XP Elixir",
		output: { item: I.tripleXp, kind: "fixed", quantity: 1 },
	},
];

/** The proposed blueprints, numbered in list order. */
export const SAMPLE_BLUEPRINTS: Blueprint[] = DRAFTS.map((draft, i) => ({
	...draft,
	dailyLimit: draft.dailyLimit ?? null,
	number: i + 1,
}));
