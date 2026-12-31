"use client";

import { Skeleton } from "@hype/ui/components/skeleton";

import { Panel } from "../kit/surface";

/** Loading rows of a staff list, in the shape of the table that replaces them. */
export function ListSkeleton({ rows = 6 }: { rows?: number }) {
	const keys = Array.from({ length: rows }, (_, n) => `row-${n}`);
	return (
		<Panel aria-busy="true" className="space-y-1 p-2" flush>
			<span className="sr-only">Loading</span>
			{keys.map((key) => (
				<div className="flex items-center gap-3 p-2" key={key}>
					<Skeleton className="h-10 w-16 shrink-0 rounded-md" />
					<div className="min-w-0 flex-1 space-y-1.5">
						<Skeleton className="h-4 w-2/5" />
						<Skeleton className="h-3 w-1/4" />
					</div>
					<Skeleton className="h-6 w-20 rounded-full" />
				</div>
			))}
		</Panel>
	);
}
