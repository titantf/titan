import { plainText } from "@hype/contracts/colour-codes";
import type {
	BuyOrderBook,
	MarketSummary,
	PriceHistory,
	SaleRecord,
} from "@hype/contracts/market-exchange";
import type { Metadata } from "next";
import { cache } from "react";

import { ItemListings } from "@/components/market/item-listings";
import { ItemTradePosts } from "@/components/market/posts/post-strips";
import type {
	ItemListings as ItemListingsPage,
	MarketItemPage as MarketItemRead,
} from "@/components/market/types";
import { apiGet, apiGetPublic, apiGetPublicForPage } from "@/lib/api";

interface Props {
	params: Promise<{ item: string }>;
}

/**
 * The item alone, request-cached so metadata and page share one read.
 * Unknown items → 404. Only this read can fail the page: every block below
 * it (listings included) has its own error state.
 */
const loadItem = cache((ref: string) =>
	apiGetPublicForPage<MarketItemRead>(
		`/api/market/items/${encodeURIComponent(ref)}`
	)
);

/** Seconds Next may reuse a public read of an item (the API allows 15). */
const REVALIDATE = 15;

/**
 * A public read of the item for the first paint. A failed read leaves its
 * block to the browser, which shows the error with a retry: the page itself
 * never fails because the chart could not be read.
 */
function read<T>(itemId: string, part: string): Promise<T | undefined> {
	return apiGetPublic<T>(
		`/api/market/items/${itemId}/${part}`,
		{},
		{ revalidate: REVALIDATE }
	).catch(() => undefined);
}

/**
 * The first page of listings (it carries the viewer's "can fulfil", so it is
 * read with the session). A failed read leaves the For sale panel to the
 * browser, like the blocks above.
 */
const readListings = (itemId: string) =>
	apiGet<ItemListingsPage>(`/api/market/listings/item/${itemId}`).catch(
		() => undefined
	);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { item } = await loadItem((await params).item);
	return { title: `${plainText(item.name)} · Market` };
}

/** Legacy market/<item_id>: accepts the new id or the legacy numeric item id. */
export default async function MarketItemPage({ params }: Props) {
	const { item } = await loadItem((await params).item);
	const { id } = item;
	const [listings, summary, history, sales, book] = await Promise.all([
		readListings(id),
		read<MarketSummary>(id, "summary"),
		read<PriceHistory>(id, "history"),
		read<{ items: SaleRecord[] }>(id, "sales"),
		read<BuyOrderBook>(id, "orders"),
	]);
	return (
		<ItemListings
			extra={
				<ItemTradePosts
					itemId={id}
					itemName={`${item.quality} ${plainText(item.name)}`}
				/>
			}
			initial={listings}
			item={item}
			market={{ book, history, sales, summary }}
		/>
	);
}
