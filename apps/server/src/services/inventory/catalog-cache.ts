// In-process copy of the StoreItem catalog (a few hundred to a few thousand
// definitions). Inventory reads join against it in memory instead of running a
// `$lookup` per inventory row, so their cost follows the page, not the size of
// the backpack being viewed.
//
// Freshness: entries live for CATALOG_TTL_MS; a lookup of an id the copy does
// not know reloads it at once (new definitions — e.g. a Titanium variant —
// show up immediately). Ids still unknown after that reload (copies whose
// definition was deleted: legacy orphans, which listings skip like the old
// INNER JOIN) are remembered until the next TTL reload, so a backpack holding
// one does not reload the whole catalog on every page view. Writers that
// change existing definitions call `invalidateStoreCatalog()`.
import { itemSearchName, StoreItemModel } from "@hype/db";

import type { StoreItemLike } from "./catalog";

export interface CatalogItem extends StoreItemLike {
	_id: unknown;
	/** String form of `_id`. */
	id: string;
	name: string;
	price: number;
	quality: string;
	/** `itemSearchName` of the name, quality and function, made here. */
	searchName: string;
	type: string;
}

export const CATALOG_TTL_MS = 60_000;

interface Snapshot {
	at: number;
	items: Map<string, CatalogItem>;
	/** Ids a reload of this snapshot was asked for but did not find. */
	missing: Set<string>;
}

let snapshot: Snapshot | null = null;
let loading: { at: number; promise: Promise<Snapshot> } | null = null;
/** The fresh load callers of `reload(since)` share behind an older one. */
let queued: Promise<Snapshot> | null = null;
/** Loads started before this (an invalidation) never become the snapshot. */
let notBefore = 0;

async function load(at: number): Promise<Snapshot> {
	const rows = await StoreItemModel.find(
		{},
		{
			description: 1,
			failChance: 1,
			function: 1,
			image: 1,
			isGiftable: 1,
			isMarketable: 1,
			isTradable: 1,
			legacyId: 1,
			maxLevel: 1,
			minLevel: 1,
			name: 1,
			parentId: 1,
			price: 1,
			quality: 1,
			retiredAt: 1,
			sale: 1,
			titleKey: 1,
			type: 1,
			weaponKey: 1,
		}
	).lean();
	const items = new Map<string, CatalogItem>();
	for (const row of rows) {
		const id = String(row._id);
		const name = row.name ?? "";
		const quality = row.quality ?? "Common";
		items.set(id, {
			...(row as unknown as StoreItemLike),
			id,
			name,
			price: row.price ?? 0,
			quality,
			searchName: itemSearchName(quality, name, row.function),
			type: row.type ?? "Miscellaneous",
		});
	}
	return { at, items, missing: new Set() };
}

function start(): Promise<Snapshot> {
	const at = Date.now();
	const promise = load(at);
	const entry = { at, promise };
	loading = entry;
	promise
		.then((next) => {
			// A slower, older load never replaces a newer one.
			if (next.at >= notBefore && (!snapshot || next.at >= snapshot.at)) {
				snapshot = next;
			}
		})
		.catch(() => undefined)
		.finally(() => {
			if (loading === entry) {
				loading = null;
			}
		});
	return promise;
}

/**
 * The load in flight, or a new one. With `since`, an in-flight load that
 * started earlier is not reused (it may predate a definition the caller
 * needs): callers wait for it and then share one fresh load.
 */
function reload(since = 0): Promise<Snapshot> {
	if (!loading) {
		return start();
	}
	// Strictly later: a load stamped in the same millisecond may have started
	// before the caller asked (Date.now() has 1 ms steps).
	if (loading.at > since) {
		return loading.promise;
	}
	if (!queued) {
		const next = loading.promise
			.catch(() => undefined)
			.then(() => {
				queued = null;
				return start();
			});
		queued = next;
	}
	return queued;
}

/**
 * The catalog keyed by item id. Reloads when the copy is older than the TTL or
 * when one of `requiredIds` is unknown to it.
 */
export async function storeCatalog(
	requiredIds: Iterable<string> = []
): Promise<Map<string, CatalogItem>> {
	const asked = Date.now();
	let current = snapshot;
	if (!current || asked - current.at > CATALOG_TTL_MS) {
		current = await reload();
	}
	const known = current;
	const unknown = [...requiredIds].filter(
		(id) => !(known.items.has(id) || known.missing.has(id))
	);
	// Only a copy loaded strictly after the call (not in the same millisecond)
	// may declare an id missing without a reload.
	if (unknown.length === 0 || known.at > asked) {
		markMissing(known, unknown);
		return known.items;
	}
	// Only a load that started after this call may declare an id missing.
	const next = await reload(asked);
	markMissing(next, unknown);
	return next.items;
}

function markMissing(from: Snapshot, ids: string[]): void {
	for (const id of ids) {
		if (!from.items.has(id)) {
			from.missing.add(id);
		}
	}
}

/** Drop the cached copy (after editing existing definitions; tests). */
export function invalidateStoreCatalog(): void {
	snapshot = null;
	notBefore = Date.now();
	loading = null;
}
