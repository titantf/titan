// Taking back a change of the loadout presets (#2024): what a delete, a copy, a
// shuffle or a clear replaced is kept for a week, as it was stored, and put back
// under the same numbers. An item that left the player since stays gone.
import {
	layersOf,
	PRESET_ID_MAX,
	type PresetUndo,
	presetOfLayer,
} from "@hype/contracts/loadout-presets";
import {
	GameLoadoutRollModel,
	LoadoutSlotModel,
	LoadoutUndoModel,
	type mongoose,
	ProfileModel,
	Tf2ActiveLoadoutModel,
	Tf2CreationModel,
} from "@hype/db";

import { takeOffPreset } from "../../tf2/creations/drafts";
import { forgetEquippedTitle } from "../../titles/equipped";
import { InventoryError } from "../errors";
import type { Owner } from "../items";
import { pruneLoadout, saveActivePreset } from "../loadout";
import { inWeaponSlots } from "../weapon-slots";
import { changePresets, type PresetEntry, type PresetList } from "./list";

type ClientSession = mongoose.ClientSession;
type ObjectId = mongoose.Types.ObjectId;

const UNDO_MS = 7 * 24 * 60 * 60 * 1000;

interface SlotRow {
	inventoryId?: ObjectId | null;
	itemId: ObjectId | null;
	preset: number;
	slot: number;
}
/** A row as it is stored, so a field added to it later is kept too. */
interface LookRow {
	class: string;
	creationId: ObjectId;
	preset: number;
	/** The saved loadout its unsaved picks began with (#2031). */
	savedId?: ObjectId | null;
}

/** What a copy of a TF2 look does not take along: it gets its own. */
export const LOOK_FIELDS = {
	__v: 0,
	_id: 0,
	createdAt: 0,
	updatedAt: 0,
	userId: 0,
} as const;
interface RollRow {
	inventoryId?: ObjectId | null;
	itemRef: string;
	slot: string;
}
interface ServerTie {
	at: Date;
	preset: number;
	serverId: string;
}

/** A deleted preset: its place in the list and what pointed at it. */
export interface DeletedPreset {
	active: boolean;
	entry: PresetEntry;
	place: number;
	servers: ServerTie[];
}

interface UndoState {
	deleted: DeletedPreset | null;
	layers: number[];
	looks: LookRow[];
	/**
	 * Whether the classes of these presets had picks of their own. A copy to a
	 * class switches that on, so its preset is here too (#4450).
	 */
	perClass: { id: number; perClass: boolean }[];
	rolls: RollRow[];
	slots: SlotRow[];
}

/** Rolls are kept under "<layer>:<slot key>". */
export const rollsOf = (layers: readonly number[]) => ({
	slot: { $regex: `^(${layers.join("|")}):` },
});

/** The layers that are a whole preset; only those have TF2 looks. */
const presetsIn = (layers: readonly number[]) =>
	layers.filter((layer) => layer <= PRESET_ID_MAX);

/** Keeps what `layers` hold now; call it before the change, in its transaction. */
export async function keepForUndo(
	owner: Owner,
	list: PresetList,
	layers: readonly number[],
	session: ClientSession,
	deleted: DeletedPreset | null = null
): Promise<PresetUndo> {
	const { userId } = owner;
	const presets = presetsIn(layers);
	const touched = new Set(layers.map(presetOfLayer));
	const slots = await LoadoutSlotModel.find(
		{ preset: { $in: layers }, userId },
		{ _id: 0, inventoryId: 1, itemId: 1, preset: 1, slot: 1 },
		{ session }
	).lean<SlotRow[]>();
	const looks = await Tf2ActiveLoadoutModel.find(
		{ preset: { $in: presets }, userId },
		LOOK_FIELDS,
		{ session }
	).lean<LookRow[]>();
	const rolls = await GameLoadoutRollModel.find(
		{ ...rollsOf(layers), userId },
		{ _id: 0, inventoryId: 1, itemRef: 1, slot: 1 },
		{ session }
	).lean<RollRow[]>();
	const state: UndoState = {
		deleted,
		layers: [...layers],
		looks,
		perClass: list.presets
			.filter(({ id }) => touched.has(id))
			.map(({ id, perClass }) => ({ id, perClass })),
		rolls,
		slots,
	};
	const [kept] = await LoadoutUndoModel.create(
		[{ expiresAt: new Date(Date.now() + UNDO_MS), state, userId }],
		{ session }
	);
	return { undoId: String(kept?._id) };
}

