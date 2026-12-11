import { Skeleton } from "@hype/ui/components/skeleton";

import { PageContainer } from "@/components/site/page-header";

export default function Loading() {
	return (
		<PageContainer className="max-w-7xl space-y-3">
			<Skeleton className="h-7 w-40" />
			<Skeleton className="h-5 w-72" />
			<Skeleton className="aspect-[2/1] w-full" />
		</PageContainer>
	);
}
