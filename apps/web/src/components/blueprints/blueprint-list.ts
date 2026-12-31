import {
	BLUEPRINT_CATEGORIES,
	type BlueprintCategory,
} from "@hype/contracts/blueprints";
import { ITEM_QUALITIES } from "@hype/contracts/items";
import { defineList, flag, oneOf } from "@hype/ui/lib/list-memory";

export interface BlueprintFilterValues {
	category: BlueprintCategory | "all";
	onlyReady: boolean;
	quality: string;
}

/** The filters of the Blueprints page, as the player left them. */
export const BLUEPRINT_LIST = defineList<BlueprintFilterValues>("blueprints", {
	category: oneOf<BlueprintCategory | "all">(
		["all", ...BLUEPRINT_CATEGORIES],
		"all"
	),
	onlyReady: flag(),
	quality: oneOf<string>(["all", ...ITEM_QUALITIES], "all"),
});

/**
 * The kept filters that the page can show and undo now: not a category or a
 * quality that no recipe has any more, and "I can craft this now" only signed
 * in.
 */
export const usableFilters = (
	{ category, onlyReady, quality }: BlueprintFilterValues,
	page: {
		categories: readonly BlueprintCategory[];
		qualities: readonly string[];
		signedIn: boolean;
	}
): BlueprintFilterValues => ({
	category:
		category !== "all" && page.categories.includes(category) ? category : "all",
	onlyReady: onlyReady && page.signedIn,
	quality: page.qualities.includes(quality) ? quality : "all",
});
