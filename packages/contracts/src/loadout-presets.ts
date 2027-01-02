// The loadout presets of a player (#2024): every slot of the Titan loadout, the
// MvM weapon picks and the TF2 loadout they wear are kept per preset. A preset
// is a number that never changes and is never used again; its name is the
// player's own. Everyone starts with A to H (0 to 7).
//
// A preset can differ per class. The picks of one class are kept under a number
// of their own, the "layer" of that preset and class, so a pick for everyone
// and a pick for one class are stored, changed and removed the same way.
import { z } from "zod";

import type { LoadoutSlotDef, LoadoutSlotView } from "./inventory";
import { byteLength, charLength } from "./name-tags";
import {
	LAYER_MAX,
	PRESET_CLASS_MAX,
	PRESET_ID_MAX,
	PRESET_MOMENTS,
	PRESET_NAME_MAX,
	PRESETS_GUARD,
	presetLetter,
	presetNameOf,
	SHUFFLE_POOLS,
} from "./preset-ids";
import { findBlockedWord } from "./text-blocklist";

export {
	classOfLayer,
	LAYER_MAX,
	LAYER_STEP,
	LOADOUT_PRESETS,
	layersOf,
	loadoutLayer,
	PRESET_CLASS_MAX,
	PRESET_ID_MAX,
	PRESET_MOMENTS,
	PRESET_NAME_MAX,
	PRESETS_GUARD,
	presetLetter,
	presetNameOf,
	presetOfLayer,
	SHUFFLE_POOLS,
} from "./preset-ids";

/** A preset in a path or a body. */
export const loadoutPresetSchema = z.coerce
	.number()
	.int()
	.min(0)
	.max(PRESET_ID_MAX);

/** A preset, or the layer of one class of it, in a path or a body. */
export const loadoutLayerSchema = z.coerce.number().int().min(0).max(LAYER_MAX);

/* ---------------------------------- names --------------------------------- */

/** What the game's menu line holds. */
const PRESET_NAME_BYTES_MAX = 63;

/** Control and invisible characters, and what breaks a line of the game's menus. */
const REFUSED_RE = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Zl}\p{Zp}"\\{}]/u;
const SPACES_RE = /\s+/g;

export type PresetNameCheck =
	| { name: string; ok: true }
	| { ok: false; reason: "blocked" | "invalid" | "long" };

/** Whether the game's menu line has room for the name (#6468). */
export const presetNameFits = (name: string): boolean =>
	byteLength(name) <= PRESET_NAME_BYTES_MAX;

/** The name as it is saved, through the filter of all player text. */
export function checkPresetName(raw: string): PresetNameCheck {
	if (REFUSED_RE.test(raw)) {
		return { ok: false, reason: "invalid" };
	}
	const name = raw.trim().replace(SPACES_RE, " ");
	if (!name || charLength(name) > PRESET_NAME_MAX) {
		return { ok: false, reason: "invalid" };
	}
	if (!presetNameFits(name)) {
		return { ok: false, reason: "long" };
	}
	return findBlockedWord(name)
		? { ok: false, reason: "blocked" }
		: { name, ok: true };
}

/** A place in the list, as a player types it. */
const PLACE_RE = /^\d{1,4}$/;

/** Names are compared without capitals. */
export const presetNameKey = (name: string): string =>
	name.trim().replace(SPACES_RE, " ").toLowerCase();

/**
 * The preset a player means with `!preset <text>`: its name, its first letter
 * name, the only name that starts with the text, or its place in the list.
 */
export function findPreset<T extends { id: number; name?: string | null }>(
	presets: readonly T[],
	text: string
): T | null {
	const key = presetNameKey(text);
	if (!key) {
		return null;
	}
	const named = presets.find((one) => presetNameKey(presetNameOf(one)) === key);
	if (named) {
		return named;
	}
	const letter = presets.find(
		(one) => presetNameKey(presetLetter(one.id)) === key
	);
	if (letter) {
		return letter;
	}
	const starting = presets.filter((one) =>
		presetNameKey(presetNameOf(one)).startsWith(key)
	);
	if (starting.length === 1) {
		return starting[0] ?? null;
	}
	return PLACE_RE.test(key) ? (presets[Number(key) - 1] ?? null) : null;
}

/* --------------------------------- the list -------------------------------- */

