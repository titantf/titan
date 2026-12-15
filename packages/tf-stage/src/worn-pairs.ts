// Every worn item of a class catalog as a pair to check: each cosmetic, each
// worn weapon (shields, boots, backpacks, the B.A.S.E. Jumper) and each held
// weapon's second model (items_game's extra_wearable: a banner's backpack, a
// sheath, a quiver), in every style that changes the model or the body
// groups.

import {
	type CatalogEntry,
	type ClassCatalog,
	entryFor,
	packedItems,
	toItems,
} from "./catalog";
import type { StageItem } from "./dress";

/** One worn item of one class, in one style, as the stage puts it on. */
export interface WornPair {
	cls: string;
	defindex: string;
	/** The entry with its style laid over. */
	entry: CatalogEntry;
	/** The item models it puts on, each once. */
	models: string[];
	name: string;
	/** What the stage puts on for it. */
	own: StageItem[];
	/** A held weapon's: what the stage puts on while another weapon is in
	 * his hands (packedItems), as /loadout shows it by default. */
	packed?: StageItem[];
	style?: string;
}

/** Whether a catalog entry is worn: a cosmetic, a worn weapon, or a held
 * weapon with a second model of its own. */
export function isWornEntry(entry: CatalogEntry): boolean {
	if (entry.s === "cosmetic" || entry.w) {
		return true;
	}
	return Boolean(entry.x && entry.x !== entry.m);
}

/** "class defindex name" or "class defindex name, style s", for reports. */
export function pairLabel(pair: WornPair): string {
	const style = pair.style === undefined ? "" : `, style ${pair.style}`;
	return `${pair.cls} ${pair.defindex} ${pair.name}${style}`;
}

/** What the stage puts on for a worn entry: all of it for a cosmetic or a
 * worn weapon; a held weapon's second model only (the weapon itself is in
 * his hands, which grip.test holds), with the weapon's body groups, as it
 * goes on whether he holds the weapon or not. */
function wornItems(entry: CatalogEntry): StageItem[] {
	const all = toItems(entry).filter(
		(item) => item.model !== "" || Object.keys(item.bodygroups ?? {}).length > 0
	);
	if (entry.s === "cosmetic" || entry.w) {
		return all;
	}
	return all.filter((item) => item.model === entry.x);
}

function pairOf(
	catalog: ClassCatalog,
	defindex: string,
	style?: string
): WornPair | null {
	const entry = entryFor(catalog, {
		defindex: Number(defindex),
		...(style === undefined ? {} : { style: Number(style) }),
	});
	if (!entry) {
		return null;
	}
	const own = wornItems(entry);
	const worn = entry.s === "cosmetic" || entry.w === 1;
	const models = [
		...new Set(own.map((item) => item.model).filter((model) => model)),
	];
	return {
		cls: catalog.class,
		defindex,
		entry,
		models,
		name: entry.n,
		own,
		...(worn ? {} : { packed: packedItems(entry) }),
		...(style === undefined ? {} : { style }),
	};
}

/** The worn pairs of one class: each worn entry, then each of its styles.
 * One that puts nothing on and sets no body group (a style of a weapon
 * that only renames it) is left out: there is nothing to check. */
export function wornPairs(catalog: ClassCatalog): WornPair[] {
	const out: WornPair[] = [];
	for (const [defindex, entry] of Object.entries(catalog.items)) {
		if (!isWornEntry(entry)) {
			continue;
		}
		const styles = [undefined, ...Object.keys(entry.st ?? {})];
		for (const style of styles) {
			const pair = pairOf(catalog, defindex, style);
			if (pair && pair.own.length > 0) {
				out.push(pair);
			}
		}
	}
	return out;
}
