import { Skeleton } from "@hype/ui/components/skeleton";

/** The grid of My pets (#4585), the same while it loads. */
export const PETS_GRID =
	"grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5";

const CARDS = Array.from({ length: 10 }, (_, at) => `card-${at}`);

/** The search and the cards of My pets while they load. */
export function MyPetsSkeleton() {
	return (
		<div aria-busy="true" aria-label="Loading your pets" role="status">
			<Skeleton className="h-10 w-full" />
			<div aria-hidden="true" className={`mt-6 ${PETS_GRID}`}>
				{CARDS.map((card) => (
					<div
						className="flex flex-col gap-2 rounded-xl bg-card p-2 sm:p-3"
						key={card}
					>
						<Skeleton className="mt-8 aspect-square w-full" />
						<Skeleton className="h-4 w-3/4" />
						<Skeleton className="h-16 w-full" />
						<Skeleton className="h-8 w-full" />
					</div>
				))}
			</div>
		</div>
	);
}