export const presetMomentSchema = z.enum(PRESET_MOMENTS);
export type PresetMoment = z.infer<typeof presetMomentSchema>;

export const shufflePoolSchema = z.enum(SHUFFLE_POOLS);
export type ShufflePool = z.infer<typeof shufflePoolSchema>;

const classTypeSchema = z.number().int().min(1).max(PRESET_CLASS_MAX);
const slotIdSchema = z.number().int().min(0).max(1000);

export const presetShuffleSchema = z.object({
	from: shufflePoolSchema,
	when: presetMomentSchema,
});
export type PresetShuffle = z.infer<typeof presetShuffleSchema>;

export const loadoutPresetViewSchema = z.object({
	/** The classes that take this preset by themselves. */
	classes: z.array(classTypeSchema),
	id: loadoutPresetSchema,
	/** The slots a shuffle leaves alone. */
	locks: z.array(slotIdSchema),
	/** The name shown everywhere: the player's own, or the letter. */
	name: z.string(),
	/** Whether the player named it. */
	named: z.boolean(),
	/** Whether classes can have picks of their own. */
	perClass: z.boolean(),
	shuffle: presetShuffleSchema.nullable(),
});
export type LoadoutPresetView = z.infer<typeof loadoutPresetViewSchema>;

/** `GET /api/inventory/loadout/presets` (#2024): the presets in the player's order. */
export interface LoadoutPresetsResponse {
	activePreset: number;
	/** The slots with something in them, by layer (`loadoutLayer`). */
	layers: Record<string, LoadoutSlotView[]>;
	presets: LoadoutPresetView[];
	/** When another preset is taken at random; null never. */
	randomPreset: PresetMoment | null;
	/** Preset by server id (#169). */
	serverPresets: Record<string, number>;
	slots: LoadoutSlotDef[];
}

/* --------------------------------- changes --------------------------------- */

export const addPresetBodySchema = z.object({
	name: z.string().max(200).nullish(),
});

/** Only what is sent changes; `name: null` is the letter again. */
export const changePresetBodySchema = z
	.object({
		classes: z.array(classTypeSchema).max(PRESET_CLASS_MAX),
		locks: z.array(slotIdSchema).max(300),
		name: z.string().max(200).nullable(),
		perClass: z.boolean(),
		shuffle: presetShuffleSchema.nullable(),
	})
	.partial();
export type ChangePresetBody = z.infer<typeof changePresetBodySchema>;

export const presetOrderBodySchema = z.object({
	ids: z.array(loadoutPresetSchema).min(1).max(PRESETS_GUARD),
});

export const randomPresetBodySchema = z.object({
	when: presetMomentSchema.nullable(),
});

/** From one layer to others; of two presets, everything of the first. */
export const copyPresetBodySchema = z.object({
	from: loadoutLayerSchema,
	to: z
		.array(loadoutLayerSchema)
		.min(1)
		.max(PRESET_CLASS_MAX + 1),
});

/**
 * What one slot of a layer holds, for classes of presets (#7004). Without
 * classes it comes off every class of those presets that has it.
 */
export const copySlotBodySchema = z.object({
	classes: z.array(classTypeSchema).max(PRESET_CLASS_MAX),
	from: loadoutLayerSchema,
	presets: z.array(loadoutPresetSchema).min(1).max(PRESETS_GUARD),
	slot: slotIdSchema,
});
export type CopySlotBody = z.infer<typeof copySlotBodySchema>;

export const shufflePresetBodySchema = z.object({
	from: shufflePoolSchema,
	/** The slots to shuffle; without them every slot that can. */
	slots: z.array(slotIdSchema).max(300).optional(),
});

/** What a change that can be taken back answers. */
export const presetUndoSchema = z.object({ undoId: z.string() });
export type PresetUndo = z.infer<typeof presetUndoSchema>;

/* ------------------------------ servers (#169) ----------------------------- */

/** `PUT /api/inventory/loadout/servers/:serverId` (#169): null is the current preset again. */
export const setServerPresetBodySchema = z.object({
	preset: z.number().int().min(0).max(PRESET_ID_MAX).nullable(),
});

export const setServerPresetResponseSchema = setServerPresetBodySchema.extend({
	serverId: z.string(),
});
export type SetServerPresetResponse = z.infer<
	typeof setServerPresetResponseSchema
>;
