// What one loadout slot holds, for other classes and presets (#7004): "Use on
// all classes", "Choose classes" and "Take it off" of a titan.tf item. Only that
// slot changes, and a preset keeps whether its classes differ: one with one set
// for all classes takes an item only for all of them.
import {
	type CopySlotBody,
	layersOf,
	loadoutLayer,
	PRESET_CLASS_MAX,
	type PresetUndo,
	presetOfLayer,
} from "@hype/contracts/loadout-presets";
import { otherNameTagSlot } from "@hype/contracts/name-tags";
import { weaponOfSlotId } from "@hype/contracts/weapon-loadout";
import {
	GameLoadoutRollModel,
	LoadoutSlotModel,
	type mongoose,
} from "@hype/db";
import { loadoutSlotKeyOf } from "@hype/game-contract";

import {
	dropShuffled,
	rollOwnerOf,
	touchLoadout,
} from "../../game/items/rolls";
import { rerollDoubledTag } from "../../game/items/web-picks";
import { forgetEquippedTitle } from "../../titles/equipped";
import { InventoryError } from "../errors";
import type { Owner } from "../items";
import { assertSlot } from "../loadout";
import { rollSlotId } from "../loadout-random";
import { isExactCopySlot } from "../pets/pet-slot";
import { partnerSlots, slotGroup } from "../slot-choice";
import {
	changePresets,
	type PresetEntry,
	type PresetList,
	presetIn,
	shownLayers,
} from "./list";
import { keepForUndo } from "./undo";

type ClientSession = mongoose.ClientSession;
type ObjectId = mongoose.Types.ObjectId;

interface Pick {
	inventoryId?: ObjectId | null;
	itemId: ObjectId | null;
}
interface SlotRow extends Pick {
	preset: number;
}

/** What one preset gets: its layers that take the pick, and those that lose theirs. */
interface Change {
	empty: number[];
	put: number[];
}

/** What is saved of a slot, by layer. */
interface Saved {
	/** Layers that have the same tag or hat in the other slot it goes in. */
	doubled: ReadonlySet<number>;
	rows: ReadonlyMap<number, SlotRow>;
}

/** The same copy with the same look, or both "Random Item". */
const samePick = (a: Pick, b: Pick) =>
	String(a.itemId) === String(b.itemId) &&
	String(a.inventoryId ?? "") === String(b.inventoryId ?? "");

/** The same item; in a slot of one exact copy the very same copy. */
const sameItem = (slot: number, a: Pick, b: Pick) =>
	isExactCopySlot(slot)
		? samePick(a, b)
		: String(a.itemId) === String(b.itemId);

/** Where else a layer can have the same name tag or mini hat; null for other slots. */
const partnerOf = (slot: number, { inventoryId, itemId }: Pick) =>
	inventoryId && itemId
		? partnerSlots(slot, { _id: inventoryId, itemId })
		: null;

/** What one preset changes; both lists are empty when it has it that way. */
function changeOf(
	preset: PresetEntry,
	slot: number,
	pick: Pick,
	classes: readonly number[],
	{ doubled, rows }: Saved
): Change {
	const { id, perClass } = preset;
	const has = (layer: number) => {
		const row = rows.get(layer);
		return row !== undefined && samePick(row, pick);
	};
	if (classes.length === 0) {
		const worn = shownLayers(preset).filter((layer) => {
			const row = rows.get(layer);
			return row !== undefined && sameItem(slot, row, pick);
		});
		return { empty: worn, put: [] };
	}
	const holds = (layer: number) => rows.has(layer) || doubled.has(layer);
	const own = layersOf(id).filter((layer) => layer !== id && holds(layer));
	if (classes.length === PRESET_CLASS_MAX) {
		return { empty: perClass ? own : [], put: has(id) ? [] : [id] };
	}
	if (!perClass) {
		return { empty: [], put: [] };
	}
	const chosen = classes.map((cls) => loadoutLayer(id, cls));
	return has(id)
		? { empty: chosen.filter(holds), put: [] }
		: { empty: [], put: chosen.filter((layer) => !has(layer)) };
}

/** What is in the slot: in this layer, or for a class without a pick everyone's. */
async function pickIn(
	userId: ObjectId,
	from: number,
	slot: number,
	session: ClientSession
): Promise<SlotRow> {
	const rows = await LoadoutSlotModel.find(
		{ preset: { $in: [from, presetOfLayer(from)] }, slot, userId },
		{ _id: 0, inventoryId: 1, itemId: 1, preset: 1 },
		{ session }
	).lean<SlotRow[]>();
	const pick = rows.find(({ preset }) => preset === from) ?? rows[0];
	if (!pick) {
		throw new InventoryError(
			409,
			"SLOT_EMPTY",
			"There is nothing in this slot any more."
		);
	}
	return pick;
}

