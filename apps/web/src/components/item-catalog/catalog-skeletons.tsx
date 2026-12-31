import { SampleSkeleton } from "@/components/site/skullet";

import { CatalogBrowser } from "./catalog-browser";
import { SAMPLE_CATALOG_PAGE, SAMPLE_CATALOG_STATE } from "./samples";

const SAMPLE_DATA = { ok: true as const, page: SAMPLE_CATALOG_PAGE };

/**
 * The catalog grid while it loads: the real toolbar and tiles drawn from
 * layout samples under Skullet's bones (the samples never show).
 */
export function CatalogListSkeleton() {
	return (
		<SampleSkeleton
			id="item-catalog"
			label="Loading the item catalog"
			wholePage
		>
			<CatalogBrowser data={SAMPLE_DATA} state={SAMPLE_CATALOG_STATE} />
		</SampleSkeleton>
	);
}
