// Turns one item of Steam's GetPlayerItems answer into the trading board's
// item model: the defindex and quality as Steam numbers them, the attributes
// traders price by from the item's attribute list, and the name, icon and
// classes from the item catalog. Items read here are concrete: every boolean
// attribute and the killstreak tier are set, and effect, paint and craft
// number are set when the item has them.

import type {
	ItemSpec,
	KillstreakTier,
} from "@hype/contracts/tf2-trading/item-spec";
import {
	KILLSTREAK_TIERS,
	MAX_CRAFT_NUMBER,
	QUALITIES,
	QUALITY_IDS,
} from "@hype/contracts/tf2-trading/item-spec";
import type { CatalogKind, OwnedItem } from "@hype/contracts/tf2-trading/items";
import { specDisplayName } from "@hype/contracts/tf2-trading/naming";
import { paintById } from "@hype/contracts/tf2-trading/paints";

import type { Tf2ItemCatalog } from "./catalog-port";
import type { SteamItem } from "./player-items";
import { attributeFloat, attributeValue, hasAttribute } from "./player-items";

/** The attributes read, by their defindex in TF2's item schema. */
const ATTRIBUTE = {
	australium: 2027,
	craftNumber: 229,
	effect: 134,
	festivized: 2053,
	killEater: 214,
	killstreakTier: 2025,
	paint: 142,
	tauntEffect: 2041,
} as const;

const QUALITY_BY_ID = new Map(
	QUALITIES.map((name) => [QUALITY_IDS[name], name])
);

const EQUIPMENT_KINDS: ReadonlySet<CatalogKind> = new Set([
	"weapon",
	"cosmetic",
]);

const MAX_KILLSTREAK = KILLSTREAK_TIERS.length - 1;

function positive(value: number | undefined): number | undefined {
	return value !== undefined && value > 0 ? value : undefined;
}

function killstreakOf(item: SteamItem): KillstreakTier {
	const tier = positive(attributeFloat(item, ATTRIBUTE.killstreakTier)) ?? 0;
	return Math.min(tier, MAX_KILLSTREAK) as KillstreakTier;
}

/**
 * The attributes that are words in an item's name. They belong to equipment
 * only: a Killstreak Kit carries a killstreak tier, but it is the tier it
 * gives, not one the kit has.
 */
function nameAttributes(
	item: SteamItem,
	quality: ItemSpec["quality"],
	equipment: boolean
): Pick<
	ItemSpec,
	"australium" | "elevatedStrange" | "festivized" | "killstreak"
> {
	if (!equipment) {
		return {
			australium: false,
			elevatedStrange: false,
			festivized: false,
			killstreak: 0,
		};
	}
	return {
		australium: Boolean(positive(attributeFloat(item, ATTRIBUTE.australium))),
		// A strange counter on an item of another quality, as in Strange Unusual.
		elevatedStrange:
			quality !== "strange" && hasAttribute(item, ATTRIBUTE.killEater),
		festivized: Boolean(positive(attributeFloat(item, ATTRIBUTE.festivized))),
		killstreak: killstreakOf(item),
	};
}

/** The optional attributes: unusual effect, paint and craft number. */
function extras(
	item: SteamItem
): Pick<ItemSpec, "craftNumber" | "effect" | "paint"> {
	const effect =
		positive(attributeFloat(item, ATTRIBUTE.effect)) ??
		positive(attributeValue(item, ATTRIBUTE.tauntEffect));
	const tint = positive(attributeFloat(item, ATTRIBUTE.paint));
	// Only a colour a paint can gives counts as painted.
	const paint = tint === undefined ? undefined : paintById(tint)?.id;
	const craftNumber = positive(attributeValue(item, ATTRIBUTE.craftNumber));
	return {
		...(effect ? { effect } : {}),
		...(paint ? { paint } : {}),
		...(craftNumber && craftNumber <= MAX_CRAFT_NUMBER ? { craftNumber } : {}),
	};
}

/**
 * The board's item for one backpack item, or undefined when the board cannot
 * name it: a quality number it does not know, or an item the catalog lacks.
 */
export function mapPlayerItem(
	item: SteamItem,
	catalog: Tf2ItemCatalog
): OwnedItem | undefined {
	const quality = QUALITY_BY_ID.get(item.quality);
	const catalogItem = catalog.item(item.defindex);
	if (!(quality && catalogItem)) {
		return;
	}
	const spec: ItemSpec = {
		craftable: item.flag_cannot_craft !== true,
		defindex: item.defindex,
		quality,
		...nameAttributes(item, quality, EQUIPMENT_KINDS.has(catalogItem.kind)),
		...extras(item),
	};
	const effectName =
		spec.effect === undefined ? undefined : catalog.effectName(spec.effect);
	return {
		assetId: String(item.id),
		classes: [...catalogItem.classes],
		iconUrl: catalogItem.iconUrl,
		name: specDisplayName(spec, catalogItem.name, effectName),
		spec,
		tradable: item.flag_cannot_trade !== true,
	};
}
