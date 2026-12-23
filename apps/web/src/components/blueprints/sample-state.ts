// SAMPLE DATA, all made up: a player's inventory, daily counts and last
// crafts for the preview. Built from `now` only, so the server render and
// the browser draw the same thing.
import { poolFor, rollPool } from "./pool";
import { type FreeableLock, freed, resultTradable } from "./rules";
import { CARDS, ITEMS, SAMPLE_BLUEPRINTS } from "./sample-blueprints";
import type {
	Blueprint,
	CraftItemDef,
	CraftingState,
	CraftRecord,
	OwnedItem,
} from "./types";

export type SampleState = "ready" | "none" | "stale" | "limit" | "signed-out";

export const SAMPLE_VIEWER = { name: "Mika", userId: "sample-viewer" };

const HOUR = 3_600_000;

type Flags = Partial<
	Pick<
		OwnedItem,
		"equipped" | "favourite" | "inTrade" | "listed" | "tradable" | "uncraftable"
	>
>;
type Row = [item: CraftItemDef, count: number, flagged?: Flags[]];

/** `count` copies of each item; `flagged[i]` marks the i-th copy. */
function build(rows: Row[], now: number): OwnedItem[] {
	const items: OwnedItem[] = [];
	for (const [item, count, flagged = []] of rows) {
		for (let copy = 0; copy < count; copy += 1) {
			const n = items.length + 1;
			items.push({
				...item,
				acquiredAt: new Date(now - n * 7 * HOUR).toISOString(),
				equipped: false,
				favourite: false,
				id: `inv-${String(n).padStart(3, "0")}`,
				inTrade: false,
				listed: false,
				tradable: true,
				uncraftable: false,
				...flagged[copy],
			});
		}
	}
	return items;
}

const I = ITEMS;
const card = (i: number) => CARDS[i] ?? I.dust;

const READY: Row[] = [
	[I.cookies, 4, [{ favourite: true }]],
	[I.candies, 3],
	[I.bullets, 2],
	[I.smokeBomb, 2],
	[I.entryTicket, 1],
	[I.donuts, 3],
	[I.beerMug, 2, [{ listed: true }]],
	[I.fairyLights, 1],
	[I.queueCutter, 2],
	[I.basket, 1, [{ tradable: false }]],
	[I.colorBolt, 2, [{ equipped: true }]],
	[I.blueLightning, 2],
	[I.biohazard, 1],
	[I.crown, 1, [{ favourite: true }]],
	[I.blade, 1],
	[I.spaceWarp, 1, [{ inTrade: true }]],
	[I.reanimator, 1],
	[I.dna, 1],
	[I.energyBall, 2],
	[I.magicCircle, 1, [{ tradable: false }]],
	[I.dragon, 1, [{ equipped: true }]],
	[I.titaniumCrown, 1, [{ uncraftable: true }]],
	[I.dust, 4],
	[I.refined, 2],
	[I.fragment, 7],
	[I.chest, 1],
	[card(0), 2],
	[card(1), 1],
	[card(2), 1],
	[card(3), 1],
	[card(4), 1],
	[card(5), 1],
	[card(7), 1],
	[I.doubleXp, 2],
];

const NONE: Row[] = [
	[I.cookies, 1],
	[I.donuts, 1],
	[I.colorBolt, 1, [{ equipped: true }]],
	[I.energyBall, 1, [{ favourite: true }]],
	[I.dust, 1],
	[I.fragment, 2],
	[card(0), 1],
	[card(4), 1],
];

const past = (
	n: number,
	now: number,
	hoursAgo: number,
	blueprintId: string,
	destroyed: CraftItemDef[],
	result: CraftItemDef,
	quantity = 1
): CraftRecord => ({
	blueprintId,
	blueprintName:
		SAMPLE_BLUEPRINTS.find((b) => b.id === blueprintId)?.name ?? blueprintId,
	craftedAt: new Date(now - hoursAgo * HOUR).toISOString(),
	destroyed,
	id: `craft-${n}`,
	quantity,
	result,
	tradable: true,
});

