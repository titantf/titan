// Shared helpers of the items game domain: owner resolution, item references
// and the loadout slot mapping between the contract keys and the inventory
// package's numeric slots.
import { mongoose } from "@hype/db";
import { isObjectIdString } from "@hype/db/lib/text";
import {
	LOADOUT_PRESET_MAX,
	LOADOUT_SLOTS,
	type LoadoutSlotSpec,
} from "@hype/game-contract";
import type { Owner } from "../../inventory";
import { linkedPreset } from "../../inventory/loadout-servers";
import type { EventCtx } from "../core/registry";
import type { ObjectId } from "../core/types";

const LEGACY_ID_RE = /^\d{1,12}$/;

/** The acting player of a player event as an inventory `Owner`. */
export function ownerOf(ctx: EventCtx): Owner & { userId: ObjectId } {
	if (!(ctx.steamId && ctx.userId)) {
		return ctx.reject("NOT_PRESENT", "Player events need a player");
	}
	return { steamId: ctx.steamId, userId: ctx.userId };
}

/** Item definition fields as the plugins see them. */
export interface ItemDefLike {
	_id: unknown;
	function?: string | null;
	legacyId?: unknown;
	name?: string | null;
	quality?: string | null;
	type?: string | null;
}

/** Stable reference of a `StoreItem`: legacy id when it has one, else its `_id`. */
export function itemRefOf(item: ItemDefLike): string {
	const legacy = item.legacyId;
	if (typeof legacy === "number" && Number.isSafeInteger(legacy)) {
		return String(legacy);
	}
	if (typeof legacy === "string" && LEGACY_ID_RE.test(legacy)) {
		return legacy;
	}
	return String(item._id);
}

/** Mongo filter of a `StoreItem` by item reference (legacy id or `_id`). */
export function itemRefFilter(ref: string): Record<string, unknown> | null {
	if (LEGACY_ID_RE.test(ref)) {
		return { legacyId: Number(ref) };
	}
	if (isObjectIdString(ref)) {
		return { _id: new mongoose.Types.ObjectId(ref) };
	}
	return null;
}

export function itemFields(item: ItemDefLike) {
	return {
		function: item.function ?? "",
		itemRef: itemRefOf(item),
		name: item.name ?? "",
		quality: item.quality ?? "",
		type: item.type ?? "",
	};
}

export const EMPTY_ITEM_FIELDS = {
	function: "",
	itemRef: "",
	name: "",
	quality: "",
	type: "",
} as const;

/* ---------------------------------- slots ---------------------------------- */

const SLOT_KEY_BY_ID = new Map(
	Object.entries(LOADOUT_SLOTS).map(([key, spec]) => [spec.id, key])
);

export const slotSpec = (key: string): LoadoutSlotSpec | null =>
	Object.hasOwn(LOADOUT_SLOTS, key) ? (LOADOUT_SLOTS[key] ?? null) : null;

export const slotKeyOfId = (id: number): string | null =>
	SLOT_KEY_BY_ID.get(id) ?? null;

/** What of a profile says which preset is in use. */
export type PresetProfile =
	{ gameSettings?: unknown; serverPresets?: unknown } | null | undefined;

/**
 * Active preset of a profile: on `server` the one the player tied to it
 * (#169), else their current preset.
 */
export function activePreset(
	profile: PresetProfile,
	server?: { _id: unknown } | null
): number {
	const linked = linkedPreset(profile, server);
	if (linked !== null) {
		return linked;
	}
	const raw = (profile?.gameSettings as { loadoutPreset?: unknown } | undefined)
		?.loadoutPreset;
	const n = typeof raw === "number" && Number.isInteger(raw) ? raw : 0;
	return n >= 0 && n <= LOADOUT_PRESET_MAX ? n : 0;
}

/** `GameLoadoutRoll.slot` value of a preset slot (shared with the website view). */
export { rollSlotId } from "../../inventory";
