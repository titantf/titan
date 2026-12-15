// Chemistry Sets (TF2 Collector's style): the one rule table. A set names a
// target item and a crafted rarity; it takes `copiesNeeded` copies of the
// target and gives back one copy of it in that rarity. Every number players
// see (the page, the docs, the shop) comes from here, and the docs are pinned
// to it by apps/server/src/docs-parity-chemistry.test.ts. Zod free: client
// bundles import it.

import { CRAFTED_QUALITIES, type CraftedQuality } from "./items";
import { compactNumber } from "./number-format";

/** The item type of every Chemistry Set definition. */
export const CHEMISTRY_SET_TYPE = "Chemistry Set";

/** Chemistry Set rarities, least to most rare (the crafted qualities). */
export const CHEMISTRY_RARITIES = CRAFTED_QUALITIES;
export type ChemistryRarity = CraftedQuality;

export interface ChemistryRules {
	/**
	 * Bonus roll when a player opens a chest of `chestQuality` (function
	 * "Chest"): per million openings, by rarity. The chest still gives its
	 * own item; the set comes on top.
	 */
	chestDrop: {
		chestQuality: string;
		perMillion: Record<ChemistryRarity, number>;
	};
	/** Copies of the target one set takes, by rarity. */
	copiesNeeded: Record<ChemistryRarity, number>;
	/**
	 * Market listing cap reference for unopened sets, in credit cents (the
	 * 2x listing rule applies on top). Holy: its gem price at the gem sell
	 * rate ($0.30 a gem); each rarer set doubles.
	 */
	marketReferenceCents: Record<ChemistryRarity, number>;
	/** Sets a player can have running at once (one per target and rarity). */
	maxActive: number;
	/** At most this many copies move in one add request. */
	maxAddPerRequest: number;
	/** Sets the shop sells for gems: the rarity and the price. */
	shop: { gems: number; rarity: ChemistryRarity };
}

export const CHEMISTRY_RULES: ChemistryRules = {
	chestDrop: {
		chestQuality: "Legendary",
		perMillion: { Divine: 1000, Grand: 200, Holy: 5000, Sacred: 40 },
	},
	copiesNeeded: { Divine: 200, Grand: 200, Holy: 200, Sacred: 200 },
	maxActive: 5,
	maxAddPerRequest: 200,
	marketReferenceCents: {
		Divine: 300_000,
		Grand: 600_000,
		Holy: 150_000,
		Sacred: 1_200_000,
	},
	shop: { gems: 5000, rarity: "Holy" },
};

/** "Holy Chemistry Set: Skull Charm" (the set definition's name). */
export const chemistrySetName = (
	rarity: ChemistryRarity,
	targetName: string
): string => `${rarity} ${CHEMISTRY_SET_TYPE}: ${targetName}`;

/** "1 in 200" for a per-million chance (docs and the page). */
export function oneIn(perMillion: number): string {
	if (perMillion <= 0) {
		return "never";
	}
	return `1 in ${compactNumber(Math.round(1_000_000 / perMillion))}`;
}

/** "0.5%" for a per-million chance (docs and the page). */
export const percentOf = (perMillion: number): string =>
	`${Number((perMillion / 10_000).toFixed(3))}%`;
