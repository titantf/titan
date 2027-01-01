import { Skeleton } from "@hype/ui/components/skeleton";
import type { ReactNode } from "react";

import { PageContainer } from "@/components/site/page-header";
import { SectionTabs } from "@/components/site/section-tabs";
import "@/blueprints.css";

const CARDS = ["a", "b"];

/** The tabs and the title of the page while there are no recipes to show. */
export function BlueprintsFrame({
	children,
	note,
}: {
	children: ReactNode;
	/** The line under the title. */
	note: string;
}) {
	return (
		<PageContainer className="space-y-4">
			<SectionTabs />
			<div className="bp bp-sheet px-5 py-6 sm:px-7">
				<h1 className="relative font-display font-extrabold text-[clamp(1.75rem,8.6vw,2.5rem)] uppercase leading-[0.95]">
					Blueprints
				</h1>
				<p className="relative mt-1.5 text-[15px] text-muted-foreground">
					{note}
				</p>
			</div>
			{children}
		</PageContainer>
	);
}

/** The Blueprints page while the blueprints and the inventory load. */
export function BlueprintsSkeleton() {
	return (
		<BlueprintsFrame note="Loading the blueprints and your items.">
			<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
				<div className="space-y-4">
					<ul aria-hidden="true" className="grid gap-3 sm:grid-cols-2">
						{CARDS.map((key) => (
							<li className="space-y-4 rounded-2xl bg-card p-4" key={key}>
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
		</BlueprintsFrame>
	);
}
