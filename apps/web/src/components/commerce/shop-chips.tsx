"use client";

import { cn } from "@hype/ui/lib/utils";
import { HeartIcon } from "lucide-react";

import { SHOP_CATEGORIES } from "./shop-filters";

const CHIP = "shrink-0 rounded-full border px-3 py-1 text-xs transition-colors";

/** Category chips, led by a Favourites chip for signed-in players. */
export function ShopChips({
	category,
	favouriteCount,
	favouritesOnly,
	onCategory,
	onFavourites,
	signedIn,
}: {
	category: string;
	favouriteCount: number | null;
	favouritesOnly: boolean;
	onCategory: (category: string) => void;
	onFavourites: () => void;
	signedIn: boolean;
}) {
	return (
		<div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
			{signedIn ? (
				<button
					aria-pressed={favouritesOnly}
					className={cn(
						CHIP,
						"flex items-center gap-1",
						favouritesOnly
							? "border-rose-500 bg-rose-500 text-white"
							: "hover:bg-muted"
					)}
					onClick={onFavourites}
					type="button"
				>
					<HeartIcon
						className={cn("size-3", favouritesOnly && "fill-current")}
					/>
					Favourites
					{favouriteCount === null ? null : ` (${favouriteCount})`}
				</button>
			) : null}
			{SHOP_CATEGORIES.map((c) => (
				<button
					className={cn(
						CHIP,
						c === category && !favouritesOnly
							? "border-foreground bg-foreground text-background"
							: "hover:bg-muted"
					)}
					key={c}
					onClick={() => onCategory(c)}
					type="button"
				>
					{c}
				</button>
			))}
		</div>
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
	const what = search ? `Results for “${search}” in ${category}` : category;
	return total === null ? what : `${what} · ${total} items`;
}
