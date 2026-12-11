// Text item types (@hype/contracts/item-effects): the owner's own text of a
// blank item, the equip check of an item's function, and the function the
// game receives for every equipped text item.
//
// A player's text is shown to other players in game, so the server decides
// everything here: ownership of a copy, that the item is blank, and the
// shared checks (length, plain text, blocklist). The loadout snapshot checks
// the stored text again, so a rule tightened later also hides old texts.
import {
	effectiveEffectFunction,
	effectTextMessage,
	effectTextProblem,
	isValidEffectFunction,
	parseEffectFunction,
} from "@hype/contracts/item-effect-functions";
import type { ItemEffectSpec } from "@hype/contracts/item-effects";
import { itemEffectOf } from "@hype/contracts/item-effects";
import { normalizeItemText } from "@hype/contracts/item-text-rules";
import type { mongoose } from "@hype/db";
import { ItemTextModel } from "@hype/db";

import { InventoryError } from "./errors";
import type { Id, Owner } from "./items";
import { loadOwned } from "./items";

type ObjectId = mongoose.Types.ObjectId;

export interface ItemTextView {
	/** Whether the item is blank, so its owner writes the text. */
	editable: boolean;
	/** The function the game shows now ("" when nothing shows). */
	function: string;
	itemId: string;
	/** The owner's own text (null when they have none). */
	text: string | null;
}

/** Refuse to equip a text item whose function breaks the rules (bad data). */
export function assertEquippableEffect(item: {
	function?: string | null;
	type?: string | null;
}): void {
	const spec = itemEffectOf(item.type);
	if (spec && !isValidEffectFunction(spec, item.function)) {
		throw new InventoryError(
			400,
			"INVALID_ITEM_TEXT",
			"This item's text or colour is not allowed, so it cannot be equipped. Please tell staff."
		);
	}
}

const isBlank = (spec: ItemEffectSpec, fn: string | null | undefined) => {
	const parsed = parseEffectFunction(spec, fn);
	return parsed.ok && parsed.value.text === "" && spec.personal;
};

/** The text item behind an owned copy (throws for any other item). */
async function textItemOf(owner: Owner, inventoryId: Id) {
	const { item } = await loadOwned(owner, inventoryId);
	const spec = itemEffectOf(item.type);
	if (!spec) {
		throw new InventoryError(
			400,
			"NOT_A_TEXT_ITEM",
			"Only text items such as titles, tags and messages take your own text."
		);
	}
	return { item, spec };
}

/** The blank text item behind an owned copy (throws for any other item). */
async function blankItemOf(owner: Owner, inventoryId: Id) {
	const { item, spec } = await textItemOf(owner, inventoryId);
	if (!isBlank(spec, item.function)) {
		throw new InventoryError(
			400,
			"NOT_BLANK",
			"This item already has its own text. Only blank items take yours."
		);
	}
	return { item, spec };
}

function checkedText(spec: ItemEffectSpec, raw: string): string {
	const text = normalizeItemText(raw);
	const problem = effectTextProblem(spec, text);
	if (problem) {
		throw new InventoryError(
			400,
			"INVALID_TEXT",
			effectTextMessage(spec, problem)
		);
	}
	return text;
}

/** Set the owner's text of a blank item (by one of their copies). */
export async function setItemText(
	owner: Owner,
	inventoryId: Id,
	raw: string
): Promise<ItemTextView> {
	const { item, spec } = await blankItemOf(owner, inventoryId);
	const text = checkedText(spec, raw);
	await ItemTextModel.updateOne(
		{ itemId: item._id, userId: owner.userId },
		{
			$set: { text },
			$setOnInsert: { itemId: item._id, userId: owner.userId },
		},
		{ upsert: true }
	);
	return {
		editable: true,
		function: effectiveEffectFunction(spec, item.function, text),
		itemId: String(item._id),
		text,
	};
}

/** Remove the owner's text of a blank item. */
export async function clearItemText(
	owner: Owner,
	inventoryId: Id
): Promise<ItemTextView> {
	const { item } = await blankItemOf(owner, inventoryId);
	await ItemTextModel.deleteOne({ itemId: item._id, userId: owner.userId });
	return { editable: true, function: "", itemId: String(item._id), text: null };
}

/** What an owned text item shows, and the owner's own text of a blank one. */
export async function getItemText(
	owner: Owner,
	inventoryId: Id
): Promise<ItemTextView> {
	const { item, spec } = await textItemOf(owner, inventoryId);
	const editable = isBlank(spec, item.function);
	const row = editable
		? await ItemTextModel.findOne(
				{ itemId: item._id, userId: owner.userId },
				{ text: 1 }
			).lean()
		: null;
	const text = row?.text ?? null;
	return {
		editable,
		function: effectiveEffectFunction(spec, item.function, text),
		itemId: String(item._id),
		text,
	};
}

interface DefLike {
	_id: ObjectId | string;
	function?: string | null;
	type?: string | null;
}

/**
 * The function each text item of `defs` shows for `userId`, keyed by item id
 * (other items are left out). One read for the owner's texts.
 */
export async function effectFunctionsFor(
	userId: Id,
	defs: DefLike[],
	session?: mongoose.ClientSession
): Promise<Map<string, string>> {
	const effects = defs
		.map((def) => ({ def, spec: itemEffectOf(def.type) }))
		.filter((e): e is { def: DefLike; spec: ItemEffectSpec } =>
			Boolean(e.spec)
		);
	const out = new Map<string, string>();
	if (effects.length === 0) {
		return out;
	}
	const texts = await ItemTextModel.find(
		{ itemId: { $in: effects.map((e) => e.def._id) }, userId },
		{ itemId: 1, text: 1 },
		session ? { session } : {}
	).lean();
	const textOf = new Map(texts.map((t) => [String(t.itemId), t.text]));
	for (const { def, spec } of effects) {
		const id = String(def._id);
		out.set(id, effectiveEffectFunction(spec, def.function, textOf.get(id)));
	}
	return out;
}

/**
 * `defs` with the function the game must receive: text items carry their
 * effective `#RRGGBB|text` (or "" when nothing may show), other items are
 * returned unchanged. Every game read of an equipped item goes through this.
 */
export async function withEffectFunctions<T extends DefLike>(
	userId: Id,
	defs: T[],
	session?: mongoose.ClientSession
): Promise<T[]> {
	const fns = await effectFunctionsFor(userId, defs, session);
	if (fns.size === 0) {
		return defs;
	}
	return defs.map((def) => {
		const fn = fns.get(String(def._id));
		return fn === undefined ? def : { ...def, function: fn };
	});
}
