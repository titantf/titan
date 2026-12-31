// `!outpost <item>` (#1932): the listings with an item on either side. Each
// collection reads the words the way its own board on the website does, so the
// game and the site find the same listings. The words only ever pick known
// items of the two catalogs: a player's text is never a pattern in a query.
import type { Tf2ListingDoc } from "@hype/db";

import { searchedItemIds } from "../../market/trade-post-list";
import { withoutHiddenMatches } from "../../market/trade-post-sight";
import { searchText } from "../../tf2/trading/catalog/search-text";
import { resolveSearch } from "../../tf2/trading/items/search";
import { listingBrowseFilter } from "../../tf2/trading/listings/listing-service";
import { tradingDeps } from "../../tf2/trading/live-deps";
import { asFilter } from "../../tf2/trading/posts/post-store";

/**
 * Open titan posts with a searched item, or null when no item has that name.
 * The game is nobody's own view: what is inside a present is never found.
 */
export async function titanItemFilter(item: string) {
	const itemIds = await searchedItemIds(item);
	if (itemIds.length === 0) {
		return null;
	}
	return withoutHiddenMatches(
		{ itemIds: { $in: itemIds }, status: "open" },
		async () => [{ itemIds, wanted: true }],
		null
	);
}

/**
 * TF2 listings that have or want a searched item, or null when the text has
 * no letter or digit the catalog knows: such a search would fit every item.
 */
export async function tf2ItemFilter(item: string) {
	if (!searchText(item)) {
		return null;
	}
	return asFilter<Tf2ListingDoc>(
		listingBrowseFilter(
			{ side: "any", state: "live" },
			await resolveSearch(tradingDeps(), { q: item })
		)
	);
}
