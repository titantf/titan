import { Dailies } from "@/components/progression/dailies";
import { SAMPLE_DAILIES } from "@/components/progression/samples";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SampleSkeleton } from "@/components/site/skullet";

/**
 * Daily tasks while they load: the real header and task lists drawn from
 * layout samples, every word hidden behind Skullet's bars.
 */
export default function DailiesLoading() {
	return (
		<PageContainer>
			<SampleSkeleton id="dailies" label="Loading your daily tasks">
				<PageHeader
					description="Complete tasks every day to earn gems."
					title="Daily tasks"
				/>
				<Dailies initial={SAMPLE_DAILIES} />
			</SampleSkeleton>
		</PageContainer>
	);
}
