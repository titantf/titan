import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { LiveTradePreview } from "@/components/market/live-trade/live-trade-preview";
import { SAMPLE_STATES } from "@/components/market/live-trade/sample-trade";

export const metadata: Metadata = {
	robots: { follow: false, index: false },
	title: "Live trade preview",
};

/**
 * Dev only: the live trade on sample data (no API call), for screenshots
 * and design review. The other player is scripted. `?state=` jumps to a
 * state (the list is in sample-trade.ts; the default plays the whole flow
 * from the invite), `?freeze=1` stops the clock, `?seed=` picks another
 * script, `?controls=0` hides the reviewer's panel. Production answers 404.
 */
export default async function LiveTradePreviewPage({
	searchParams,
}: {
	searchParams: Promise<{
		controls?: string;
		freeze?: string;
		run?: string;
		seed?: string;
		state?: string;
	}>;
}) {
	if (process.env.NODE_ENV === "production") {
		notFound();
	}
	const { controls, freeze, run, seed, state } = await searchParams;
	const picked = SAMPLE_STATES.find((s) => s === state) ?? "play";
	const seedNumber = Number(seed) || 7;
	// One clock for the server render and the browser, so both draw the same.
	const now = Math.floor(Date.now() / 1000) * 1000;
	return (
		<LiveTradePreview
			controls={controls !== "0"}
			freeze={freeze === "1"}
			key={`${picked}-${seedNumber}-${freeze}-${run}`}
			now={now}
			seed={seedNumber}
			state={picked}
		/>
	);
}
