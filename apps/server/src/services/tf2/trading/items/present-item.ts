// Stored items as the API returns them: explicit fields only, and a spec
// that carries just the attributes it sets (an attribute left out means
// "any" in a requirement, so a stored null must not leave as a value).

import type { ItemSpec } from "@hype/contracts/tf2-trading/item-spec";
import { SPEC_ATTRIBUTES } from "@hype/contracts/tf2-trading/item-spec";
import type {
	DescribedItem,
	OwnedItem,
} from "@hype/contracts/tf2-trading/items";

export function presentSpec(spec: ItemSpec): ItemSpec {
	const clean: Record<string, unknown> = { defindex: spec.defindex };
	for (const attribute of SPEC_ATTRIBUTES) {
		const value = spec[attribute];
		if (value !== undefined && value !== null) {
			clean[attribute] = value;
		}
	}
	return clean as ItemSpec;
}

export function presentItem(item: DescribedItem): DescribedItem {
	return {
		classes: [...item.classes],
		iconUrl: item.iconUrl,
		name: item.name,
		spec: presentSpec(item.spec),
	};
}

export function presentOwnedItem(item: OwnedItem): OwnedItem {
	return {
		...presentItem(item),
		assetId: item.assetId,
		tradable: item.tradable,
	};
}
