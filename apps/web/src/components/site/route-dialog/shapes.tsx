"use client";

// The pages of the route dialog while they load (#2015): each has the columns
// and the big blocks of its page, so nothing jumps when that is there. Drawn
// here and not from the pages' own parts: the dialog's code stays small.
import { Skeleton } from "@hype/ui/components/skeleton";

const ROWS = ["a", "b", "c", "d", "e", "f"];

/** The title and the line below it. */
function Head() {
	return (
		<div className="mb-5 space-y-2">
			<Skeleton className="h-8 w-64 max-w-full" />
			<Skeleton className="h-4 w-80 max-w-full" />
		</div>
	);
}

const Lines = () => (
	<div className="space-y-2">
		<Skeleton className="h-4" />
		<Skeleton className="h-4" />
		<Skeleton className="h-4 w-2/3" />
	</div>
);

export const PostShape = () => (
	<div className="flex gap-3 py-4">
		<Skeleton className="size-10 shrink-0 rounded-full" />
		<div className="flex-1 space-y-2">
			<Skeleton className="h-4 w-40" />
			<Skeleton className="h-16" />
			<Skeleton className="h-4 w-24" />
		</div>
	</div>
);

/** A coinflip: the two players and the coin between them. */
export const CoinflipShape = () => (
	<>
		<Skeleton className="mb-5 h-8 w-48" />
		<div className="space-y-4 rounded-xl bg-card p-4">
			<Skeleton className="h-6 w-56 max-w-full" />
			<div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4">
				<Skeleton className="h-32 rounded-xl" />
				<Skeleton className="size-20 rounded-full" />
				<Skeleton className="h-32 rounded-xl" />
			</div>
			<Skeleton className="h-10" />
		</div>
	</>
);

export const GiveawayShape = () => (
	<>
		<Head />
		<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
			<Skeleton className="h-64 rounded-xl" />
			<Skeleton className="h-48 rounded-xl" />
		</div>
	</>
);

export const CalendarShape = () => (
	<div className="space-y-6">
		<Head />
		<Skeleton className="h-56 rounded-2xl" />
		<Lines />
		<Lines />
	</div>
);

export const VoteShape = () => (
	<div className="space-y-6">
		<Head />
		<Skeleton className="h-16 rounded-xl" />
		<Lines />
		<Skeleton className="h-40 rounded-xl" />
		<Skeleton className="h-32 rounded-xl" />
	</div>
);

/** One copy of an item: the item's card, then its owners. */
export const ItemHistoryShape = () => (
	<div className="space-y-4">
		<Skeleton className="h-64 rounded-3xl" />
		<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
			<Skeleton className="h-80 rounded-3xl" />
			<Skeleton className="h-48 rounded-3xl" />
		</div>
	</div>
);

export const CatalogItemShape = () => (
	<div className="grid gap-6 md:grid-cols-[minmax(0,320px)_1fr] md:gap-8">
		<Skeleton className="aspect-square max-w-40 rounded-xl md:max-w-[320px]" />
		<div className="space-y-4">
			<Skeleton className="h-6 w-24" />
			<Skeleton className="h-9 w-72 max-w-full" />
			<Skeleton className="h-4 w-40" />
			<Lines />
			<Skeleton className="h-10 w-48 max-w-full" />
		</div>
	</div>
);

/** A finished mission: its map beside its name, its numbers and its players. */
export const MissionRunShape = () => (
	<>
		<div className="flex flex-col gap-x-5 sm:flex-row">
			<Skeleton className="mb-4 aspect-[16/10] w-full rounded-xl sm:w-56" />
			<div className="flex-1">
				<Head />
			</div>
		</div>
		<Skeleton className="h-20 rounded-xl" />
		<div className="mt-6 space-y-2">
			{ROWS.map((row) => (
				<Skeleton className="h-11 rounded-lg" key={row} />
			))}
		</div>
	</>
);

export const AuctionShape = () => (
	<div className="space-y-4">
		<Skeleton className="h-72 rounded-2xl" />
		<Skeleton className="h-20 rounded-2xl" />
		<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_22rem]">
			<Skeleton className="h-48 rounded-2xl" />
			<Skeleton className="h-40 rounded-2xl" />
		</div>
	</div>
);

export const TradePostShape = () => (
	<div className="space-y-4">
		<Head />
		<Skeleton className="h-56 rounded-xl" />
		<div className="grid gap-4 md:grid-cols-2">
			<Skeleton className="h-32 rounded-xl" />
			<Skeleton className="h-32 rounded-xl" />
		</div>
	</div>
);

export const BundleShape = () => (
	<>
		<Head />
		<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
			<Skeleton className="h-72 rounded-2xl" />
			<Skeleton className="h-48 rounded-2xl" />
			<div className="grid gap-2 sm:grid-cols-2 lg:col-span-2 xl:grid-cols-3">
				{ROWS.map((row) => (
					<Skeleton className="h-20 rounded-xl" key={row} />
				))}
			</div>
		</div>
	</>
);

export const ContractShape = () => (
	<>
		<Head />
		<div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
			<div className="space-y-4">
				<div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
					{ROWS.slice(0, 4).map((row) => (
						<Skeleton className="h-16 rounded-xl" key={row} />
					))}
				</div>
				<Skeleton className="h-48 rounded-xl" />
			</div>
			<Skeleton className="h-48 rounded-xl" />
		</div>
	</>
);

/** Something from the workshop: its pictures, and who made it beside them. */
export const SubmissionShape = () => (
	<>
		<Skeleton className="mb-6 h-9 w-72 max-w-full" />
		<div className="grid gap-8 lg:grid-cols-[1fr_280px]">
			<div className="space-y-6">
				<Skeleton className="h-72 rounded-2xl" />
				<Lines />
			</div>
			<Skeleton className="h-64 rounded-2xl" />
		</div>
	</>
);

/** One record of the staff console: its facts, then its conversation. */
export const RecordShape = () => (
	<div className="space-y-5">
		<Head />
		<Skeleton className="h-56 rounded-xl" />
		<Skeleton className="h-40 rounded-xl" />
		<Skeleton className="h-32 rounded-xl" />
	</div>
);

/** A table of the staff console. */
export const RowsShape = () => (
	<>
		<Head />
		<div className="space-y-2">
			{ROWS.map((row) => (
				<Skeleton className="h-11 rounded-lg" key={row} />
			))}
		</div>
	</>
);
