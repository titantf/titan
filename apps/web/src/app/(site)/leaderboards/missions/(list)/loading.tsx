import { BoardLoading } from "@/components/stats/board-loading";
import { LoadingBlock } from "@/components/stats/loading-block";
import { MissionHeading } from "@/components/stats/mission-heading";
import { MissionPages } from "@/components/stats/mission-pages";
import { MissionsLoadingView } from "@/components/stats/missions-loading-view";

const CARDS = ["a", "b", "c", "d", "e", "f", "g", "h"];

/** The grid of mission-cards.tsx. */
function LoadingCards() {
	return (
		<div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
			{CARDS.map((card) => (
				<LoadingBlock className="h-52 rounded-xl sm:h-72" key={card} />
			))}
		</div>
	);
}

export default function MissionsLoading() {
	return (
		<MissionsLoadingView
			cards={
				<BoardLoading id="missions-map">
					<LoadingCards />
				</BoardLoading>
			}
			overview={
				<BoardLoading
					description="The fastest teams on every MvM mission, solo or together, and the best time of each wave. Which runs count"
					id="missions"
					title="MvM records"
				>
					<MissionPages shown="missions" />
					<MissionHeading id="missions-loading">
						Missions with times
					</MissionHeading>
					<LoadingCards />
				</BoardLoading>
			}
		/>
	);
}
