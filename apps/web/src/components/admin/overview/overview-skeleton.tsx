import { Skeleton } from "@hype/ui/components/skeleton";
import type { ReactNode } from "react";

/** The queues every staff member has; an owner has one more, on the same rows. */
const TILES = 11;

/** The row of "Needs you": sideways scroll on a phone, a grid from md up. */
export function QueueList({ children }: { children: ReactNode }) {
	return (
		<ul className="-mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 md:pb-0 lg:grid-cols-4 xl:grid-cols-6">
			{children}
		</ul>
	);
}

/** Blank tiles, as tall as the real ones, until every count is known. */
export function QueueListSkeleton({ count = TILES }: { count?: number }) {
	const keys = Array.from({ length: count }, (_, n) => `waiting-${n}`);
	return (
		<QueueList>
			{keys.map((key) => (
				<li className="w-[38%] shrink-0 md:w-auto" key={key}>
					<Skeleton className="h-[88px] rounded-xl md:h-[90px]" />
				</li>
			))}
		</QueueList>
	);
}

/** The overview's shapes while its numbers load (the range just changed). */
export function OverviewSkeleton() {
	return (
		<div aria-busy className="space-y-4">
			<span className="sr-only">Loading the overview</span>
			<div className="space-y-2">
				<Skeleton className="h-4 w-20" />
				<QueueListSkeleton />
			</div>
			<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
				{[0, 1, 2, 3].map((i) => (
					<Skeleton className="h-[124px] rounded-xl md:h-[132px]" key={i} />
				))}
			</div>
			<div className="grid gap-4 lg:grid-cols-3">
				<div className="space-y-4 lg:col-span-2">
					<Skeleton className="h-[290px] rounded-xl md:h-[400px]" />
					<Skeleton className="h-[330px] rounded-xl md:h-[390px]" />
				</div>
				<div className="space-y-4">
					<Skeleton className="h-[340px] rounded-xl" />
					<Skeleton className="h-[300px] rounded-xl" />
				</div>
			</div>
		</div>
	);
}
