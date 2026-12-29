// `!crafting` (titantf/titan#1954): the Blueprints page in game. The menu picks
// the items as "Fill for me" does on the website, names each one, and crafts
// with exactly those. Picking items by hand stays on the website, and with it
// the trade-ups (#342): there the player chooses which ten items to give up.
import { createHash } from "node:crypto";

import { BLUEPRINT_SOURCE } from "@hype/contracts/blueprint-items";
import {
	freeableLock,
	lockOf,
	matches,
	type Picks,
	qualityRank,
	slotsOf,
	validatePicks,
} from "@hype/contracts/blueprint-rules";
import type {
	Blueprint,
	BlueprintInput,
	OwnedItem,
} from "@hype/contracts/blueprints";
import { plainText } from "@hype/contracts/colour-codes";
import { shinyName } from "@hype/contracts/shiny";

import { conflict, notFound, tooManyRequests } from "../../../lib/errors";
import { hitMongo } from "../../../lib/rate-limit";
import { craftBlueprint } from "../../blueprints/craft";
import { craftCopies } from "../../blueprints/inventory";
import { listBlueprints } from "../../blueprints/recipes";
import type { MenuPlayer, MenuRow, MenuScreen, PlayerMenu } from "./types";

const SITE = "/blueprints";
const TITLE = "Blueprints";

/** The website's limit (routes/blueprints.ts), on the same counter. */
const CRAFT_LIMIT = { key: "blueprints.craft", max: 30, windowMs: 60_000 };

/** What `screen.ts` leaves of a confirm text. No item name may be cut there. */
const CONFIRM_BYTES = 220;
/** Hex letters of the picks' mark: the action id has room for 63 characters. */
const MARK_LENGTH = 24;

const TRADE_UP_ROW: MenuRow = {
	id: SITE,
	kind: "site",
	text: "Trade up 10 items",
};

const PAGE = /^([rci]):([a-z0-9-]{1,40})$/;
const CRAFT_ACTION = /^craft:([a-z0-9-]{1,32}):([0-9a-f]{24})$/;

const countText = (count: number, one: string) =>
	`${count} ${count === 1 ? one : `${one}s`}`;

/* --------------------------------- picks ---------------------------------- */

const leftOf = ({ wear }: OwnedItem) => wear?.percent ?? 100;

/**
 * What may go in without the player picking it, in the order of the website's
 * "Fill for me" (apps/web components/blueprints/fill.ts): plain before Shiny,
 * the lowest quality, the most worn, the item owned most often, the newest.
 * Locked items, Mythic, Exotic and Legend weapons and those the player named
 * are never in it.
 */
function usableItems(inventory: readonly OwnedItem[]): OwnedItem[] {
	const owned = new Map<string, number>();
	for (const { itemId } of inventory) {
		owned.set(itemId, (owned.get(itemId) ?? 0) + 1);
	}
	return inventory
		.filter((item) => !(lockOf(item) || item.byHand))
		.sort(
			(a, b) =>
				Number(a.shiny ?? false) - Number(b.shiny ?? false) ||
				qualityRank(a.quality) - qualityRank(b.quality) ||
				leftOf(a) - leftOf(b) ||
				(owned.get(b.itemId) ?? 0) - (owned.get(a.itemId) ?? 0) ||
				b.acquiredAt.localeCompare(a.acquiredAt) ||
				a.id.localeCompare(b.id)
		);
}

interface Plan {
	blueprint: Blueprint;
	/** Picked items of one row of the recipe. */
	have: (input: BlueprintInput) => number;
	/** The picked items, in the order of the slots. */
	items: OwnedItem[];
	picks: Picks;
	/** Every slot has an item that the craft itself would take. */
	ready: boolean;
}

function planOf(
	blueprint: Blueprint,
	inventory: readonly OwnedItem[],
	usable: readonly OwnedItem[]
): Plan {
	const slots = slotsOf(blueprint);
	const used = new Set<string>();
	const picks: Picks = {};
	// A slot for one exact item picks before a slot that takes any weapon.
	const order = slots.toSorted(
		(a, b) => Number(!a.input.match.itemId) - Number(!b.input.match.itemId)
	);
	for (const { input, key } of order) {
		const item = usable.find((one) => !used.has(one.id) && matches(input, one));
		if (item) {
			picks[key] = item;
			used.add(item.id);
		}
	}
	return {
		blueprint,
		have: (input) =>
			slots.filter((slot) => slot.input === input && picks[slot.key]).length,
		items: slots.flatMap(({ key }) => picks[key] ?? []),
		picks,
		ready: validatePicks(blueprint, picks, inventory).ok,
	};
}

