import { CatalogItemSkeleton } from "@/components/item-catalog/item-skeleton";
import { PageContainer } from "@/components/site/page-header";

/** An item page while it loads: its layout under Skullet's bones. */
export default function CatalogItemLoading() {
	return (
		<PageContainer>
			<CatalogItemSkeleton />
		</PageContainer>
	);
}
