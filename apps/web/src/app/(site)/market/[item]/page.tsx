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
import type { ItemListings as ItemListingsPage } from "@/components/market/types";
import { apiGetForPage, apiGetPublic } from "@/lib/api";

interface Props {
	params: Promise<{ item: string }>;
}

/** Request-cached so metadata and page share one fetch; unknown items → 404. */
const load = cache((ref: string) =>
	apiGetForPage<ItemListingsPage>(
		`/api/market/listings/item/${encodeURIComponent(ref)}`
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

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const data = await load((await params).item);
	return { title: `${plainText(data.item.name)} · Marketplace` };
}

/** Legacy market/<item_id>: accepts the new id or the legacy numeric item id. */
export default async function MarketItemPage({ params }: Props) {
	const initial = await load((await params).item);
	const { id } = initial.item;
	const [summary, history, sales, book] = await Promise.all([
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
					itemName={`${initial.item.quality} ${plainText(initial.item.name)}`}
				/>
			}
			initial={initial}
			market={{ book, history, sales, summary }}
		/>
	);
}
