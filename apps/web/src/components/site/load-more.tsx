import { Skeleton } from "@hype/ui/components/skeleton";

import { SkeletonList } from "@/components/site/query-state";

/**
 * Stands in for a "Load more" button while the next page loads: skeleton
 * rows where the new items will appear, never "Loading…" text (design rule:
 * loading = skeleton). `className` sizes each row.
 */
export function MoreSkeleton({
	className = "h-12 rounded-xl",
	count = 2,
	label = "Loading more",
}: {
	className?: string;
	count?: number;
	label?: string;
}) {
	return (
		<div aria-busy="true" className="grid w-full gap-2" role="status">
			<span className="sr-only">{label}</span>
			<SkeletonList className={className} count={count} />
		</div>
	);
}

/** A small pill-shaped skeleton for an inline pending state (filter chips). */
export function InlineSkeleton({ label = "Loading" }: { label?: string }) {
	return (
		<span aria-busy="true" role="status">
			<span className="sr-only">{label}</span>
			<Skeleton className="inline-block h-5 w-16 rounded-full align-middle" />
		</span>
	);
}
