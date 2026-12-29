"use client";

import { Skeleton } from "@hype/ui/components/skeleton";

import { Panel } from "@/components/admin/kit/surface";

/** Placeholder rows of the items table while its first page loads. */
export function ItemRowsSkeleton({ rows = 10 }: { rows?: number }) {
	const keys = Array.from({ length: rows }, (_, n) => `row-${n}`);
	return (
		<Panel aria-busy="true" className="space-y-1 p-2" flush>
			<span className="sr-only">Loading items</span>
			{keys.map((key) => (
				<div className="flex items-center gap-3 p-2" key={key}>
					<Skeleton className="size-10 shrink-0 rounded-md" />
					<div className="min-w-0 flex-1 space-y-1.5">
						<Skeleton className="h-3.5 w-44 max-w-full" />
						<Skeleton className="h-3 w-28 max-w-full" />
					</div>
					<Skeleton className="hidden h-3.5 w-16 md:block" />
					<Skeleton className="hidden h-6 w-24 rounded-full sm:block" />
				</div>
			))}
		</Panel>
	);
}

/** Placeholder blocks of the editor while the item loads. */
export function EditorSkeleton() {
	return (
		<div aria-busy="true" className="grid gap-5 lg:grid-cols-[1fr_22rem]">
			<span className="sr-only">Loading the item</span>
			<div className="space-y-5">
				<Skeleton className="h-64 rounded-xl" />
				<Skeleton className="h-40 rounded-xl" />
				<Skeleton className="h-48 rounded-xl" />
			</div>
			<Skeleton className="h-96 rounded-xl" />
		</div>
	);
}
