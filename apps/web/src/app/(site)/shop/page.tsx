import type { ShopBundles } from "@hype/contracts/shop-bundles";
import type { ShopFront } from "@hype/contracts/shop-front";
import type { ShopSeasonal } from "@hype/contracts/shop-seasonal";
import type { SupplyPage } from "@hype/contracts/supply";
import type { Metadata } from "next";

import { frontBundles } from "@/components/commerce/front/front-bundles";
import type { InitialShelves } from "@/components/commerce/front/shop-shelves";
import {
	favouritesParam,
	isFrontPage,
	kindParam,
	listsCatalogue,
	lookParam,
	namesCategory,
	parseShopFilters,
	shopItemsQuery,
} from "@/components/commerce/shop-filters";
import { shopLink } from "@/components/commerce/shop-link";
import { ShopStart } from "@/components/commerce/shop-start";
import type { Paged, ShopItem } from "@/components/commerce/types";
import { itemParam } from "@/components/items/share/shared-item";
import { breadcrumbList, JsonLd } from "@/components/seo/json-ld";
import { apiGet, apiGetOrNull, apiGetPublic } from "@/lib/api";
import { optionalRead } from "@/lib/optional-read";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
	description:
		"Spend credits in the Titan shop: name tags, chat and name dyes, battle calls, death cries, taunt reactions and other TF2 server cosmetics and consumables.",
	path: "/shop",
	title: "Shop",
});

/**
 * The front page's shelves (#1423), in the first HTML: today's deals, new and
 * popular items, seasonal ones, bundles and the Supply Store with its daily
 * drop. Not from the data cache: the countdowns run on this answer's time. A
 * part that fails is left out here and asked for again by the browser.
 */
async function loadShelves(): Promise<InitialShelves> {
	const [front, seasonal, supply, bundles] = await Promise.all([
		apiGet<ShopFront>("/api/commerce/shop/front").catch(() => undefined),
		apiGet<ShopSeasonal>("/api/commerce/shop/seasonal").catch(() => undefined),
		apiGetOrNull<SupplyPage>("/api/commerce/supply").catch(() => null),
		optionalRead(apiGetPublic<ShopBundles>("/api/commerce/shop/bundles")),
	]);
	return {
		bundles: bundles ? frontBundles(bundles) : undefined,
		front,
		seasonal,
		supply: supply ?? undefined,
	};
}

export default async function ShopPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const params = await searchParams;
	const filters = parseShopFilters(params);
	// Viewer-independent catalogue (the API marks it cacheFor 30 s): shared
	// through Next's data cache and rendered into the first HTML. The Titan+
	// perks are no shop items, so their chip fetches nothing.
	const kind = kindParam(params);
	const [initialData, shelves] = await Promise.all([
		listsCatalogue(filters, kind)
			? apiGetPublic<Paged<ShopItem>>(
					"/api/commerce/shop/items",
					shopItemsQuery(filters, kind),
					{ revalidate: 30 }
				).catch(() => undefined)
			: undefined,
		isFrontPage(params) ? loadShelves() : undefined,
	]);
	const chosen = namesCategory(params);
	const look = lookParam(params);
	const item = itemParam(params);
	return (
		<>
			<JsonLd data={breadcrumbList([{ name: "Shop", path: "/shop" }])} />
			<ShopStart
				initialChosen={chosen}
				initialData={initialData}
				initialFavourites={favouritesParam(params)}
				initialFilters={filters}
				initialItem={item}
				initialKind={kind}
				initialLook={look}
				link={shopLink(params)}
				shelves={shelves}
			/>
		</>
	);
}
