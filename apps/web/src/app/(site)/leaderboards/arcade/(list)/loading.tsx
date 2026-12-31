import { ArcadeGameNav } from "@/components/stats/arcade-game-nav";
import { LOADING_ARCADE } from "@/components/stats/board-samples";
import { CasinoTable } from "@/components/stats/leaderboard-tables";
import { ScopedBoardLoading } from "@/components/stats/scoped-board-loading";

export default function ArcadeBoardLoading() {
	return (
		<ScopedBoardLoading
			basePath="/leaderboards/arcade"
			description="The top 25 players by arcade wins: coinflips, jackpots, safes and lotteries."
			id="arcade"
			nav={<ArcadeGameNav />}
			title="Arcade leaderboards"
		>
			<CasinoTable rows={LOADING_ARCADE} />
		</ScopedBoardLoading>
	);
}
