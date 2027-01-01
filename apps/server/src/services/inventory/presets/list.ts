// The list of loadout presets of a player (#2024): which there are, their
// names, their order and what each does by itself. A player who never changed
// it has A to H and no document. The picks of a preset are not here: they are
// loadout rows under its number (../loadout.ts).
import {
	checkPresetName,
	LOADOUT_PRESETS,
	type LoadoutPresetView,
	layersOf,
	type PresetMoment,
	type PresetShuffle,
	presetNameKey,
	presetNameOf,
	presetOfLayer,
} from "@hype/contracts/loadout-presets";
import { LoadoutPresetsModel, type mongoose } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { retryOnDuplicate } from "../../workshop/social-tx";
import { InventoryError } from "../errors";
import type { Owner } from "../items";

type ClientSession = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;

export interface PresetEntry {
	classes: number[];
	id: number;
	locks: number[];
	name: string | null;
	perClass: boolean;
	shuffle: PresetShuffle | null;
}

export interface PresetList {
	/** The preset to go back to from one a class took by itself. */
	before: number | null;
	nextId: number;
	presets: PresetEntry[];
	randomPreset: PresetMoment | null;
}

export const newPreset = (id: number): PresetEntry => ({
	classes: [],
	id,
	locks: [],
	name: null,
	perClass: false,
	shuffle: null,
});

/** The list of a player who never changed it. */
export const defaultPresets = (): PresetList => ({
	before: null,
	nextId: LOADOUT_PRESETS,
	presets: Array.from({ length: LOADOUT_PRESETS }, (_, id) => newPreset(id)),
	randomPreset: null,
});

type StoredEntry = Partial<PresetEntry> & { id: number };
type StoredList = Partial<Omit<PresetList, "presets">> & {
	presets?: StoredEntry[] | null;
};

const listOf = (stored: StoredList | null): PresetList =>
	stored?.presets?.length
		? {
				before: stored.before ?? null,
				nextId: stored.nextId ?? LOADOUT_PRESETS,
				presets: stored.presets.map((one) => ({
					classes: [...(one.classes ?? [])],
					id: one.id,
					locks: [...(one.locks ?? [])],
					name: one.name ?? null,
					perClass: one.perClass ?? false,
					shuffle: one.shuffle
						? { from: one.shuffle.from, when: one.shuffle.when }
						: null,
				})),
				randomPreset: stored.randomPreset ?? null,
			}
		: defaultPresets();

/** Outside a transaction leave `session` out: the read joins an ambient one. */
export async function readPresets(
	userId: Id,
	session?: ClientSession
): Promise<PresetList> {
	const query = LoadoutPresetsModel.findOne({ userId });
	return listOf(
		await (session ? query.session(session) : query).lean<StoredList>()
	);
}

/**
 * Change the list, all or nothing. `change` edits the list it gets, and runs
 * again when another change of the same player came in between.
 */
export const changePresets = <T>(
	owner: Owner,
	change: (list: PresetList, session: ClientSession) => Promise<T> | T
): Promise<T> =>
	retryOnDuplicate(() =>
		withTransaction(async (session) => {
			const list = await readPresets(owner.userId, session);
			const result = await change(list, session);
			await LoadoutPresetsModel.updateOne(
				{ userId: owner.userId },
				{
					$set: { ...list, steamId: owner.steamId },
					$setOnInsert: { userId: owner.userId },
				},
				{ runValidators: true, session, upsert: true }
			);
			return result;
		})
	);

export const invalidPreset = () =>
	new InventoryError(400, "INVALID_PRESET", "Invalid loadout preset.");

/** The preset with this number; PRESET_NOT_FOUND when it was deleted. */
export function presetIn(list: PresetList, id: number): PresetEntry {
	const preset = list.presets.find((one) => one.id === id);
	if (!preset) {
		throw new InventoryError(
			404,
			"PRESET_NOT_FOUND",
			"That preset does not exist any more."
		);
	}
	return preset;
}

/** Refuses a preset, or a class layer of one, that the player does not have. */
export async function assertOwnPreset(
	userId: Id,
	layer: number,
	session?: ClientSession
): Promise<void> {
	presetIn(await readPresets(userId, session), presetOfLayer(layer));
}

/** What a player hears about a name that can't be saved. */
const REFUSED_NAMES = {
	blocked: [
		"NAME_NOT_ALLOWED",
		"This name has a word that is not allowed. Choose another name.",
	],
	invalid: [
		"INVALID_NAME",
		"A name has 1 to 32 letters, numbers or signs, without quotes.",
	],
	long: [
		"INVALID_NAME",
		"This name takes more room than the game's menu has. Use a shorter one.",
	],
} as const;

/** The name to save, after the filter; no other preset may show the same one. */
export function allowedPresetName(
	list: PresetList,
	raw: string,
	id: number | null
): string {
	const checked = checkPresetName(raw);
	if (!checked.ok) {
		const [code, message] = REFUSED_NAMES[checked.reason];
		throw new InventoryError(400, code, message);
	}
	const key = presetNameKey(checked.name);
	if (
		list.presets.some(
			(one) => one.id !== id && presetNameKey(presetNameOf(one)) === key
		)
	) {
		throw new InventoryError(
			409,
			"NAME_TAKEN",
			"Another preset has this name already."
		);
	}
	return checked.name;
}

export const presetView = (preset: PresetEntry): LoadoutPresetView => ({
	classes: preset.classes,
	id: preset.id,
	locks: preset.locks,
	name: presetNameOf(preset),
	named: preset.name !== null,
	perClass: preset.perClass,
	shuffle: preset.shuffle,
});

/** The layers of a preset the game shows: everyone's, and each class's own. */
export const shownLayers = (preset: PresetEntry): number[] =>
	preset.perClass ? layersOf(preset.id) : [preset.id];
