import { Skeleton } from "@hype/ui/components/skeleton";

import { PageContainer } from "@/components/site/page-header";

export default function ChallengesLoading() {
	return (
		<PageContainer className="space-y-6">
			<Skeleton className="h-8 w-48" />
			<Skeleton className="h-36 w-full rounded-xl" />
			<Skeleton className="h-9 w-full max-w-xl" />
			<div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
				<Skeleton className="h-56 rounded-xl" />
				<Skeleton className="h-56 rounded-xl" />
				<Skeleton className="h-56 rounded-xl" />
			</div>
		</PageContainer>
	);
}
