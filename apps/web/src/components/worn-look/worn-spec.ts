// A stored worn look (item ids from the game server) as what the 3D stage
// draws, and the names of what is worn. The models and names come from the
// class's item catalog, which the Loadout's TF2 builder uses too.
import type { HeadLook } from "@hype/contracts/bounty-head";
import type { WornItem } from "@hype/contracts/worn-look";
import {
	type CatalogEntry,
	type ClassCatalog,
	catalogItem,
	entryFor,
	type MercSpec,
	toItems,
} from "@hype/tf-stage";

/** The style whose model the player wears, when the server sent none. */
function styleOf(entry: CatalogEntry, item: WornItem): number | undefined {
	if (item.style !== null) {
		return item.style;
	}
	const model = item.model?.toLowerCase();
	if (!model || model === entry.m?.toLowerCase()) {
		return;
	}
	const style = Object.entries(entry.st ?? {}).find(
		([, look]) => look.m?.toLowerCase() === model
	);
	return style ? Number(style[0]) : undefined;
}

/** The catalog entry of an item on the body; none for a held weapon. */
function wornEntry(
	catalog: ClassCatalog,
	item: WornItem
): CatalogEntry | undefined {
	const entry = catalogItem(catalog, item.def);
	return entry && (entry.s === "cosmetic" || entry.w) ? entry : undefined;
}

/**
 * The turn (radians) that has him face the visitor. The proud clip stands
 * turned to his right, and the stage's own rest view turns him further.
 */
const FRONT_YAW = 0.15;

/** The figure: cosmetics and worn weapons on, hands free, arms crossed. */
export function wornSpec(catalog: ClassCatalog, look: HeadLook): MercSpec {
	const items = look.items.flatMap((item) => {
		const entry = wornEntry(catalog, item);
		if (!entry) {
			return [];
		}
		const dressed = entryFor(catalog, {
			defindex: item.def,
			style: styleOf(entry, item),
		});
		return toItems(dressed ?? entry, item.paint ?? undefined);
	});
	return {
		cls: look.class,
		// An item with no model and no body group changes nothing.
		items: items.filter(
			(item) => item.model || Object.keys(item.bodygroups ?? {}).length > 0
		),
		pose: "proud",
		team: look.team,
		unusual:
			look.items.find((item) => item.effect !== null)?.effect ?? undefined,
		yaw: FRONT_YAW,
	};
}

/** The head alone, with what is worn on it: a bounty trophy (#52). */
export const headSpec = (catalog: ClassCatalog, look: HeadLook): MercSpec => ({
	...wornSpec(catalog, look),
	view: "head",
});

/** Names of what is worn, as TF2 shows them; unknown items are left out. */
export function wornNames(
	catalog: ClassCatalog,
	look: Pick<HeadLook, "items">
): string[] {
	const names = look.items.flatMap((item) => wornEntry(catalog, item)?.n ?? []);
	return [...new Set(names)];
}
