import { parseMarketView } from "@/components/market/browse/filters";
import { MarketBrowser } from "@/components/market/market-browser";
import { SAMPLE_BROWSE_PAGE, SAMPLE_PULSE } from "@/components/market/samples";
import { SampleSkeleton } from "@/components/site/skullet";

/**
 * About one screen of sample, on a phone and a desktop alike. Skullet measures
 * every word of the skeleton in the browser before the page can paint, so a
 * full page of sample cost phones over two seconds; what is below the fold
 * never shows before the real page lands.
 */
const LOADING_PAGE = {
	...SAMPLE_BROWSE_PAGE,
	items: SAMPLE_BROWSE_PAGE.items.slice(0, 6),
};
const LOADING_PULSE = {
	...SAMPLE_PULSE,
	justListed: SAMPLE_PULSE.justListed.slice(0, 4),
	mostTraded: SAMPLE_PULSE.mostTraded.slice(0, 4),
	ticker: SAMPLE_PULSE.ticker.slice(0, 6),
	wanted: SAMPLE_PULSE.wanted.slice(0, 4),
};

/**
 * The market page while it loads: the real tape, header, shelves and grid,
 * drawn from sample data as skeleton bones (the sample never shows).
 */
export default function MarketLoading() {
	return (
		<SampleSkeleton id="market" label="Loading the marketplace">
			<MarketBrowser
				initialPage={LOADING_PAGE}
				initialPulse={LOADING_PULSE}
				initialView={parseMarketView({})}
			/>
		</SampleSkeleton>
	);
}