/** Takes everything out of `layers`: picks, rolls and, of a whole preset, its TF2 looks. */
export async function emptyLayers(
	owner: Owner,
	layers: readonly number[],
	session: ClientSession
): Promise<number> {
	const { userId } = owner;
	const slots = await LoadoutSlotModel.deleteMany(
		{ preset: { $in: layers }, userId },
		{ session }
	);
	let cleared = slots.deletedCount;
	// Unsaved picks that nothing wears any more go into the player's list.
	for (const preset of presetsIn(layers)) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one preset after the other
		cleared += await takeOffPreset(userId, preset, session);
	}
	await GameLoadoutRollModel.deleteMany(
		{ ...rollsOf(layers), userId },
		{ session }
	);
	return cleared;
}

/** Puts a deleted preset back in its place, with the servers it was tied to. */
async function putBack(
	owner: Owner,
	list: PresetList,
	{ active, entry, place, servers }: DeletedPreset,
	session: ClientSession
): Promise<void> {
	if (list.presets.some(({ id }) => id === entry.id)) {
		return;
	}
	// A class another preset took since stays with that one.
	const taken = new Set(list.presets.flatMap(({ classes }) => classes));
	list.presets.splice(Math.min(place, list.presets.length), 0, {
		...entry,
		classes: entry.classes.filter((one) => !taken.has(one)),
	});
	for (const { at, preset, serverId } of servers) {
		const path = `serverPresets.${serverId}`;
		// biome-ignore lint/performance/noAwaitInLoops: a handful of servers, one transaction
		await ProfileModel.updateOne(
			{ [path]: { $exists: false }, userId: owner.userId },
			{ $set: { [path]: { at, preset } } },
			{ session }
		);
	}
	if (active) {
		await saveActivePreset(owner, entry.id, session);
	}
}

/** Puts back what one change replaced. A second try finds nothing to do. */
export const undoPresetChange = (
	owner: Owner,
	undoId: string
): Promise<{ layers: number[] }> =>
	changePresets(owner, async (list, session) => {
		const { steamId, userId } = owner;
		const kept = await LoadoutUndoModel.findOneAndDelete(
			{ _id: undoId, expiresAt: { $gt: new Date() }, userId },
			{ session }
		).lean<{ state: UndoState } | null>();
		if (!kept) {
			throw new InventoryError(
				404,
				"UNDO_GONE",
				"This change cannot be taken back any more."
			);
		}
		const { deleted, layers, looks, perClass, rolls, slots } = kept.state;
		if (deleted) {
			await putBack(owner, list, deleted, session);
		}
		// A preset that was deleted since keeps nothing behind.
		const alive = new Set(list.presets.flatMap(({ id }) => layersOf(id)));
		const back = layers.filter((layer) => alive.has(layer));
		await emptyLayers(owner, back, session);
		for (const { id, perClass: before } of perClass) {
			const preset = list.presets.find((one) => one.id === id);
			if (preset) {
				preset.perClass = before;
			}
		}
		// Kept before the weapons had slot ids of their own (#5878).
		const rows = await inWeaponSlots(
			slots.filter(({ preset }) => alive.has(preset)),
			session
		);
		await LoadoutSlotModel.insertMany(
			rows.map((row) => ({ ...row, steamId, userId })),
			{ session }
		);
		const saved = new Set(
			(
				await Tf2CreationModel.distinct(
					"_id",
					{ _id: { $in: looks.map((look) => look.creationId) }, userId },
					{ session }
				)
			).map(String)
		);
		const worn = looks.filter(
			({ creationId, preset }) =>
				alive.has(preset) && saved.has(String(creationId))
		);
		await Tf2ActiveLoadoutModel.insertMany(
			worn.map((look) => ({ ...look, userId })),
			{ session }
		);
		// Unsaved picks that are worn again leave the player's list.
		await Tf2CreationModel.updateMany(
			{
				_id: { $in: worn.map(({ creationId }) => creationId) },
				draft: true,
				listed: true,
				userId,
			},
			{ $unset: { listed: 1 } },
			{ session }
		);
		await GameLoadoutRollModel.insertMany(
			rolls
				.filter(({ slot }) => alive.has(Number.parseInt(slot, 10)))
				.map((roll) => ({ ...roll, steamId, userId })),
			{ session }
		);
		// What was sold or traded in the meantime does not come back.
		const itemIds = slots.flatMap(({ itemId }) => (itemId ? [itemId] : []));
		if (itemIds.length > 0) {
			await pruneLoadout(userId, { itemIds, session });
		}
		forgetEquippedTitle(userId);
		return { layers: back };
	});