/** Saves the changes of all presets; what they replace is kept before. */
async function save(
	owner: ReturnType<typeof rollOwnerOf>,
	slot: number,
	pick: SlotRow,
	changes: readonly Change[],
	session: ClientSession
): Promise<void> {
	const { steamId, userId } = owner;
	const key = loadoutSlotKeyOf(slot) ?? "";
	const put = changes.flatMap((change) => change.put);
	const layers = [...put, ...changes.flatMap(({ empty }) => empty)];
	await LoadoutSlotModel.deleteMany(
		{ preset: { $in: layers }, slot, userId },
		{ session }
	);
	// The one copy of a tag or hat leaves the other slot it was in.
	const { inventoryId, itemId } = pick;
	const partner = partnerOf(slot, pick);
	if (partner) {
		await LoadoutSlotModel.deleteMany(
			{ ...partner, preset: { $in: layers }, userId },
			{ session }
		);
	}
	const chosenAt = new Date();
	await LoadoutSlotModel.insertMany(
		put.map((preset) => ({
			chosenAt,
			...(inventoryId ? { inventoryId } : {}),
			itemId,
			preset,
			slot,
			steamId,
			userId,
		})),
		{ session }
	);
	// A "Random Item" shows what it shows now until the next roll.
	const roll = itemId
		? null
		: await GameLoadoutRollModel.findOne(
				{ slot: rollSlotId(pick.preset, key), userId },
				{ _id: 0, inventoryId: 1, itemRef: 1 },
				{ session }
			).lean();
	await GameLoadoutRollModel.deleteMany(
		{ slot: { $in: layers.map((layer) => rollSlotId(layer, key)) }, userId },
		{ session }
	);
	await GameLoadoutRollModel.insertMany(
		roll
			? put.map((layer) => ({
					...roll,
					slot: rollSlotId(layer, key),
					steamId,
					userId,
				}))
			: [],
		{ session }
	);
	const tag = otherNameTagSlot(slot) !== null;
	for (const layer of layers) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one layer after the other
		await dropShuffled(userId, presetOfLayer(layer), layer, key, session);
		if (tag) {
			await rerollDoubledTag(owner, layer, session);
		}
	}
}

/** The presets to change, each once; PRESET_NOT_FOUND when one is gone. */
const presetsOf = (list: PresetList, ids: readonly number[]) =>
	[...new Set(ids)].map((id) => presetIn(list, id));

export async function copySlot(
	web: Owner,
	{ classes, from, presets, slot }: CopySlotBody
): Promise<PresetUndo> {
	assertSlot(from, slot);
	// A weapon slot is of one class (#5878); it has a menu of its own.
	if (weaponOfSlotId(slot) !== null) {
		throw new InventoryError(400, "INVALID_SLOT", "Invalid loadout slot.");
	}
	const owner = rollOwnerOf(web);
	const chosen = [...new Set(classes)];
	const undo = await changePresets(owner, async (list, session) => {
		const { userId } = owner;
		presetIn(list, presetOfLayer(from));
		const targets = presetsOf(list, presets);
		const pick = await pickIn(userId, from, slot, session);
		const layers = targets.flatMap(({ id }) => layersOf(id));
		const rows = await LoadoutSlotModel.find(
			{ preset: { $in: layers }, slot, userId },
			{ _id: 0, inventoryId: 1, itemId: 1, preset: 1 },
			{ session }
		).lean<SlotRow[]>();
		const partner = partnerOf(slot, pick);
		const saved: Saved = {
			doubled: new Set(
				partner
					? await LoadoutSlotModel.distinct(
							"preset",
							{ ...partner, preset: { $in: layers }, userId },
							{ session }
						)
					: []
			),
			rows: new Map(rows.map((row) => [row.preset, row])),
		};
		const changes = targets
			.map((preset) => ({
				...changeOf(preset, slot, pick, chosen, saved),
				id: preset.id,
			}))
			.filter(({ empty, put }) => empty.length + put.length > 0);
		if (changes.length === 0) {
			throw new InventoryError(
				409,
				"NOTHING_TO_CHANGE",
				"Those classes have it that way already."
			);
		}
		const kept = await keepForUndo(
			owner,
			list,
			changes.flatMap(({ id }) => layersOf(id)),
			session,
			{ only: slotGroup(slot) }
		);
		await save(owner, slot, pick, changes, session);
		return kept;
	});
	forgetEquippedTitle(owner.userId);
	await touchLoadout(owner.steamId, new Date());
	return undo;
}
