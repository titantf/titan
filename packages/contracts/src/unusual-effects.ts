// Unusual titles (#1449): a title or building title from a chest has a small
// chance to come out with a TF2 Unusual effect. The effect belongs to that one
// copy (`InventoryItem.unusual`, an effect id) and stays with it when it
// changes hands.
//
// The chest's odds and the server's roll read the chance from here. Free of
// zod and of the effect list (./unusual-effect-list.ts, server only): web and
// native import this file.
import { isBuildingTitleItemType } from "./building-titles";
import { isTitleItemType } from "./player-titles";

/** Chance in percent that a title or building title from a chest is Unusual. */
export const UNUSUAL_TITLE_CHANCE_PCT = 5;

/** An Unusual effect as shown: TF2's effect id and English name. */
export interface UnusualEffectView {
	id: number;
	name: string;
}

/** Whether a chest can give an item of this type as Unusual. */
export const canBeUnusual = (type: string | null | undefined): boolean =>
	isTitleItemType(type) || isBuildingTitleItemType(type);

/** "Unusual Effect: Burning Flames", as TF2 words it. */
export const unusualLine = (unusual: Pick<UnusualEffectView, "name">): string =>
	`Unusual Effect: ${unusual.name}`;

/** `name` with "Unusual" in front when the copy has an effect. */
export const unusualName = (
	unusual: UnusualEffectView | null | undefined,
	name: string
): string => (unusual ? `Unusual ${name}` : name);
