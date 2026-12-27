"use client";

import { itemTypeName } from "@hype/contracts/item-type-names";
import {
	SHOWN_SHOP_CATEGORY_GROUPS,
	SHOWN_SHOP_ITEM_CATEGORIES,
} from "@hype/contracts/shop-categories";
import { isSiteLookType } from "@hype/contracts/site-items";
import { cn } from "@hype/ui/lib/utils";
import { HeartIcon } from "lucide-react";

import { CategoryChips } from "@/components/site/category-chips";
import { FilterChip } from "@/components/site/filter-chip";
import { countLabel } from "@/lib/format";

import { SITE_LOOK_CATEGORY } from "./shop-filters";

/** "Any", then everything worn on the site under one chip, then the rest. */
const CHIPS = [
	"Any",
	SITE_LOOK_CATEGORY,
	...SHOWN_SHOP_ITEM_CATEGORIES.filter((c) => !isSiteLookType(c)),
];

/**
 * Category chips, led by a Favourites chip for signed-in players: the shared
 * row the inventory uses, wrapping and folding behind "Show all" (#1158);
 * unfolded (`wrap`) in the phone's filter sheet. The full list is in groups
 * (#1972), the ones of the in-game Browse list.
 */
export function ShopChips({
	category,
	favouriteCount,
	favouritesOnly,
	onCategory,
	onFavourites,
	signedIn,
	wrap = false,
}: {
	category: string;
	favouriteCount: number | null;
	favouritesOnly: boolean;
	onCategory: (category: string) => void;
	onFavourites: () => void;
	signedIn: boolean;
	wrap?: boolean;
}) {
	const favourites = signedIn ? (
		<FilterChip
			count={favouriteCount ?? undefined}
			onClick={onFavourites}
			pressed={favouritesOnly}
			size="sm"
		>
			<HeartIcon
				aria-hidden="true"
				className={cn("size-3", favouritesOnly && "fill-current")}
			/>
			Favourites
		</FilterChip>
	) : null;
	return (
		<CategoryChips
			categories={CHIPS}
			category={favouritesOnly ? "" : category}
			className="flex"
			fold={!wrap}
			groups={SHOWN_SHOP_CATEGORY_GROUPS}
			lead={favourites}
			onChange={onCategory}
		/>
	);
}

/** The line above the grid: what is shown and how many. */
export function shopSummary({
	category,
	favouritesOnly,
	search,
	total,
}: {
	category: string;
	favouritesOnly: boolean;
	search: string;
	total: number | null;
}): string {
	if (favouritesOnly) {
		return "Your favourites";
	}
	const name = itemTypeName(category);
	const what = search ? `Results for “${search}” in ${name}` : name;
	return total === null ? what : `${what} · ${countLabel(total, "item")}`;
}
