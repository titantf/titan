import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { MarketItemPreview } from "@/components/market/item-market/market-item-preview";
import { HOUR_MS } from "@/components/market/item-market/price-history";
import type { SampleState } from "@/components/market/item-market/sample-market";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Market item preview",
};

const STATES: SampleState[] = ["busy", "new", "listings", "signed-out"];

/**
 * Dev only: the market item page on sample data (no API call), for
 * screenshots and design review. `?state=new` is an item nobody has sold yet,
 * `?state=listings` is the page with listings only (what the API serves
 * today), `?state=signed-out` is a visitor. Production answers 404.
 */
export default async function MarketPreviewPage({
	searchParams,
}: {
	searchParams: Promise<{ state?: string }>;
}) {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const { state } = await searchParams;
	const picked = STATES.find((s) => s === state) ?? "busy";
	// One clock for the server render and the browser, so both draw the same.
	const now = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
	return <MarketItemPreview now={now} state={picked} />;
}
