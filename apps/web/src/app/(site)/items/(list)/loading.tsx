import { CatalogListSkeleton } from "@/components/item-catalog/catalog-skeletons";
import { MarketTabs } from "@/components/market/browse/market-tabs";
import { PageContainer, PageHeader } from "@/components/site/page-header";

/**
 * The catalog while it loads: the real header over Skullet's grid. In its own
 * route group, so an item's page does not load the list's code as well.
 */
export default function ItemCatalogLoading() {
	return (
		<PageContainer className="max-w-7xl">
			<MarketTabs />
			<PageHeader
				description="Every item on titan.tf, whether you own it or not: what it is, how to get it and what it is worth."
				title="Item Catalog"
			/>
			<CatalogListSkeleton />
		</PageContainer>
	);
}
