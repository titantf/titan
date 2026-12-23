import { CommunityCard } from "@/components/challenges/community-card";
import { SAMPLE_COMMUNITY } from "@/components/challenges/samples";
import { ContractsHeader } from "@/components/contracts-hub/contracts-header";
import { PageContainer } from "@/components/site/page-header";
import { SampleSkeleton } from "@/components/site/skullet";

/**
 * The Community tab while it loads: the real tabs, header and card drawn from
 * a layout sample, every word hidden behind Skullet's bars.
 */
export default function CommunityContractLoading() {
	return (
		<PageContainer>
			<SampleSkeleton
				id="community-contract"
				label="Loading the community contract"
			>
				<div className="space-y-6">
					<ContractsHeader tab="community" />
					<CommunityCard data={SAMPLE_COMMUNITY} />
				</div>
			</SampleSkeleton>
		</PageContainer>
	);
}
