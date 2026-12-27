import { BoardLoading, LoadingPodium } from "@/components/stats/board-loading";
import { LOADING_RICHEST } from "@/components/stats/board-samples";
import { RichestTable } from "@/components/stats/time-and-wealth-tables";

export default function RichestLoading() {
	return (
		<BoardLoading
			description="Top 25 players by net worth: credits plus the store value of every item they own, the same figure as !networth in game. Players with a private profile or inventory are not listed. Updated every hour."
			id="richest"
			title="Richest"
		>
			<LoadingPodium />
			<RichestTable rows={LOADING_RICHEST} />
		</BoardLoading>
	);
}
