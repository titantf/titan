import { LoadingPodium } from "@/components/stats/board-loading";
import { LoadingBlock } from "@/components/stats/loading-block";

/**
 * The season's leaderboard while it loads, inside `BoardLoading`: it stands
 * under the banner until the board is here.
 */
export function SeasonBoardLoading() {
	return (
		<section className="min-w-0 space-y-4">
			<div className="flex flex-wrap items-center justify-between gap-3">
				<h2 className="font-bold text-lg">Leaderboard</h2>
				<LoadingBlock className="h-8 max-w-80 rounded-lg" />
			</div>
			<LoadingPodium />
		</section>
	);
}
