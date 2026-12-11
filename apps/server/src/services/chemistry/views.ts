// Read side of Chemistry Sets: the bench, unopened sets and the shelf
// (GET /api/chemistry) and the views the mutations return.

import type {
	ChemistryCraftView,
	ChemistryOverview,
	ChemistryProgressView,
	ChemistrySetView,
} from "@hype/contracts/chemistry";
import type { ChemistryRarity } from "@hype/contracts/chemistry-rules";
import {
	CHEMISTRY_RULES,
	CHEMISTRY_SET_TYPE,
} from "@hype/contracts/chemistry-rules";
import {
	ChemistryRecipeModel,
	ChemistrySetProgressModel,
	InventoryItemModel,
	StoreItemModel,
} from "@hype/db";

import { toItemDefView } from "../inventory/catalog";
import type {
	ClientSession,
	Id,
	Owner,
	StoreItemDoc,
} from "../inventory/items";
import { countCopies } from "./copies";

/** Completed crafts shown on the shelf. */
export const SHELF_LIMIT = 24;

export interface ProgressDoc {
	_id: unknown;
	added: number;
	completedAt?: Date | null;
	craftedItemId?: unknown;
	needed: number;
	rarity: string;
	setItemId: unknown;
	startedAt?: Date | null;
	status: string;
	targetItemId: unknown;
	userId: unknown;
}

async function defsById(
	ids: unknown[],
	session?: ClientSession
): Promise<Map<string, StoreItemDoc>> {
	const unique = [...new Set(ids.filter(Boolean).map(String))];
	const defs = await StoreItemModel.find({ _id: { $in: unique } }, null, {
		session,
	}).lean<StoreItemDoc[]>();
	return new Map(defs.map((d) => [String(d._id), d]));
}

function defView(defs: Map<string, StoreItemDoc>, id: unknown) {
	const def = defs.get(String(id));
	if (!def) {
		throw new Error(`Chemistry: item definition ${String(id)} is missing`);
	}
	return toItemDefView(def);
}

/** One bench row with the owner's current copy counts. */
export async function toProgressView(
	owner: Owner,
	run: ProgressDoc,
	session?: ClientSession,
	defs?: Map<string, StoreItemDoc>
): Promise<ChemistryProgressView> {
	const map =
		defs ?? (await defsById([run.setItemId, run.targetItemId], session));
	const counts = await countCopies(owner, run.targetItemId as Id, session);
	return {
		added: run.added,
		eligible: counts.eligible,
		id: String(run._id),
		needed: run.needed,
		protectedCopies: counts.protectedCopies,
		rarity: run.rarity as ChemistryRarity,
		set: defView(map, run.setItemId),
		startedAt: (run.startedAt ?? new Date()).toISOString(),
		target: defView(map, run.targetItemId),
	};
}

/** One shelf row (a completed craft). */
export function toCraftView(
	run: ProgressDoc,
	defs: Map<string, StoreItemDoc>
): ChemistryCraftView {
	return {
		completedAt: (run.completedAt ?? new Date()).toISOString(),
		id: String(run._id),
		item: defView(defs, run.craftedItemId),
		rarity: run.rarity as ChemistryRarity,
		target: defView(defs, run.targetItemId),
	};
}

const blockOf = (
	running: boolean,
	full: boolean
): ChemistrySetView["blocked"] => {
	if (running) {
		return "ALREADY_ACTIVE";
	}
	return full ? "TOO_MANY_ACTIVE" : null;
};

/** Unopened sets in the inventory (one row each), with why one cannot start. */
async function unopenedSets(
	owner: Owner,
	active: ProgressDoc[]
): Promise<ChemistrySetView[]> {
	const setDefs = await StoreItemModel.find({ type: CHEMISTRY_SET_TYPE })
		.select({ _id: 1 })
		.lean();
	if (setDefs.length === 0) {
		return [];
	}
	const rows = await InventoryItemModel.find({
		itemId: { $in: setDefs.map((d) => d._id) },
		userId: owner.userId,
	})
		.sort({ _id: 1 })
		.limit(200)
		.lean();
	if (rows.length === 0) {
		return [];
	}
	const recipes = await ChemistryRecipeModel.find({
		setItemId: { $in: [...new Set(rows.map((r) => String(r.itemId)))] },
	}).lean();
	const recipeBySet = new Map(recipes.map((r) => [String(r.setItemId), r]));
	const defs = await defsById([
		...recipes.map((r) => r.setItemId),
		...recipes.map((r) => r.targetItemId),
	]);
	const running = new Set(
		active.map((a) => `${String(a.targetItemId)}:${a.rarity}`)
	);
	const full = active.length >= CHEMISTRY_RULES.maxActive;
	const views: ChemistrySetView[] = [];
	for (const row of rows) {
		const recipe = recipeBySet.get(String(row.itemId));
		if (!recipe) {
			continue;
		}
		const key = `${String(recipe.targetItemId)}:${recipe.rarity}`;
		views.push({
			blocked: blockOf(running.has(key), full),
			copiesNeeded: recipe.copiesNeeded,
			inventoryId: String(row._id),
			rarity: recipe.rarity as ChemistryRarity,
			set: defView(defs, recipe.setItemId),
			target: defView(defs, recipe.targetItemId),
		});
	}
	return views;
}

/** GET /api/chemistry: the bench, unopened sets and the shelf. */
export async function getOverview(owner: Owner): Promise<ChemistryOverview> {
	const active = await ChemistrySetProgressModel.find({
		status: "active",
		userId: owner.userId,
	})
		.sort({ _id: 1 })
		.lean<ProgressDoc[]>();
	const completed = await ChemistrySetProgressModel.find({
		status: "completed",
		userId: owner.userId,
	})
		.sort({ _id: -1 })
		.limit(SHELF_LIMIT)
		.lean<ProgressDoc[]>();
	const defs = await defsById([
		...active.flatMap((a) => [a.setItemId, a.targetItemId]),
		...completed.flatMap((c) => [c.targetItemId, c.craftedItemId]),
	]);
	const activeViews: ChemistryProgressView[] = [];
	for (const run of active) {
		// biome-ignore lint/performance/noAwaitInLoops: at most maxActive runs
		activeViews.push(await toProgressView(owner, run, undefined, defs));
	}
	return {
		active: activeViews,
		completed: completed.map((run) => toCraftView(run, defs)),
		unopened: await unopenedSets(owner, active),
	};
}

/** The unopened-set view of one inventory row (purchase and grant answers). */
export async function toSetView(
	inventoryId: Id,
	recipe: {
		copiesNeeded: number;
		rarity: string;
		setItemId: unknown;
		targetItemId: unknown;
	},
	session?: ClientSession
): Promise<ChemistrySetView> {
	const defs = await defsById([recipe.setItemId, recipe.targetItemId], session);
	return {
		blocked: null,
		copiesNeeded: recipe.copiesNeeded,
		inventoryId: String(inventoryId),
		rarity: recipe.rarity as ChemistryRarity,
		set: defView(defs, recipe.setItemId),
		target: defView(defs, recipe.targetItemId),
	};
}
