import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";

import { FOUR_OR_SIX, SHELF_TILE, SWIPE_ROW } from "@/components/site/shelf";

const keys = (prefix: string, count: number) =>
	Array.from({ length: count }, (_, n) => `${prefix}-${n}`);

function Card({ className }: { className?: string }) {
	return (
		<div className={cn("overflow-hidden rounded-xl bg-card", className)}>
			<Skeleton className="aspect-[16/10] rounded-none" />
			<div className="space-y-2 p-3">
				<Skeleton className="h-4 w-3/4" />
				<Skeleton className="h-3 w-1/2" />
				<Skeleton className="h-3 w-2/3" />
			</div>
		</div>
	);
}

/** First load of /maps: the toolbar, two rows and a wall of empty cards. */
export function MapListSkeleton() {
	return (
		<div
			aria-busy="true"
			aria-label="Loading maps"
			className="space-y-8"
			role="status"
		>
			<div className="space-y-3">
				<Skeleton className="h-8 w-full sm:max-w-md" />
				<div className="flex gap-1.5 overflow-hidden">
					{keys("chip", 6).map((key) => (
						<Skeleton className="h-8 w-28 shrink-0 rounded-full" key={key} />
					))}
				</div>
			</div>
			{keys("row", 2).map((row) => (
				<div className="@container space-y-3" key={row}>
					<Skeleton className="h-6 w-44" />
					<div className={cn("@2xl:grid @2xl:gap-3", FOUR_OR_SIX)}>
						<div className={SWIPE_ROW}>
							{keys(row, 6).map((key, index) => (
								<Card
									className={cn(
										SHELF_TILE,
										index > 3 && "@2xl:hidden @4xl:block"
									)}
									key={key}
								/>
							))}
						</div>
					</div>
				</div>
			))}
			<div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
				{keys("card", 8).map((key) => (
					<Card key={key} />
				))}
			</div>
		</div>
	);
}
