import { Skeleton } from "@hype/ui/components/skeleton";

import { PageContainer } from "@/components/site/page-header";

export default function TradingLoading() {
	return (
		<PageContainer className="space-y-4">
			<Skeleton className="h-8 w-48" />
			<div className="grid grid-cols-1 gap-4 md:grid-cols-[12rem_minmax(0,1fr)]">
				<Skeleton className="h-48" />
				<div className="space-y-3">
					<Skeleton className="h-40" />
					<Skeleton className="h-40" />
				</div>
			</div>
		</PageContainer>
	);
}
