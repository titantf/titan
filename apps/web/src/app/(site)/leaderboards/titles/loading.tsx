import { BoardLoading } from "@/components/stats/board-loading";
import { LOADING_TITLES } from "@/components/stats/board-samples";
import { TitlesBoardTable } from "@/components/titles/titles-board-table";

export default function TitlesBoardLoading() {
	return (
		<BoardLoading
			description="Every day or week a player held a title counts once. Ties go to the rarer title, then to whoever got there first. See today's races"
			id="titles"
			title="Most titles"
		>
			<TitlesBoardTable rows={LOADING_TITLES} />
		</BoardLoading>
	);
}