const history = (now: number): CraftRecord[] => [
	past(
		5,
		now,
		3,
		"combine-uncommon",
		new Array(4).fill(I.donuts),
		I.blueLightning
	),
	past(4, now, 5, "refine-dust", new Array(3).fill(I.dust), I.refined),
	past(
		3,
		now,
		26,
		"legendary-forge",
		[...new Array(5).fill(I.dna), ...new Array(3).fill(I.refined)],
		I.dragon
	),
	past(2, now, 50, "grind-uncommon", [I.beerMug, I.escapeTicket], I.dust, 3),
	past(1, now, 170, "reroll-rare-trail", [I.blade, I.dust], I.colorBolt),
];

/** The sample player in one of the preview states (null: signed out). */
export function sampleState(
	now: number,
	state: SampleState
): CraftingState | null {
	if (state === "signed-out") {
		return null;
	}
	const empty = state === "none";
	// "limit": both limited blueprints are used up for today.
	const today: CraftingState["craftedToday"] =
		state === "limit"
			? { "legendary-forge": 3, "reroll-epic": 5 }
			: { "legendary-forge": 1 };
	return {
		craftedToday: empty ? {} : today,
		history: empty ? [] : history(now),
		inventory: build(empty ? NONE : READY, now),
		viewer: SAMPLE_VIEWER,
	};
}

/**
 * The "stale" state: Combine Rares was filled, then one of the picked items
 * was sold on the market in another tab. The sold item is no longer in the
 * inventory; the workbench still holds it in a slot.
 */
export const STALE_BLUEPRINT = "combine-rare";
export function staleItem(now: number): OwnedItem {
	return {
		...I.blade,
		acquiredAt: new Date(now - 90 * HOUR).toISOString(),
		equipped: false,
		favourite: false,
		id: "inv-sold",
		inTrade: false,
		listed: false,
		tradable: true,
		uncraftable: false,
	};
}

/** The sample player after one lock is taken off an item. */
export const sampleFree = (
	state: CraftingState,
	id: string,
	lock: FreeableLock
): CraftingState => ({
	...state,
	inventory: state.inventory.map((item) =>
		item.id === id ? freed(item, lock) : item
	),
});

/**
 * A small seeded generator for the sample roll, in [0, 1): one step of a
 * linear congruential generator. The server rolls for real.
 */
export function seededRoll(seed: number): number {
	const MODULUS = 2_147_483_647;
	const start = (Math.abs(Math.trunc(seed)) % (MODULUS - 1)) + 1;
	const mixed = (start * 48_271) % MODULUS;
	return ((mixed * 48_271) % MODULUS) / MODULUS;
}

/**
 * What the server would answer to a craft, made up for the preview: the
 * roll, the new inventory rows, the daily count and the history entry. The
 * inputs leave the inventory; the result arrives signed by the viewer.
 */
export function sampleCraft(
	blueprint: Blueprint,
	items: OwnedItem[],
	state: CraftingState,
	seed: number,
	craftedAt: string
): { record: CraftRecord; state: CraftingState } {
	const { output } = blueprint;
	const made: CraftItemDef =
		output.kind === "fixed"
			? output.item
			: (rollPool(poolFor(output, items), seededRoll(seed))?.item ??
				(items[0] as CraftItemDef));
	const quantity = output.kind === "fixed" ? output.quantity : 1;
	const tradable = resultTradable(items);
	const record: CraftRecord = {
		blueprintId: blueprint.id,
		blueprintName: blueprint.name,
		craftedAt,
		destroyed: items,
		id: `sample-craft-${seed}`,
		quantity,
		result: made,
		tradable,
	};
	const destroyed = new Set(items.map((item) => item.id));
	const added: OwnedItem[] = Array.from({ length: quantity }, (_, i) => ({
		...made,
		acquiredAt: craftedAt,
		craftedBy: state.viewer.name,
		equipped: false,
		favourite: false,
		id: `sample-made-${seed}-${i}`,
		inTrade: false,
		listed: false,
		tradable,
		uncraftable: false,
	}));
	const { craftedToday } = state;
	return {
		record,
		state: {
			...state,
			craftedToday:
				blueprint.dailyLimit === null
					? craftedToday
					: {
							...craftedToday,
							[blueprint.id]: (craftedToday[blueprint.id] ?? 0) + 1,
						},
			history: [record, ...state.history].slice(0, 8),
			inventory: [
				...added,
				...state.inventory.filter((item) => !destroyed.has(item.id)),
			],
		},
	};
}
