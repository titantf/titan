import { notFound } from "next/navigation";

import { LiveTradeFloat } from "@/components/market/live-trade/live-trade-lazy";
import { LiveTradeStart } from "@/components/market/live-trade/live-trade-start";
import { liveTradesOpen } from "@/components/market/live-trade/open";
import { TradingPage } from "@/components/market/trading-page";
import { tradingSeo } from "@/config/trading-pages";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata(tradingSeo("live"));

/** Where a live trade starts (#535). Not there while the flag is off. */
export default async function LiveTradingPage() {
	if (!(await liveTradesOpen())) {
		notFound();
	}
	return (
		<TradingPage view="live">
			<LiveTradeStart />
			<LiveTradeFloat tester />
		</TradingPage>
	);
}
