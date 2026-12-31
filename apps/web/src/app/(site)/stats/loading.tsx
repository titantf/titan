import { PageContainer, PageHeader } from "@/components/site/page-header";
import { LoadingPart } from "@/components/site/skullet";
import { SAMPLE_STATISTICS } from "@/components/stats/samples";
import { StatTile } from "@/components/stats/stat-tile";
import { StatisticsDashboard } from "@/components/stats/statistics-dashboard";

/**
 * Statistics while they load: the real header, item counter and the tab of
 * the address drawn from layout samples, every word and number hidden behind
 * skeleton blocks.
 */
export default function Loading() {
	return (
		<PageContainer className="max-w-7xl">
			<LoadingPart id="statistics" label="Loading the statistics" loading>
				<PageHeader
					description="Updated 1 Jan 2026, 00:14 · regenerated daily at 00:14 UTC. Days and hours are grouped in UTC."
					title="Statistics"
				/>
				{/* The live item counter's two tiles (item-counter.tsx), without its polling. */}
				<div className="mb-6 grid grid-cols-2 gap-2 sm:max-w-md">
					<StatTile icon="items" label="Items in existence" value="1,234,567" />
					<StatTile icon="bolt" label="Latest item number" value="#1,234,567" />
				</div>
				<StatisticsDashboard data={SAMPLE_STATISTICS} />
			</LoadingPart>
		</PageContainer>
	);
}
