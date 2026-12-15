import { buttonVariants } from "@hype/ui/components/button";
import { BookOpenIcon } from "lucide-react";
import Link from "next/link";

import { ChallengesHub } from "@/components/challenges/challenges-hub";
import { CommunityCard } from "@/components/challenges/community-card";
import {
	SAMPLE_CHALLENGES_HUB,
	SAMPLE_COMMUNITY,
} from "@/components/challenges/samples";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { SampleSkeleton } from "@/components/site/skullet";

/**
 * Challenges while they load: the real header, community card, tabs and
 * category cards drawn from layout samples, every word hidden behind
 * Skullet's bars.
 */
export default function ChallengesLoading() {
	return (
		<PageContainer>
			<SampleSkeleton id="challenges" label="Loading the challenges">
				<div className="space-y-6">
					<PageHeader
						actions={
							<Link
								className={buttonVariants({ size: "sm", variant: "outline" })}
								href="/challenges/law-modules"
							>
								<BookOpenIcon /> LAW modules
							</Link>
						}
						description="Browse for new challenges, or check the progress of your existing ones."
						title="Challenges"
					/>
					<CommunityCard data={SAMPLE_COMMUNITY} />
					<ChallengesHub initial={SAMPLE_CHALLENGES_HUB} />
				</div>
			</SampleSkeleton>
		</PageContainer>
	);
}
