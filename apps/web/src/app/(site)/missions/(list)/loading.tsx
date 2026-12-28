import { BoardLoading } from "@/components/stats/board-loading";
import { LoadingBlock } from "@/components/stats/loading-block";
import { MissionPages } from "@/components/stats/mission-pages";

const MAPS = ["a", "b", "c"];

export default function MissionsLoading() {
	return (
		<BoardLoading
			description="Every mission with its best time and stars."
			id="missions"
			title="MvM missions"
		>
			<MissionPages shown="missions" />
			<div className="space-y-3">
				<LoadingBlock className="h-9 rounded-lg" />
				{MAPS.map((map) => (
					<LoadingBlock className="h-96 rounded-xl" key={map} />
				))}
			</div>
		</BoardLoading>
	);
}
