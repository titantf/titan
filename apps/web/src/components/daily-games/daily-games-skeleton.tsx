import { Skeleton } from "@hype/ui/components/skeleton";

import { PageContainer, PageHeader } from "@/components/site/page-header";

const CARDS = ["supply-drop", "payload-push", "locker-match"] as const;

/** The page while its data loads: same blocks, same sizes, nothing to press. */
export function DailyGamesSkeleton() {
	return (
		<PageContainer className="space-y-6">
			<PageHeader
				className="pb-0"
				description="Sign in each day for a daily coin. One coin is one play. No credits are staked and nothing here can be bought."
				title="Daily Games"
			/>
			<div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
				<Skeleton className="h-44 rounded-2xl sm:h-60" />
				<Skeleton className="h-60 rounded-2xl" />
			</div>
			<div className="grid gap-4 sm:grid-cols-3">
				{CARDS.map((card) => (
					<Skeleton className="h-80 rounded-2xl sm:h-96" key={card} />
				))}
			</div>
		</PageContainer>
	);
}
