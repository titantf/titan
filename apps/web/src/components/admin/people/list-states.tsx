"use client";

import { Skeleton } from "@hype/ui/components/skeleton";

import { Panel } from "@/components/admin/kit/surface";

/** Placeholder rows of a table while its first page loads. */
export function RowsSkeleton({ rows = 8 }: { rows?: number }) {
	const keys = Array.from({ length: rows }, (_, n) => `row-${n}`);
	return (
		<Panel aria-busy="true" className="space-y-1 p-2" flush>
			<span className="sr-only">Loading</span>
			{keys.map((key) => (
				<div className="flex items-center gap-3 p-2" key={key}>
					<Skeleton className="size-9 shrink-0 rounded-full" />
					<div className="min-w-0 flex-1 space-y-1.5">
						<Skeleton className="h-3.5 w-40 max-w-full" />
						<Skeleton className="h-3 w-56 max-w-full" />
					</div>
					<Skeleton className="hidden h-6 w-20 rounded-full sm:block" />
					<Skeleton className="hidden h-3.5 w-28 md:block" />
				</div>
			))}
		</Panel>
	);
}
