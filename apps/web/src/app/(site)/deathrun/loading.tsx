import { BoardLoading } from "@/components/stats/board-loading";
import { LoadingBlock } from "@/components/stats/loading-block";

const ROWS = ["a", "b", "c", "d", "e", "f", "g", "h"];

export default function DeathrunLoading() {
	return (
		<BoardLoading
			description="The best time of each runner on every Deathrun map, from the moment the runners are let go to the end of the course. Free runs and x10 or x1000 weapons have places of their own."
			id="deathrun"
			title="Deathrun records"
		>
			<LoadingBlock className="mb-4 h-9 rounded-lg" />
			<div className="space-y-2">
				{ROWS.map((row) => (
					<LoadingBlock className="h-20 rounded-xl" key={row} />
				))}
			</div>
		</BoardLoading>
	);
}
