// Changes of the loadout presets themselves (#2024): add, name, duplicate, put
// in order, copy, clear and delete. What replaces or removes picks can be taken
// back (./undo.ts).
import {
	type ChangePresetBody,
	classOfLayer,
	type LoadoutPresetView,
	layersOf,
	PRESET_ID_MAX,
	PRESET_NAME_MAX,
	PRESETS_GUARD,
	type PresetMoment,
	type PresetUndo,
	presetNameFits,
	presetNameKey,
	presetNameOf,
	presetOfLayer,
} from "@hype/contracts/loadout-presets";
import {
	isMiniHatSlot,
	MINI_HAT_SLOT_IDS,
} from "@hype/contracts/mini-hat-type";
import { otherNameTagSlot } from "@hype/contracts/name-tags";
import { weaponOfSlotId } from "@hype/contracts/weapon-loadout";
import {
	GameLoadoutRollModel,
	LoadoutSlotModel,
	type mongoose,
	ProfileModel,
	Tf2ActiveLoadoutModel,
} from "@hype/db";
import { loadoutSlotKeyOf } from "@hype/game-contract";

import { rerollDoubledTag } from "../../game/items/web-picks";
import { forgetEquippedTitle } from "../../titles/equipped";
import { InventoryError } from "../errors";
import type { Owner } from "../items";
import { saveActivePreset } from "../loadout";
import { rollSlotId } from "../loadout-random";
import { serverPresetsOf } from "../loadout-servers";
import { canRandomizeSlot, LOADOUT_SLOT_BY_ID } from "../loadout-slots";
import { inWeaponSlots } from "../weapon-slots";
import {
	allowedPresetName,
	changePresets,
	newPreset,
	type PresetEntry,
	type PresetList,
	presetIn,
	presetView,
} from "./list";
import { emptyLayers, keepForUndo, LOOK_FIELDS, rollsOf } from "./undo";

type ClientSession = mongoose.ClientSession;

/** A new preset at the end, or right behind `after`. */
function insertPreset(list: PresetList, after?: number): PresetEntry {
	if (list.presets.length >= PRESETS_GUARD || list.nextId > PRESET_ID_MAX) {
		throw new InventoryError(
			409,
			"TOO_MANY_PRESETS",
			"You have so many presets that no more fit. Delete one first."
		);
	}
	const preset = newPreset(list.nextId);
	list.nextId += 1;
	const place = list.presets.findIndex(({ id }) => id === after);
	list.presets.splice(place < 0 ? list.presets.length : place + 1, 0, preset);
	return preset;
}

export const addPreset = (
	owner: Owner,
	name?: string | null
): Promise<LoadoutPresetView> =>
	changePresets(owner, (list) => {
		const preset = insertPreset(list);
		if (name) {
			preset.name = allowedPresetName(list, name, preset.id);
		}
		return presetView(preset);
	});

export const changePreset = (
	owner: Owner,
	id: number,
	change: ChangePresetBody
): Promise<LoadoutPresetView> =>
	changePresets(owner, (list) => {
		const preset = presetIn(list, id);
		if (change.name !== undefined) {
			preset.name =
				change.name === null ? null : allowedPresetName(list, change.name, id);
		}
		if (change.classes) {
			const classes = new Set(change.classes);
			// A class takes one preset by itself, so the last choice wins.
			for (const other of list.presets) {
				other.classes = other.classes.filter((one) => !classes.has(one));
			}
			preset.classes = [...classes].sort((a, b) => a - b);
		}
		if (change.locks) {
			preset.locks = [...new Set(change.locks)]
				.filter(
					(slot) => LOADOUT_SLOT_BY_ID.has(slot) && canRandomizeSlot(slot)
				)
				.sort((a, b) => a - b);
		}
		preset.perClass = change.perClass ?? preset.perClass;
		if (change.shuffle !== undefined) {
			preset.shuffle = change.shuffle;
		}
		return presetView(preset);
	});

/** The order the player dragged them in; one the page did not know goes last. */
export const orderPresets = (
	owner: Owner,
	ids: readonly number[]
): Promise<{ ids: number[] }> =>
	changePresets(owner, (list) => {
		const place = new Map(ids.map((id, i) => [id, i]));
		const at = ({ id }: PresetEntry) => place.get(id) ?? ids.length;
		list.presets.sort((a, b) => at(a) - at(b));
		return { ids: list.presets.map(({ id }) => id) };
	});

/** On which moment a random preset is taken; null never. */
export const setRandomPreset = (
	owner: Owner,
	when: PresetMoment | null
): Promise<{ when: PresetMoment | null }> =>
	changePresets(owner, (list) => {
		list.randomPreset = when;
		return { when };
	});

