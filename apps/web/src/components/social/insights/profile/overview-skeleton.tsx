import { Skeleton } from "@hype/ui/components/skeleton";

/** The overview while its numbers or its charts still load. */
export function OverviewSkeleton() {
	return (
		<div aria-busy className="space-y-4">
			<span className="sr-only">Loading insights</span>
			<Skeleton className="h-6 w-2/3" />
			<div className="grid @xl:grid-cols-4 grid-cols-2 gap-3">
				{[0, 1, 2, 3].map((i) => (
					<Skeleton className="h-[88px] rounded-xl" key={i} />
				))}
			</div>
			<Skeleton className="h-[340px] rounded-xl" />
			<Skeleton className="h-[160px] rounded-xl" />
		</div>
	);
}
