import { BoardLoading, LoadingPodium } from "@/components/stats/board-loading";
import { LOADING_PLAYTIME } from "@/components/stats/board-samples";
import { PeriodSwitch } from "@/components/stats/period-switch";
import { PlaytimeTable } from "@/components/stats/time-and-wealth-tables";

export default function PlaytimeLoading() {
	return (
		<BoardLoading
			description="Top 25 players by hours on Titan servers, this week. This week is the last 7 days (UTC), today included. In game: !toptime."
			id="playtime"
			title="Time played"
		>
			<PeriodSwitch basePath="/leaderboards/playtime" period="week" />
			<LoadingPodium />
			<PlaytimeTable
				caption="Time played"
				empty="Nobody has played yet."
				rows={LOADING_PLAYTIME}
			/>
		</BoardLoading>
	);
}
