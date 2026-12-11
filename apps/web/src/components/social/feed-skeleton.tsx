import { Skeleton } from "@hype/ui/components/skeleton";

/** Three post-shaped rows while the feed loads. */
export function FeedSkeleton() {
	return (
		<div>
			{[0, 1, 2].map((i) => (
				<div className="flex gap-3 px-4 py-4" key={i}>
					<Skeleton className="size-10 rounded-full" />
					<div className="flex-1 space-y-2">
						<Skeleton className="h-4 w-40" />
						<Skeleton className="h-12" />
					</div>
				</div>
			))}
		</div>
	);
}
