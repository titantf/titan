"use client";

import type { BrowsePage } from "@hype/contracts/market-browse";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { cn } from "@hype/ui/lib/utils";

import { steamSignInUrl } from "@/lib/steam-sign-in";

import { isFiltered, type MarketFilters } from "./filters";
import { MarketCard } from "./market-card";
import { errorText, MarketNotice } from "./market-notice";

/**
 * Cards whose art loads first (eager, high priority, preloaded): the phone's
 * first row. The rest load lazily, so they do not hold the first paint back.
 */
const FIRST_ROW = 2;
const GRID = "grid grid-cols-2 gap-2 sm:gap-3 md:grid-cols-3 lg:grid-cols-4";

export function GridSkeleton({ count = 8 }: { count?: number }) {
	return (
		<div aria-busy="true" className={GRID}>
			{Array.from({ length: count }, (_, n) => `card-${n}`).map((key) => (
				<Skeleton className="aspect-[3/4] rounded-2xl" key={key} />
			))}
		</div>
	);
}

/** Why nothing matches, in one sentence. */
function noMatchWords(filters: MarketFilters): string {
	if (filters.tradable) {
		return "No listing asks for items you own right now. Listings that ask for items change often.";
	}
	if (filters.afford) {
		return "Nothing that matches is within your credits right now.";
	}
	return "No item on the market matches this search and these filters.";
}

/** Why the grid is empty, and the way back. */
export function EmptyGrid({
	filters,
	signedIn,
	onClear,
	onSell,
}: {
	filters: MarketFilters;
	signedIn: boolean;
	onClear: () => void;
	onSell: () => void;
}) {
	if (isFiltered(filters)) {
		return (
			<MarketNotice
				action={<Button onClick={onClear}>Show everything</Button>}
				title="Nothing matches"
			>
				{noMatchWords(filters)}
			</MarketNotice>
		);
	}
	return (
		<MarketNotice
			action={
				signedIn ? (
					<Button onClick={onSell}>Sell an item</Button>
				) : (
					<Button
						nativeButton={false}
						render={<a href={steamSignInUrl("/market")} />}
					>
						Sign in to sell
					</Button>
				)
			}
			title="Nothing is for sale yet"
		>
			No player has an item listed right now. List one from your inventory and
			it shows up here at once.
		</MarketNotice>
	);
}

function Pager({
	page,
	pages,
	onPage,
}: {
	page: number;
	pages: number;
	onPage: (page: number) => void;
}) {
	if (pages <= 1) {
		return null;
	}
	return (
		<nav
			aria-label="Pages of items"
			className="flex items-center justify-center gap-3 pt-4"
		>
			<Button
				disabled={page <= 1}
				onClick={() => onPage(page - 1)}
				variant="outline"
			>
				Previous
			</Button>
			<span className="text-muted-foreground text-sm tabular-nums">
				Page {page} of {pages}
			</span>
			<Button
				disabled={page >= pages}
				onClick={() => onPage(page + 1)}
				variant="outline"
			>
				Next
			</Button>
		</nav>
	);
}

/**
 * The grid in every state: skeleton while the first answer is on the way,
 * the reason with "Try again" when it failed, the empty states, a page past
 * the end, otherwise the cards and the pager.
 */
export function GridBody({
	data,
	error,
	loading,
	stale,
	filters,
	signedIn,
	onRetry,
	onClear,
	onSell,
	onPage,
}: {
	data: BrowsePage | undefined;
	error: unknown;
	loading: boolean;
	/** The cards shown belong to the previous filters: a new answer is coming. */
	stale: boolean;
	filters: MarketFilters;
	signedIn: boolean;
	onRetry: () => void;
	onClear: () => void;
	onSell: () => void;
	onPage: (page: number) => void;
}) {
	if (loading) {
		return <GridSkeleton />;
	}
	if (!data) {
		return (
			<MarketNotice
				action={
					<Button onClick={onRetry} variant="outline">
						Try again
					</Button>
				}
				alert
				title="Couldn't load the market"
			>
				{errorText(error)}
			</MarketNotice>
		);
	}
	if (data.total === 0) {
		return (
			<EmptyGrid
				filters={filters}
				onClear={onClear}
				onSell={onSell}
				signedIn={signedIn}
			/>
		);
	}
	if (data.items.length === 0) {
		return (
			<MarketNotice
				action={<Button onClick={() => onPage(1)}>Go to the first page</Button>}
				title="This page is past the end"
			>
				The list got shorter since this link was made.
			</MarketNotice>
		);
	}
	return (
		<>
			<ul className={cn(GRID, stale && "opacity-60")}>
				{data.items.map((group, index) => (
					<li key={group.item.id}>
						<MarketCard group={group} priority={index < FIRST_ROW} />
					</li>
				))}
			</ul>
			<Pager onPage={onPage} page={data.page} pages={data.pages} />
		</>
	);
}
