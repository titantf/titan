// Reads the files the TF2 asset pipeline writes (items-<class>.json: weapons
// and cosmetics per class; trade-goods.json: keys, metal, crates and tools;
// effects.json: unusual effects) through the shared TF2 file source, and
// checks each against its shape.

import type { Tf2Class } from "@hype/contracts/tf2-trading/item-spec";
import { TF2_CLASSES } from "@hype/contracts/tf2-trading/item-spec";
import type { CatalogItem } from "@hype/contracts/tf2-trading/items";
import {
	CATALOG_ICON_BASE,
	CATALOG_SLOTS,
	TRADE_GOOD_KINDS,
} from "@hype/contracts/tf2-trading/items";
import { z } from "zod";
import type { Tf2JsonSource } from "../../catalog/json-source";
import { Tf2CatalogUnavailable } from "../../catalog/json-source";

const classFileSchema = z.object({
	items: z.record(
		z.string(),
		z.object({ i: z.string(), n: z.string(), s: z.enum(CATALOG_SLOTS) })
	),
});
type ClassFile = z.infer<typeof classFileSchema>;

const tradeGoodsFileSchema = z.object({
	items: z.record(
		z.string(),
		z.object({
			icon: z.string().nullable(),
			kind: z.enum(TRADE_GOOD_KINDS),
			name: z.string().min(1),
			tradable: z.boolean(),
		})
	),
});

const effectsFileSchema = z.record(z.string(), z.string());

export const TRADE_GOODS_FILE = "trade-goods.json";
export const EFFECTS_FILE = "effects.json";
export const classFileName = (tf2Class: Tf2Class): string =>
	`items-${tf2Class}.json`;

/** Every file the catalog is built from, in a fixed order. */
export const CATALOG_FILES: readonly string[] = [
	...TF2_CLASSES.map(classFileName),
	TRADE_GOODS_FILE,
	EFFECTS_FILE,
];

/** The raw files of one catalog build, by file name. */
export type CatalogFiles = ReadonlyMap<string, unknown>;

/** Loads every catalog file; a missing or unreadable one fails the load. */
export async function loadCatalogFiles(
	source: Tf2JsonSource
): Promise<CatalogFiles> {
	const values = await Promise.all(
		CATALOG_FILES.map((name) => source.load(name))
	);
	return new Map(CATALOG_FILES.map((name, index) => [name, values[index]]));
}

function parsed<T>(files: CatalogFiles, name: string, schema: z.ZodType<T>): T {
	const result = schema.safeParse(files.get(name));
	if (!result.success) {
		throw new Tf2CatalogUnavailable(
			`${name} does not have the shape the item catalog reads`,
			result.error
		);
	}
	return result.data;
}

function iconUrl(icon: string | null): string {
	return icon ? `${CATALOG_ICON_BASE}/${icon}.webp` : "";
}

function addClass(
	items: Map<number, CatalogItem>,
	defindex: number,
	tf2Class: Tf2Class,
	entry: ClassFile["items"][string]
): void {
	const known = items.get(defindex);
	if (known) {
		known.classes.push(tf2Class);
		return;
	}
	items.set(defindex, {
		classes: [tf2Class],
		defindex,
		iconUrl: iconUrl(entry.i),
		kind: entry.s === "cosmetic" ? "cosmetic" : "weapon",
		name: entry.n,
		slot: entry.s,
	});
}

/**
 * Weapons and cosmetics, one entry per defindex with every class whose file
 * lists the item.
 */
export function readEquipment(files: CatalogFiles): Map<number, CatalogItem> {
	const items = new Map<number, CatalogItem>();
	for (const tf2Class of TF2_CLASSES) {
		const file = parsed(files, classFileName(tf2Class), classFileSchema);
		for (const [key, entry] of Object.entries(file.items)) {
			addClass(items, Number(key), tf2Class, entry);
		}
	}
	return items;
}

/** The tradable trade goods; untradable ones can never be listed or asked for. */
export function readTradeGoods(files: CatalogFiles): CatalogItem[] {
	const file = parsed(files, TRADE_GOODS_FILE, tradeGoodsFileSchema);
	return Object.entries(file.items)
		.filter(([, good]) => good.tradable)
		.map(([key, good]) => ({
			classes: [],
			defindex: Number(key),
			iconUrl: iconUrl(good.icon),
			kind: good.kind,
			name: good.name,
			slot: null,
		}));
}

/** Unusual effect names by id, without the game's "Invalid Particle" (id 0). */
export function readEffects(files: CatalogFiles): Map<number, string> {
	const effects = parsed(files, EFFECTS_FILE, effectsFileSchema);
	return new Map(
		Object.entries(effects)
			.map(([key, name]) => [Number(key), name] as const)
			.filter(([id]) => id > 0)
	);
}
