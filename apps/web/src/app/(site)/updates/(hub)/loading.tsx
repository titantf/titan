import { Skeleton } from "@hype/ui/components/skeleton";

import { PageContainer } from "@/components/site/page-header";

const CHIPS = ["a", "b", "c", "d", "e", "f", "g"];
const YEARS = ["a", "b", "c", "d", "e", "f"];
const CARDS = ["a", "b", "c", "d", "e", "f"];

/**
 * The hub while its page loads: title, search, type chips, the year rail and
 * cards of the same size as the real ones. Only the hub (this route group):
 * the entry pages answer a real 404, so no loading screen sits above them.
 */
export default function UpdatesLoading() {
	return (
		<PageContainer>
			<div className="space-y-2 pb-5">
				<Skeleton className="h-10 w-48" />
				<Skeleton className="h-4 w-full max-w-md" />
			</div>
			<div className="space-y-6">
				<div className="space-y-3">
					<Skeleton className="h-9 w-full md:max-w-xl" />
					<div className="flex flex-wrap gap-1.5">
						{CHIPS.map((k) => (
							<Skeleton className="h-8 w-24 rounded-full" key={k} />
						))}
					</div>
				</div>
				<div className="grid gap-x-10 gap-y-6 lg:grid-cols-[10.5rem_minmax(0,1fr)]">
					<div className="hidden space-y-1.5 lg:block">
						{YEARS.map((k) => (
							<Skeleton className="h-8 w-full" key={k} />
						))}
					</div>
					<div className="max-w-3xl space-y-3">
						<Skeleton className="h-4 w-56" />
						<Skeleton className="h-12 w-32" />
						{CARDS.map((k) => (
							<Skeleton
								className="h-[104px] w-full rounded-[0.875rem]"
								key={k}
							/>
						))}
					</div>
				</div>
			</div>
		</PageContainer>
	);
}
