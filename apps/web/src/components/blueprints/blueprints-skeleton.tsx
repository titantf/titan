import { Skeleton } from "@hype/ui/components/skeleton";

import { PageContainer } from "@/components/site/page-header";

const CARDS = ["a", "b", "c", "d", "e", "f"];

/** The Blueprints page while the blueprints and the inventory load. */
export function BlueprintsSkeleton() {
	return (
		<PageContainer className="space-y-4">
			<div className="bp bp-sheet px-5 py-6 sm:px-7">
				<h1 className="font-display relative text-[clamp(1.75rem,8.6vw,2.5rem)] leading-[0.95] font-extrabold uppercase">
					Blueprints
				</h1>
				<p className="text-muted-foreground relative mt-1.5 text-[15px]">
					Loading the blueprints and your items.
				</p>
			</div>
			<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
				<div className="space-y-4">
					<Skeleton className="h-7 w-72 max-w-full" />
					<ul aria-hidden="true" className="grid gap-3 sm:grid-cols-2">
						{CARDS.map((key) => (
							<li className="bg-card space-y-4 rounded-2xl p-4" key={key}>
								<Skeleton className="h-4 w-40" />
								<div className="flex items-center justify-between">
									<Skeleton className="size-11" />
									<Skeleton className="size-14" />
								</div>
								<Skeleton className="h-4 w-full" />
							</li>
						))}
					</ul>
				</div>
				<Skeleton className="h-64 rounded-2xl" />
			</div>
		</PageContainer>
	);
}
