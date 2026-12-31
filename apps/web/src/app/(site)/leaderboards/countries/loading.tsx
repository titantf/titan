import { BoardLoading } from "@/components/stats/board-loading";
import { LOADING_REGIONS } from "@/components/stats/board-samples";
import { LoadingBlock } from "@/components/stats/loading-block";
import { RegionStandingsStrip } from "@/components/stats/region-standings";

export default function CountriesLoading() {
	return (
		<BoardLoading
			description="Regions and countries against each other, by the total XP of their players. Open one to see its players."
			id="countries"
			title="Country leaderboards"
		>
			<RegionStandingsStrip regions={LOADING_REGIONS} />
			<section className="space-y-2">
				<div className="flex flex-wrap items-center justify-between gap-2">
					<h2 className="font-display font-extrabold text-xl uppercase">
						Countries
					</h2>
					<LoadingBlock className="h-8 max-w-72 rounded-full" />
				</div>
				<LoadingBlock className="h-[325px] rounded-[1.125rem] sm:h-[462px]" />
			</section>
		</BoardLoading>
	);
}