const inventoryOf = async ({ userId }: MenuPlayer): Promise<OwnedItem[]> =>
	(await craftCopies(userId)).map(({ item }) => item);

/** The recipes this menu crafts, and whether the website has trade-ups too. */
async function recipesNow() {
	const all = await listBlueprints();
	const recipes = all.filter(({ output }) => output.kind === "fixed");
	return { recipes, tradeUps: recipes.length < all.length };
}

async function loadPlan(player: MenuPlayer, id: string) {
	const [{ recipes }, inventory] = await Promise.all([
		recipesNow(),
		inventoryOf(player),
	]);
	const blueprint = recipes.find((one) => one.id === id);
	if (!blueprint) {
		throw notFound("That recipe is no longer there.");
	}
	const plan = planOf(blueprint, inventory, usableItems(inventory));
	return { inventory, plan };
}

/* --------------------------------- texts ---------------------------------- */

function makesText({ output }: Blueprint): string {
	return output.kind === "fixed"
		? countText(output.quantity, plainText(output.item.name))
		: "1 random item";
}

/** "Repair Kit", "3 Repair Kits": a menu row has no room for the full name. */
function shortName({ name, output }: Blueprint): string {
	if (output.kind !== "fixed") {
		return name;
	}
	const kit = plainText(output.item.name).replace("Weapon ", "");
	return output.quantity === 1 ? kit : countText(output.quantity, kit);
}

/** "53% Giant Heavy's Minigun": the durability left, then the name. */
function itemText({ name, shiny, wear }: OwnedItem): string {
	const shown = shinyName(shiny, plainText(name));
	return wear ? `${wear.percent}% ${shown}` : shown;
}

/** Every item by name, or a pointer to the full list when they do not fit. */
function confirmText({ blueprint, items }: Plan): string {
	const rest = `You get ${makesText(blueprint)}. It costs no credits or gems.`;
	const named = `Used up for good: ${items.map(itemText).join(", ")}. ${rest}`;
	return Buffer.byteLength(named) <= CONFIRM_BYTES
		? named
		: `All ${items.length} items in the list you just saw are used up for good. ${rest}`;
}

/**
 * Marks what the player was shown: the copies, their names and their wear, and
 * the result. When any of it is different by the time of the confirm, the mark
 * is too, and nothing is crafted.
 */
const markOf = ({ blueprint, items }: Plan): string =>
	createHash("sha256")
		.update(
			JSON.stringify([
				makesText(blueprint),
				...items.map(({ id, name, wear }) => [id, name, wear?.left ?? null]),
			])
		)
		.digest("hex")
		.slice(0, MARK_LENGTH);

/* --------------------------------- pages ---------------------------------- */

function recipeRow({ blueprint, items, ready }: Plan): MenuRow {
	const state = ready
		? "Ready"
		: `${items.length} of ${slotsOf(blueprint).length}`;
	return {
		id: `r:${blueprint.id}`,
		kind: "page",
		text: `${state}: ${shortName(blueprint)}`,
	};
}

/** What can be made now, then what the player has the blueprint of. */
function rankOf({ blueprint, have, ready }: Plan): number {
	if (ready) {
		return 0;
	}
	const own = blueprint.inputs.some(
		(input) => input.match.itemId && have(input) > 0
	);
	return own ? 1 : 2;
}

async function firstPage(player: MenuPlayer): Promise<MenuScreen> {
	const [{ recipes, tradeUps }, inventory] = await Promise.all([
		recipesNow(),
		inventoryOf(player),
	]);
	const usable = usableItems(inventory);
	const plans = recipes
		.map((blueprint) => planOf(blueprint, inventory, usable))
		.sort((a, b) => rankOf(a) - rankOf(b));
	return {
		rows: [...plans.map(recipeRow), ...(tradeUps ? [TRADE_UP_ROW] : [])],
		site: SITE,
		text:
			plans.length === 0
				? ["There is nothing to craft right now."]
				: [
						"Make weapon kits out of a blueprint and spare custom weapons.",
						"The numbers are the parts you have.",
					],
		title: TITLE,
	};
}

function needText(input: BlueprintInput, have: number): string {
	const what = input.item ? "blueprint" : "custom weapon";
	return `${have} of ${countText(input.count, what)}`;
}

/** Why a recipe is short of parts although the player owns more that fit. */
function keptText({ blueprint }: Plan, inventory: readonly OwnedItem[]) {
	const kept = inventory.filter(
		(item) =>
			(freeableLock(item) || (item.byHand && !lockOf(item))) &&
			blueprint.inputs.some((input) => matches(input, item))
	).length;
	return kept === 0
		? ""
		: `${kept} more kept safe: equipped, favourite, in a trade, named or very rare.`;
}

