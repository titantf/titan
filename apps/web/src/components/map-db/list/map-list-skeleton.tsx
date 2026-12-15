import { Skeleton } from "@hype/ui/components/skeleton";

const keys = (prefix: string, count: number) =>
	Array.from({ length: count }, (_, n) => `${prefix}-${n}`);

/** First load of /maps: the toolbar, the shelf and a wall of empty cards. */
export function MapListSkeleton() {
	return (
		<div
			aria-busy="true"
			aria-label="Loading maps"
			className="space-y-8"
			role="status"
		>
			<div className="space-y-3">
				<div className="flex flex-col gap-2 sm:flex-row sm:justify-between">
					<Skeleton className="h-9 w-full sm:max-w-md" />
					<Skeleton className="h-9 w-full sm:w-60" />
				</div>
				<div className="flex gap-2 overflow-hidden">
					{keys("chip", 6).map((key) => (
						<Skeleton className="h-8 w-28 shrink-0 rounded-full" key={key} />
					))}
				</div>
			</div>
			<div className="flex gap-3 overflow-hidden">
				{keys("shelf", 4).map((key) => (
					<Skeleton
						className="aspect-video w-[80%] max-w-[360px] shrink-0 rounded-xl sm:w-[340px]"
						key={key}
					/>
				))}
			</div>
			<div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 xl:grid-cols-4">
				{keys("card", 8).map((key) => (
					<div className="overflow-hidden rounded-xl bg-card" key={key}>
						<Skeleton className="aspect-[16/10] rounded-none" />
						<div className="space-y-2 p-3">
							<Skeleton className="h-4 w-3/4" />
							<Skeleton className="h-3 w-1/2" />
							<Skeleton className="h-3 w-2/3" />
						</div>
					</div>
				))}
			</div>
		</div>
	);
}
