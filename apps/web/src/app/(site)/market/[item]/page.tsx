import { plainText } from "@hype/contracts/colour-codes";
import { qualifiedName } from "@hype/contracts/items";
import type {
	BuyOrderBook,
	ItemViewerState,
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
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { apiGet, apiGetPublic, apiGetPublicForPage } from "@/lib/api";
import { itemDescriptionLine } from "@/lib/item-description";
import { optionalRead } from "@/lib/optional-read";
import { describe, pageMetadata } from "@/lib/seo";
import { productNode } from "@/lib/seo-schema";
import { plural } from "@/lib/seo-schema-social";
import { article, credits } from "@/lib/seo-schema-workshop";
import { getMe } from "@/lib/session";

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

/**
 * What the signed-in viewer has and ordered of the item. Its buttons are in
 * the first paint: read by the browser they came late and pushed the page
 * down on a phone (#3563).
 */
async function readViewer(itemId: string) {
	if (!(await getMe())) {
		return;
	}
	const viewer = await optionalRead(
		apiGet<ItemViewerState>(`/api/market/items/${itemId}/me`)
	);
	return viewer ?? undefined;
}

/** The market's numbers for the description, when the summary could be read. */
function marketFacts(summary: MarketSummary | undefined): string {
	if (!summary) {
		return "";
	}
	const facts = [
		summary.lowestListing === null
			? "no listings right now"
			: `listed from ${credits(summary.lowestListing)}`,
		`${plural(summary.volume7d, "sale")} in the last 7 days`,
		summary.orderCount > 0 ? plural(summary.orderCount, "buy order") : null,
	];
	return `On the market: ${facts.filter(Boolean).join(", ")}.`;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
	const { item } = await loadItem((await params).item);
	// The same public read the page makes (Next's data cache shares it).
	const summary = await read<MarketSummary>(item.id, "summary");
	const name = qualifiedName(item.quality, plainText(item.name));
	return pageMetadata({
		description: describe(
			[
				`${name}, ${article(item.type || "item")} traded for credits on titan.tf.`,
				marketFacts(summary),
				itemDescriptionLine(item.description),
			]
				.filter(Boolean)
				.join(" ")
		),
		// The share picture is the segment's opengraph-image.tsx.
		image: null,
		path: `/market/${item.id}`,
		title: `${plainText(item.name)} · Market`,
	});
}

/** Legacy market/<item_id>: accepts the new id or the legacy numeric item id. */
export default async function MarketItemPage({ params }: Props) {
	const { item } = await loadItem((await params).item);
	const { id } = item;
	const [listings, summary, history, sales, book, viewer] = await Promise.all([
		readListings(id),
		read<MarketSummary>(id, "summary"),
		read<PriceHistory>(id, "history"),
		read<{ items: SaleRecord[] }>(id, "sales"),
		read<BuyOrderBook>(id, "orders"),
		readViewer(id),
	]);
	const path = `/market/${id}`;
	const name = qualifiedName(item.quality, plainText(item.name));
	return (
		<>
			<JsonLd
				data={[
					// Prices are in site credits, not a currency: no Offer.
					productNode({
						category: item.type,
						description: describe(itemDescriptionLine(item.description), 500),
						image: item.image,
						name,
						path,
						sku: id,
					}),
					breadcrumbList([
						{ name: "Market", path: "/market" },
						{ name: plainText(item.name), path },
					]),
				]}
			/>
			<ItemListings
				extra={<ItemTradePosts itemId={id} itemName={name} />}
				initial={listings}
				item={item}
				market={{ book, history, sales, summary, viewer }}
			/>
		</>
	);
}