function recipePage(plan: Plan, inventory: readonly OwnedItem[]): MenuScreen {
	const { blueprint, have, ready } = plan;
	const noBlueprint = blueprint.inputs.some(
		(input) => input.item && have(input) < input.count
	);
	const page = `r:${blueprint.id}`;
	return {
		page,
		rows: [
			...blueprint.inputs.map(
				(input, at): MenuRow => ({
					gap: at === blueprint.inputs.length - 1,
					id: "",
					kind: "info",
					text: needText(input, have(input)),
				})
			),
			{
				id: `c:${blueprint.id}`,
				kind: "page",
				off: !ready,
				text: ready ? "See the items, then craft" : "Not enough parts yet",
			},
		],
		site: `${SITE}/${blueprint.id}`,
		text: [
			`You get ${makesText(blueprint)}.`,
			blueprint.description,
			noBlueprint ? `The blueprint drops ${BLUEPRINT_SOURCE}.` : "",
			ready ? "" : keptText(plan, inventory),
		],
		title: `${TITLE} -> ${shortName(blueprint)}`,
	};
}

/** Every item that would be used up, then the row that crafts. */
function confirmPage(plan: Plan, inventory: readonly OwnedItem[]): MenuScreen {
	const { blueprint, items, ready } = plan;
	if (!ready) {
		return recipePage(plan, inventory);
	}
	return {
		rows: [
			...items.map(
				(item, at): MenuRow => ({
					gap: at === items.length - 1,
					id: `i:${item.id}`,
					kind: "page",
					text: itemText(item),
				})
			),
			{
				confirm: confirmText(plan),
				id: `craft:${blueprint.id}:${markOf(plan)}`,
				kind: "act",
				text: `Craft ${shortName(blueprint)}`,
				yes: "Craft",
			},
		],
		site: `${SITE}/${blueprint.id}`,
		text: [
			`These ${items.length} items are used up for good.`,
			"The % is the durability left. Pick an item to see its stats.",
		],
		title: `${TITLE} -> ${shortName(blueprint)}`,
	};
}

/** One of the player's own items, to see what would be lost. */
async function itemPage(player: MenuPlayer, id: string): Promise<MenuScreen> {
	const item = (await inventoryOf(player)).find((one) => one.id === id);
	if (!item) {
		throw notFound("You no longer have that item.");
	}
	const { name, quality, shiny, stats = [], wear } = item;
	return {
		rows: [],
		site: SITE,
		text: [
			`${shinyName(shiny, plainText(name))} (${quality})`,
			wear ? `Durability left: ${wear.left} of ${wear.max}` : "",
			stats.map(({ text }) => text).join("\n"),
		],
		title: `${TITLE} -> Item`,
	};
}

/* --------------------------------- action --------------------------------- */

async function craft(player: MenuPlayer, action: string) {
	const [, id, mark] = CRAFT_ACTION.exec(action) ?? [];
	if (!(id && mark)) {
		throw notFound("That is no longer there.");
	}
	const { count } = await hitMongo(
		`${CRAFT_LIMIT.key}:u:${player.actor.id}`,
		CRAFT_LIMIT.windowMs
	);
	if (count > CRAFT_LIMIT.max) {
		throw tooManyRequests("You craft too fast. Try again in a minute.");
	}
	const { plan } = await loadPlan(player, id);
	if (!plan.ready || markOf(plan) !== mark) {
		throw conflict(
			"Your items changed, so nothing was crafted. Check the list and try again."
		);
	}
	// Exactly these copies: the craft checks each one again in its transaction.
	const { message } = await craftBlueprint(
		{ steamId: player.steamId, userId: player.userId },
		{
			blueprintId: id,
			inputs: Object.fromEntries(
				Object.entries(plan.picks).map(([key, item]) => [key, item.id])
			),
		}
	);
	return { message, page: `r:${id}` };
}

export const craftingMenu: PlayerMenu = {
	act: (player, { action }) => craft(player, action),
	screen: async (player, page) => {
		if (page === "") {
			return firstPage(player);
		}
		const [, kind, id] = PAGE.exec(page) ?? [];
		if (!id) {
			throw notFound();
		}
		if (kind === "i") {
			return itemPage(player, id);
		}
		const { inventory, plan } = await loadPlan(player, id);
		return kind === "c"
			? confirmPage(plan, inventory)
			: recipePage(plan, inventory);
	},
};