/** Copies the picks and rolls of one layer into an emptied one. */
async function copyLayer(
	owner: Owner,
	from: number,
	to: number,
	session: ClientSession
): Promise<void> {
	const { steamId, userId } = owner;
	const all = await LoadoutSlotModel.find(
		{ preset: from, userId },
		{ _id: 0, inventoryId: 1, itemId: 1, slot: 1 },
		{ session }
	).lean();
	// The MvM weapons are kept with the whole preset: their slots name a class.
	const whole = classOfLayer(from) === 0 && classOfLayer(to) === 0;
	const rows = (await inWeaponSlots(all, session)).filter(
		({ slot }) => whole || weaponOfSlotId(slot) === null
	);
	const chosenAt = new Date();
	await LoadoutSlotModel.insertMany(
		rows.map((row) => ({ ...row, chosenAt, preset: to, steamId, userId })),
		{ session }
	);
	const rolls = await GameLoadoutRollModel.find(
		{ ...rollsOf([from]), userId },
		{ _id: 0, inventoryId: 1, itemRef: 1, slot: 1 },
		{ session }
	).lean();
	await GameLoadoutRollModel.insertMany(
		rolls.map((roll) => ({
			...roll,
			slot: roll.slot.replace(`${from}:`, `${to}:`),
			steamId,
			userId,
		})),
		{ session }
	);
}

/** Copies all of a preset into an emptied one: every class, and the TF2 looks. */
async function copyWhole(
	owner: Owner,
	from: PresetEntry,
	to: PresetEntry,
	session: ClientSession
): Promise<void> {
	const target = layersOf(to.id);
	for (const [i, layer] of layersOf(from.id).entries()) {
		// biome-ignore lint/performance/noAwaitInLoops: one transaction, one layer after the other
		await copyLayer(owner, layer, target[i] ?? to.id, session);
	}
	const looks = await Tf2ActiveLoadoutModel.find(
		{ preset: from.id, userId: owner.userId },
		LOOK_FIELDS,
		{ session }
	).lean();
	await Tf2ActiveLoadoutModel.insertMany(
		looks.map((look) => ({ ...look, preset: to.id, userId: owner.userId })),
		{ session }
	);
	to.perClass = from.perClass;
}

/** "Medic 2" for a copy of "Medic", within the room a name has. */
function copyName(list: PresetList, name: string): string {
	const used = new Set(
		list.presets.map((one) => presetNameKey(presetNameOf(one)))
	);
	for (let n = 2; ; n += 1) {
		const end = ` ${n}`;
		const kept = [...name].slice(0, PRESET_NAME_MAX - end.length);
		while (!presetNameFits(kept.join("") + end)) {
			kept.pop();
		}
		const next = kept.join("") + end;
		if (!used.has(presetNameKey(next))) {
			return next;
		}
	}
}

export const duplicatePreset = (
	owner: Owner,
	id: number
): Promise<LoadoutPresetView> =>
	changePresets(owner, async (list, session) => {
		const from = presetIn(list, id);
		const name = copyName(list, presetNameOf(from));
		const to = insertPreset(list, id);
		to.name = name;
		to.locks = [...from.locks];
		to.shuffle = from.shuffle;
		await copyWhole(owner, from, to, session);
		return presetView(to);
	});

/**
 * Copies a class to other classes, or a preset to other presets. The target
 * gets the same picks; a class copied to everyone only changes the slots in
 * which that class has a pick of its own.
 */
export const copyPreset = (
	owner: Owner,
	from: number,
	to: readonly number[]
): Promise<PresetUndo> =>
	changePresets(owner, async (list, session) => {
		const targets = [...new Set(to)].filter((layer) => layer !== from);
		const source = presetIn(list, presetOfLayer(from));
		const wholeSource = classOfLayer(from) === 0;
		const changed = targets.flatMap((layer) =>
			wholeSource && classOfLayer(layer) === 0 ? layersOf(layer) : [layer]
		);
		for (const layer of targets) {
			presetIn(list, presetOfLayer(layer));
		}
		const undo = await keepForUndo(owner, list, changed, session);
		for (const layer of targets) {
			const target = presetIn(list, presetOfLayer(layer));
			if (classOfLayer(layer) !== 0) {
				// biome-ignore-start lint/performance/noAwaitInLoops: one transaction, one target after the other
				await emptyLayers(owner, [layer], session);
				await copyLayer(owner, from, layer, session);
				target.perClass = true;
			} else if (wholeSource) {
				await emptyLayers(owner, layersOf(layer), session);
				await copyWhole(owner, source, target, session);
			} else {
				await copyOver(owner, from, layer, session);
				// biome-ignore-end lint/performance/noAwaitInLoops: one transaction, one target after the other
			}
		}
		forgetEquippedTitle(owner.userId);
		return undo;
	});

