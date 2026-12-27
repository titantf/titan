import { BoardLoading } from "@/components/stats/board-loading";
import {
	LOADING_HUNTERS,
	LOADING_WANTED,
} from "@/components/stats/board-samples";
import {
	HuntersTable,
	WantedTable,
} from "@/components/stats/bounty-board-tables";
import { LoadingBlock } from "@/components/stats/loading-block";
import { StatGrid, StatTile } from "@/components/stats/stat-tile";

const TILES = [
	"Credits on offer",
	"Open bounties",
	"Players wanted",
	"Credits collected",
	"Bounties collected",
	"Bounty hunters",
];

const HEADING = "mb-2 font-display font-extrabold text-xl uppercase";

export default function BountiesLoading() {
	return (
		<BoardLoading
			description="Put credits on a player's head with !bounty on any server. Whoever kills them collects every open bounty on them."
			id="bounties"
			title="Bounties"
		>
			<StatGrid className="mb-6">
				{TILES.map((label) => (
					<StatTile key={label} label={label} value="12,345" />
				))}
			</StatGrid>
			<section className="mb-6">
				<h2 className={HEADING}>Trophy wall</h2>
				<LoadingBlock className="h-[213px] rounded-2xl sm:h-[255px]" />
			</section>
			<div className="grid gap-6 lg:grid-cols-2">
				<section className="min-w-0">
					<h2 className={HEADING}>Most wanted</h2>
					<WantedTable rows={LOADING_WANTED} />
				</section>
				<section className="min-w-0">
					<h2 className={HEADING}>Top hunters</h2>
					<HuntersTable rows={LOADING_HUNTERS} />
				</section>
			</div>
		</BoardLoading>
	);
}
