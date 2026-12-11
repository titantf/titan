// Display data of found entries (`FoundItem`, `@hype/contracts/found`):
// item definitions from the in-memory catalog (catalog-cache.ts, no `$lookup`
// per row), flair from the flair catalogue.
import { findFlairItem } from "@hype/contracts/flair-catalog";
import type { FoundItem, FoundMethod } from "@hype/contracts/found";

import { toItemDefView } from "../catalog";
import { storeCatalog } from "../catalog-cache";
import type { StoredFoundRef } from "./types";

/** What the window shows of one item. */
export interface FoundDisplay {
	color: string | null;
	image: string | null;
	name: string;
	quality: string | null;
}

const UNKNOWN: FoundDisplay = {
	color: null,
	image: null,
	name: "Unknown item",
	quality: null,
};

/** Display data per ref, in order. A deleted definition shows as "Unknown item". */
export async function displayRefs(
	refs: readonly StoredFoundRef[]
): Promise<FoundDisplay[]> {
	const ids = refs.flatMap((r) => (r.itemId ? [String(r.itemId)] : []));
	const catalog = ids.length > 0 ? await storeCatalog(ids) : null;
	return refs.map((ref) => {
		if (ref.kind === "flair") {
			const flair = findFlairItem(ref.id);
			return flair
				? { color: null, image: null, name: flair.name, quality: flair.quality }
				: UNKNOWN;
		}
		const def = ref.itemId ? catalog?.get(String(ref.itemId)) : undefined;
		if (!def) {
			return UNKNOWN;
		}
		const view = toItemDefView(def);
		return {
			color: view.function || null,
			image: view.image,
			name: view.name,
			quality: view.quality,
		};
	});
}

/** One entry on the wire. */
export interface FoundRow {
	from?: { name?: string | null } | null;
	id: string;
	method: FoundMethod;
	ref: StoredFoundRef;
}

export async function toFoundItems(
	rows: readonly FoundRow[]
): Promise<FoundItem[]> {
	const shown = await displayRefs(rows.map((r) => r.ref));
	return rows.map((row, i) => {
		const display = shown[i] ?? UNKNOWN;
		return {
			color: display.color,
			from: row.from?.name || null,
			id: row.id,
			image: display.image,
			itemId: row.ref.id,
			method: row.method,
			name: display.name,
			quality: display.quality,
		};
	});
}
