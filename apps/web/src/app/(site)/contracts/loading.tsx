import { Skeleton } from "@hype/ui/components/skeleton";

import { HubSkeleton } from "@/components/contracts-hub/hub-states";
import { PageContainer } from "@/components/site/page-header";

export default function ContractsLoading() {
	return (
		<PageContainer className="space-y-6">
			<Skeleton className="h-8 w-48" />
			<HubSkeleton />
		</PageContainer>
	);
}
