import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";

/** What a grid with nothing in it says: the words or the type it looked for. */
function emptyTitle(search: string, category: string, siteMatches: boolean) {
	if (search) {
		return siteMatches
			? `No other shop item matches “${search}”`
			: `No shop items match “${search}”`;
	}
	return category === "Any"
		? "No items in the shop right now"
		: "No items of this type in the shop right now";
}

/** The shop's grid without a single item: why, and the way back to all. */
export function ShopEmpty({
	category,
	favouritesOnly,
	onEverything,
	search,
	siteMatches,
}: {
	category: string;
	favouritesOnly: boolean;
	/** Clears the search, the type and the favourites. */
	onEverything: () => void;
	search: string;
	/** Site look items matched the search above the grid. */
	siteMatches: boolean;
}) {
	const all = category === "Any" && !favouritesOnly;
	return (
		<Empty className="border border-dashed">
			<EmptyHeader>
				<EmptyTitle>
					{favouritesOnly
						? "Nothing of your wishlist is in the shop"
						: emptyTitle(search, category, siteMatches)}
				</EmptyTitle>
				{favouritesOnly ? (
					<EmptyDescription>
						Tap the heart on any item to put it on your wishlist. What the shop
						sells of it shows here.
					</EmptyDescription>
				) : null}
				{search && !favouritesOnly ? (
					<EmptyDescription>
						{all
							? "Try fewer or shorter words."
							: "Try fewer or shorter words, or look in every item type."}
					</EmptyDescription>
				) : null}
			</EmptyHeader>
			{all && !search ? null : (
				<EmptyContent>
					<Button
						className="max-md:h-11"
						onClick={onEverything}
						variant="outline"
					>
						Show all shop items
					</Button>
				</EmptyContent>
			)}
		</Empty>
	);
}
