// What the TF2 item data says about the items one class can wear
// (items-<class>.json: name, slot and backpack icon by definition index) and
// the names of the unusual effects (effects.json), read through the server's
// one TF2 file source. The source hands back the same parsed file until it
// reads it again, so what is derived from a file is kept by that value and
// rebuilt only when the file was read anew.

import type { TfClass } from "@hype/contracts/tf2-creations/common";
import type { LoadoutSlot } from "@hype/contracts/tf2-creations/loadout-item";
import { loadoutSlotSchema } from "@hype/contracts/tf2-creations/loadout-item";
import { z } from "zod";
import type { Tf2JsonSource } from "./json-source";
import { Tf2CatalogUnavailable } from "./json-source";

/** One item a class can wear, as the item data lists it. */
export interface ClassItem {
	/** Backpack icon, under materials/ and without .vtf; absent for a few items. */
	icon?: string;
	/** The name, as TF2 shows it. */
	name: string;
	slot: LoadoutSlot;
}

export interface ClassItems {
	/** The name of an unusual effect TF2 has; undefined for any other id. */
	effectName: (effectId: number) => Promise<string | undefined>;
	/** The item as `tfClass` wears it; undefined when the class cannot wear it. */
	item: (tfClass: TfClass, defindex: number) => Promise<ClassItem | undefined>;
}

const classFileSchema = z.object({
	items: z.record(
		z.string(),
		z.object({
			i: z.string().optional(),
			n: z.string(),
			s: z.string(),
		})
	),
});
const effectsFileSchema = z.record(z.string(), z.string());

/** The effect id TF2 uses for "no particle"; it is not an unusual effect. */
const INVALID_PARTICLE = 0;

const EFFECTS_FILE = "effects.json";

function parsed<T>(name: string, schema: z.ZodType<T>, raw: unknown): T {
	const result = schema.safeParse(raw);
	if (!result.success) {
		throw new Tf2CatalogUnavailable(
			`${name} does not have the shape the item data reader expects`,
			result.error
		);
	}
	return result.data;
}

function readItems(name: string, raw: unknown): Map<number, ClassItem> {
	const items = new Map<number, ClassItem>();
	const file = parsed(name, classFileSchema, raw);
	for (const [key, entry] of Object.entries(file.items)) {
		const defindex = Number(key);
		const slot = loadoutSlotSchema.safeParse(entry.s);
		// An item in a slot a loadout has no place for is not wearable here.
		if (slot.success && Number.isInteger(defindex) && entry.n) {
			items.set(defindex, {
				...(entry.i ? { icon: entry.i } : {}),
				name: entry.n,
				slot: slot.data,
			});
		}
	}
	return items;
}

function readEffects(name: string, raw: unknown): Map<number, string> {
	const effects = new Map<number, string>();
	for (const [key, effectName] of Object.entries(
		parsed(name, effectsFileSchema, raw)
	)) {
		const id = Number(key);
		if (Number.isInteger(id) && id !== INVALID_PARTICLE && effectName) {
			effects.set(id, effectName);
		}
	}
	return effects;
}

/** The class items over a TF2 file source. Throws Tf2CatalogUnavailable. */
export function createClassItems(source: Tf2JsonSource): ClassItems {
	const derived = new WeakMap<object, unknown>();

	async function read<T>(
		name: string,
		derive: (name: string, raw: unknown) => T
	): Promise<T> {
		const raw = await source.load(name);
		if (typeof raw !== "object" || raw === null) {
			return derive(name, raw);
		}
		if (!derived.has(raw)) {
			derived.set(raw, derive(name, raw));
		}
		return derived.get(raw) as T;
	}

	return {
		effectName: async (effectId) =>
			(await read(EFFECTS_FILE, readEffects)).get(effectId),
		item: async (tfClass, defindex) =>
			(await read(`items-${tfClass}.json`, readItems)).get(defindex),
	};
}
