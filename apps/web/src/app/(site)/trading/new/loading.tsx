import { Skeleton } from "@hype/ui/components/skeleton";

import { PageContainer } from "@/components/site/page-header";

export default function NewTradeLoading() {
	return (
		<PageContainer className="space-y-4">
			<Skeleton className="h-8 w-64" />
			<div className="grid gap-4 lg:grid-cols-2">
				<Skeleton className="h-96" />
				<Skeleton className="h-96" />
			</div>
		</PageContainer>
	);
}
