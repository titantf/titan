import { cn } from "@hype/ui/lib/utils";

import { resultText } from "./auction-list";
import type { ViewerState } from "./auction-rules";
import type { Auction } from "./types";

/** The foot of the hero after the end: one sentence on the outcome. */
export function ResultStrip({
	auction,
	state,
}: {
	auction: Auction;
	state: ViewerState;
}) {
	const good = state === "won" || state === "sold";
	return (
		<p
			className={cn(
				"relative px-4 py-2.5 text-sm sm:px-6",
				good ? "bg-success/10" : "bg-muted/60"
			)}
		>
			{resultText(auction, state)}
		</p>
	);
}
