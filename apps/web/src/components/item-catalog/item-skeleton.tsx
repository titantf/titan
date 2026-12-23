import { SampleSkeleton } from "@/components/site/skullet";

import { CatalogItemView } from "./item-detail";
import { SAMPLE_CATALOG_DETAIL } from "./samples";

/**
 * An item page while it loads: the real layout drawn from a sample under
 * Skullet's bones. Apart from the list's skeleton, so it does not bring the
 * list's code to an item's page.
 */
export function CatalogItemSkeleton() {
	return (
		<SampleSkeleton id="item-catalog-item" label="Loading the item">
			<CatalogItemView detail={SAMPLE_CATALOG_DETAIL} />
		</SampleSkeleton>
	);
}
