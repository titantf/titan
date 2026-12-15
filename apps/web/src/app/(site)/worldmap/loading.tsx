import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SampleSkeleton } from "@/components/site/skullet";
import { SAMPLE_WORLD_MAP } from "@/components/stats/samples";
import { WorldMap } from "@/components/stats/world-map";

/**
 * The world map while it loads: the real header, globe panel and country
 * list drawn from a layout sample, every word hidden behind Skullet's bars.
 */
export default function Loading() {
	return (
		<PageContainer className="max-w-7xl">
			<SampleSkeleton id="worldmap" label="Loading the world map">
				<PageHeader
					description="Where our players are. Markers show game server locations."
					title="World Map"
				/>
				<WorldMap data={SAMPLE_WORLD_MAP} hrefFor={() => "/worldmap"} />
			</SampleSkeleton>
		</PageContainer>
	);
}
