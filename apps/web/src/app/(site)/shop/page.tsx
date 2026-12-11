import type { Metadata } from "next";

import {
	parseShopFilters,
	shopItemsQuery,
} from "@/components/commerce/shop-filters";
import { ShopView } from "@/components/commerce/shop-view";
import type { Paged, ShopItem } from "@/components/commerce/types";
import { apiGetPublic } from "@/lib/api";

export const metadata: Metadata = {
	description: "Buy cosmetics, consumables and more with credits.",
	title: "Shop",
};

export default async function ShopPage({
	searchParams,
}: {
	searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
	const filters = parseShopFilters(await searchParams);
	// Viewer-independent catalogue (the API marks it cacheFor 30 s): shared
	// through Next's data cache and rendered into the first HTML.
	const initialData = await apiGetPublic<Paged<ShopItem>>(
		"/api/commerce/shop/items",
		shopItemsQuery(filters),
		{ revalidate: 30 }
	).catch(() => undefined);
	return <ShopView initialData={initialData} initialFilters={filters} />;
}
