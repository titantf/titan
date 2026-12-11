import type { BrowsePage, MarketPulse } from "@hype/contracts/market-browse";
import type { SupplyPage } from "@hype/contracts/supply";
import type { Metadata } from "next";
import type { MarketFilters } from "@/components/market/browse/filters";
import {
	browseApiQuery,
	isPersonal,
	parseMarketView,
} from "@/components/market/browse/filters";
import { MarketBrowser } from "@/components/market/market-browser";
import type { CursorPage, Mysterybox } from "@/components/market/types";
import { apiGet, apiGetOrNull, apiGetPublic } from "@/lib/api";
import { getMe } from "@/lib/session";

export const metadata: Metadata = {
	description:
		"Buy from other players, sell what you do not use, or trade item for item.",
	title: "Marketplace",
};

/** Seconds Next may reuse the viewer-independent reads (the API caches them 15 s). */
const REVALIDATE = 15;
/** A read that failed is left to the client view, which shows it with Retry. */
const none = () => undefined;

/**
 * The grid for the filters of the link. "I can afford" and "I can trade for
 * it" depend on the viewer: that read carries the session and is never
 * shared; every other one is the same for everyone.
 */
function loadGrid(filters: MarketFilters, signedIn: boolean) {
	const query = browseApiQuery(filters, { signedIn });
	if (signedIn && isPersonal(filters)) {
		return apiGet<BrowsePage>("/api/market/browse", query).catch(none);
	}
	return apiGetPublic<BrowsePage>("/api/market/browse", query, {
		revalidate: REVALIDATE,
	}).catch(none);
}

/** The Supply Store's limited offers (viewer aware, not cached). */
const loadLimited = () =>
	apiGetOrNull<SupplyPage>("/api/commerce/supply", { limited: 1 })
		.then((page) => page ?? undefined)
		.catch(none);

export default async function MarketPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	// Tab, filters, sort, page and `?sell=<inventoryItemId>` (the inventory's
	// "List on Marketplace"), all from the link.
	const view = parseMarketView(await searchParams);
	const signedIn = Boolean(await getMe());
	const onListings = view.tab === "listings";
	const [page, pulse, boxes, limited] = await Promise.all([
		onListings ? loadGrid(view.filters, signedIn) : undefined,
		apiGetPublic<MarketPulse>(
			"/api/market/pulse",
			{},
			{ revalidate: REVALIDATE }
		).catch(none),
		view.tab === "mysteryboxes"
			? apiGet<CursorPage<Mysterybox>>("/api/market/mysteryboxes").catch(none)
			: undefined,
		onListings ? loadLimited() : undefined,
	]);
	return (
		<MarketBrowser
			initialBoxes={boxes}
			initialLimited={limited}
			initialPage={page}
			initialPulse={pulse}
			initialView={view}
		/>
	);
}
