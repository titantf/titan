import type { ItemQuality } from "@hype/contracts/items";
import { MEDAL_RARITIES, medalRarity } from "@hype/contracts/medal-rarity";

import { group, type MedalGroup } from "./medal-types";

/* The medal page's order (#1478): by family, or by rarity either way round. */

export type MedalOrder = "family" | "rarest" | "common";

export const MEDAL_ORDERS: readonly { label: string; value: MedalOrder }[] = [
	{ label: "By family", value: "family" },
	{ label: "Rarest first", value: "rarest" },
	{ label: "Rarest last", value: "common" },
];

export const isMedalOrder = (value: unknown): value is MedalOrder =>
	MEDAL_ORDERS.some((order) => order.value === value);

export const isMedalRarity = (value: unknown): value is ItemQuality =>
	MEDAL_RARITIES.some((quality) => quality === value);

/** The groups of the page: the families as they are, or one per rarity. */
export function orderMedals(
	families: readonly MedalGroup[],
	order: MedalOrder
): MedalGroup[] {
	if (order === "family") {
		return [...families];
	}
	const all = families.flatMap((g) => g.medals);
	const rarities =
		order === "rarest" ? [...MEDAL_RARITIES].reverse() : MEDAL_RARITIES;
	return rarities.flatMap((quality) => {
		const medals = all.filter((m) => medalRarity(m.id) === quality);
		const [first] = medals;
		return first
			? [
					group(
						first.family,
						quality,
						`Every ${quality} medal, from every family.`,
						medals
					),
				]
			: [];
	});
}
