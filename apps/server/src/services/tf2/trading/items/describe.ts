// Checks a client-sent item spec against the catalog and gives it the name,
// icon and classes the board shows. Specs from a Steam backpack do not come
// through here; the backpack reader describes those from Steam's own data.

import type { ItemSpec } from "@hype/contracts/tf2-trading/item-spec";
import type { DescribedItem } from "@hype/contracts/tf2-trading/items";
import { specDisplayName } from "@hype/contracts/tf2-trading/naming";
import { paintById } from "@hype/contracts/tf2-trading/paints";

import type { Catalog } from "../catalog/catalog";
import { invalidInput } from "../errors";

/**
 * The spec with its catalog name, icon and classes. Throws a 400 naming
 * `path` (the field the spec came from) when the catalog does not know the
 * item or the attributes do not fit it.
 */
export function describeSpec(
	catalog: Catalog,
	spec: ItemSpec,
	path = "spec"
): DescribedItem {
	const item = catalog.item(spec.defindex);
	if (!item) {
		throw invalidInput(
			`No item with defindex ${spec.defindex} in the catalog`,
			path
		);
	}
	const effectName =
		spec.effect === undefined ? undefined : catalog.effectName(spec.effect);
	if (spec.effect !== undefined && !effectName) {
		throw invalidInput(`Unknown unusual effect ${spec.effect}`, path);
	}
	if (
		spec.effect !== undefined &&
		spec.quality !== undefined &&
		spec.quality !== "unusual"
	) {
		throw invalidInput("Only unusual items have an unusual effect", path);
	}
	if (spec.paint !== undefined && !paintById(spec.paint)) {
		throw invalidInput(`Unknown paint ${spec.paint}`, path);
	}
	if (spec.paint !== undefined && item.kind !== "cosmetic") {
		throw invalidInput(`${item.name} cannot be painted`, path);
	}
	if (
		(spec.killstreak || spec.australium || spec.festivized) &&
		item.kind !== "weapon"
	) {
		throw invalidInput(
			`${item.name} is not a weapon; killstreak, australium and festivized are weapon attributes`,
			path
		);
	}
	return {
		classes: item.classes,
		iconUrl: item.iconUrl,
		name: specDisplayName(spec, item.name, effectName),
		spec,
	};
}
