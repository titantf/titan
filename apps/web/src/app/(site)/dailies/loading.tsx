import { Skeleton } from "@hype/ui/components/skeleton";

import { PageContainer } from "@/components/site/page-header";

export default function DailiesLoading() {
	return (
		<PageContainer className="space-y-6">
			<Skeleton className="h-8 w-48" />
			<div className="grid gap-4 lg:grid-cols-2">
				<Skeleton className="h-80 w-full" />
				<Skeleton className="h-48 w-full" />
			</div>
		</PageContainer>
	);
}