/**
 * The picks of a class become everyone's; the other slots stay as they are. One
 * name tag is never in both name tag slots and one mini hat copy never in two
 * hat slots, so what the class brings leaves the slot everyone had it in
 * (#5847). A shuffle shown in a changed slot ends, as it does for a pick (#5846),
 * and a "Random Item" that shows the tag of the other side rolls again.
 */
async function copyOver(
	owner: Owner,
	from: number,
	to: number,
	session: ClientSession
): Promise<void> {
	const { userId } = owner;
	const picks = await LoadoutSlotModel.find(
		{ preset: from, userId },
		{ _id: 0, inventoryId: 1, itemId: 1, slot: 1 },
		{ session }
	).lean();
	const hats = picks.flatMap(({ inventoryId, slot }) =>
		inventoryId && isMiniHatSlot(slot) ? [inventoryId] : []
	);
	const tags = picks.flatMap(({ itemId, slot }) => {
		const other = otherNameTagSlot(slot);
		return itemId && other !== null ? [{ itemId, slot: other }] : [];
	});
	await LoadoutSlotModel.deleteMany(
		{
			$or: [
				{ slot: { $in: picks.map(({ slot }) => slot) } },
				{ inventoryId: { $in: hats }, slot: { $in: [...MINI_HAT_SLOT_IDS] } },
				...tags,
			],
			preset: to,
			userId,
		},
		{ session }
	);
	const rolls = await GameLoadoutRollModel.distinct(
		"slot",
		{ ...rollsOf([from]), userId },
		{ session }
	);
	await GameLoadoutRollModel.deleteMany(
		{
			slot: {
				$in: [
					...rolls.map((s) => s.replace(`${from}:`, `${to}:`)),
					...picks.map(({ slot }) =>
						rollSlotId(to, loadoutSlotKeyOf(slot) ?? "")
					),
				],
			},
			userId,
		},
		{ session }
	);
	await copyLayer(owner, from, to, session);
	await rerollDoubledTag(owner, to, session);
}

/** Empties a preset with all its classes, or one class of it. */
export const clearLayer = (
	owner: Owner,
	layer: number
): Promise<PresetUndo & { cleared: number }> =>
	changePresets(owner, async (list, session) => {
		presetIn(list, presetOfLayer(layer));
		const layers = classOfLayer(layer) === 0 ? layersOf(layer) : [layer];
		const undo = await keepForUndo(owner, list, layers, session);
		const cleared = await emptyLayers(owner, layers, session);
		forgetEquippedTitle(owner.userId);
		return { ...undo, cleared };
	});

/** Deletes a preset. The one before it is in use then; the last one stays. */
export const deletePreset = (
	owner: Owner,
	id: number
): Promise<PresetUndo & { activePreset: number }> =>
	changePresets(owner, async (list, session) => {
		const { userId } = owner;
		const entry = presetIn(list, id);
		if (list.presets.length === 1) {
			throw new InventoryError(
				409,
				"LAST_PRESET",
				"You need at least one preset."
			);
		}
		const profile = await ProfileModel.findOne(
			{ userId },
			{ "gameSettings.loadoutPreset": 1, serverPresets: 1 },
			{ session }
		).lean();
		const current = profile?.gameSettings?.loadoutPreset ?? 0;
		const links = (profile?.serverPresets ?? {}) as Record<
			string,
			{ at: Date; preset: number }
		>;
		const servers = Object.entries(serverPresetsOf(profile) ?? {})
			.filter(([, preset]) => preset === id)
			.map(([serverId, preset]) => ({
				at: links[serverId]?.at ?? new Date(),
				preset,
				serverId,
			}));
		const place = list.presets.indexOf(entry);
		const layers = layersOf(id);
		const undo = await keepForUndo(owner, list, layers, session, {
			deleted: { active: current === id, entry, place, servers },
		});
		await emptyLayers(owner, layers, session);
		list.presets.splice(place, 1);
		if (list.before === id) {
			list.before = null;
		}
		if (servers.length > 0) {
			await ProfileModel.updateOne(
				{ userId },
				{
					$unset: Object.fromEntries(
						servers.map(({ serverId }) => [`serverPresets.${serverId}`, 1])
					),
				},
				{ session }
			);
		}
		const next = list.presets[Math.max(0, place - 1)]?.id ?? 0;
		if (current === id) {
			await saveActivePreset(owner, next, session);
		}
		forgetEquippedTitle(userId);
		return { ...undo, activePreset: current === id ? next : current };
	});
