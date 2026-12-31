// "Shuffle" of a loadout preset (#2024): other items of the player in the slots
// they choose, picked with the fair RNG and saved like any pick. Nothing is
// used up, traded or changed: only loadout rows are written. Locked slots, the
// title, the medal, the pet, the hats and the MvM weapons (they wear down) are
// left alone.
import {
	layersOf,
	type PresetUndo,
	presetOfLayer,
	type ShufflePool,
} from "@hype/contracts/loadout-presets";
import { otherNameTagSlot } from "@hype/contracts/name-tags";
import {
	GameLoadoutRollModel,
	InventoryItemModel,
	LoadoutSlotModel,
	type mongoose,
	StoreItemModel,
} from "@hype/db";
import { randomInt } from "@hype/db/lib/fair";
import { loadoutSlotKeyOf } from "@hype/game-contract";

import { collectableClauses } from "../collectables";
import { InventoryError } from "../errors";
import { assertEquippableEffect } from "../item-text";
import type { Owner } from "../items";
import { rollSlotId } from "../loadout-random";
import {
	canRandomizeSlot,
	itemFitsSlot,
	SHOWN_LOADOUT_SLOTS,
} from "../loadout-slots";
import { NOT_WRAPPED } from "../wrapped";
import { changePresets, presetIn } from "./list";
import { keepForUndo } from "./undo";

type ClientSession = mongoose.ClientSession;
type ObjectId = mongoose.Types.ObjectId;

interface Candidate {
	copyId: ObjectId;
	item: {
		_id: ObjectId;
		function?: string | null;
		type?: string | null;
	};
}

/** The item a shuffle found for a slot. */
interface SlotPick {
	pick: Candidate;
	slot: number;
}

const canBeWorn = (item: Candidate["item"]): boolean => {
	try {
		assertEquippableEffect(
			item as Parameters<typeof assertEquippableEffect>[0]
		);
		return true;
	} catch {
		return false;
	}
};

/** One copy per item the player can wear, so a stack of one item is no likelier. */
async function candidates(
	{ userId }: Owner,
	from: ShufflePool,
	session: ClientSession
): Promise<Candidate[]> {
	const copies = await InventoryItemModel.find(
		{
			userId,
			...(from === "favourites" ? { favourite: true } : {}),
			...NOT_WRAPPED,
		},
		{ itemId: 1 },
		{ session }
	)
		.sort({ _id: 1 })
		.lean<{ _id: ObjectId; itemId: ObjectId }[]>();
	const first = new Map<string, ObjectId>();
	for (const { _id, itemId } of copies) {
		if (!first.has(String(itemId))) {
			first.set(String(itemId), _id);
		}
	}
	const items = await StoreItemModel.find(
		{ $nor: collectableClauses(), _id: { $in: [...first.keys()] } },
		null,
		{ session }
	)
		.sort({ _id: 1 })
		.lean<Candidate["item"][]>();
	return items.filter(canBeWorn).flatMap((item) => {
		const copyId = first.get(String(item._id));
		return copyId ? [{ copyId, item }] : [];
	});
}

/** The slots a shuffle can change. */
export const SHUFFLE_SLOTS = SHOWN_LOADOUT_SLOTS.filter(({ slot }) =>
	canRandomizeSlot(slot)
);

/**
 * A name tag slot nothing fitted (it is not in `inSlot`) keeps its saved tag:
 * the other name tag slot does not get that tag too (#5794).
 */
const withoutDoubleTag = (
	found: SlotPick[],
	inSlot: ReadonlyMap<number, string>,
	saved: ReadonlyMap<number, string>
): SlotPick[] =>
	found.filter(({ pick, slot }) => {
		const other = otherNameTagSlot(slot) ?? -1;
		return inSlot.has(other) || saved.get(other) !== String(pick.item._id);
	});

/**
 * Shuffles `slots` (all that can without them) of a preset or of one class of
 * it. A slot nothing fits stays as it is, and one item is in two slots only
 * when there are too few.
 */
export const shuffleLayer = (
	owner: Owner,
	layer: number,
	{ from, slots }: { from: ShufflePool; slots?: readonly number[] }
): Promise<PresetUndo & { shuffled: number }> =>
	changePresets(owner, async (list, session) => {
		const { steamId, userId } = owner;
		const id = presetOfLayer(layer);
		const preset = presetIn(list, id);
		const locked = new Set(preset.locks);
		const wanted = SHUFFLE_SLOTS.filter(
			({ slot }) => !(locked.has(slot) || (slots && !slots.includes(slot)))
		);
		const pool = await candidates(owner, from, session);
		// The other name tag slot can hold a tag that stays.
		const rows = await LoadoutSlotModel.find(
			{ itemId: { $ne: null }, preset: layer, userId },
			{ itemId: 1, slot: 1 },
			{ session }
		).lean();
		const saved = new Map(rows.map((row) => [row.slot, String(row.itemId)]));
		const refilled = new Set(wanted.map(({ slot }) => slot));
		const inSlot = new Map([...saved].filter(([slot]) => !refilled.has(slot)));
		const used = new Set<string>();
		const found: SlotPick[] = [];
		for (const def of wanted) {
			const partner = inSlot.get(otherNameTagSlot(def.slot) ?? -1);
			const fitting = pool.filter(
				({ item }) => itemFitsSlot(item, def) && String(item._id) !== partner
			);
			const unused = fitting.filter(({ item }) => !used.has(String(item._id)));
			const choices = unused.length > 0 ? unused : fitting;
			const pick =
				choices.length > 0 ? choices[randomInt(0, choices.length)] : null;
			if (pick) {
				used.add(String(pick.item._id));
				inSlot.set(def.slot, String(pick.item._id));
				found.push({ pick, slot: def.slot });
			}
		}
		const picks = withoutDoubleTag(found, inSlot, saved);
		if (picks.length === 0) {
			throw new InventoryError(
				409,
				"NOTHING_TO_SHUFFLE",
				from === "favourites"
					? "You have no favourites that fit these slots."
					: "You have no items that fit these slots."
			);
		}
		const undo = await keepForUndo(
			owner,
			list,
			layer === id ? layersOf(id) : [layer],
			session
		);
		await LoadoutSlotModel.bulkWrite(
			picks.map(({ pick, slot }) => ({
				updateOne: {
					filter: { preset: layer, slot, userId },
					update: {
						$set: {
							inventoryId: pick.copyId,
							itemId: pick.item._id,
							steamId,
						},
					},
					upsert: true,
				},
			})),
			{ session }
		);
		await GameLoadoutRollModel.deleteMany(
			{
				slot: {
					$in: picks.map(({ slot }) =>
						rollSlotId(layer, loadoutSlotKeyOf(slot) ?? "")
					),
				},
				userId,
			},
			{ session }
		);
		return { ...undo, shuffled: picks.length };
	});
