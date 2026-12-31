"use client";

import type { BrowsePage } from "@hype/contracts/market-browse";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { cn } from "@hype/ui/lib/utils";
import { SignInLink } from "@/components/site/sign-in-link";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import { longList } from "@/lib/long-list";

import { isFiltered, type MarketFilters } from "./filters";
import { MarketCard } from "./market-card";
import { errorText, MarketNotice } from "./market-notice";

/**
 * Cards whose art loads first (eager, high priority, preloaded): the phone's
 * first row. The rest load lazily, so they do not hold the first paint back.
 */
const FIRST_ROW = 2;
/** One a row with very large text (under 19rem): in half the width the price was cut. */
const GRID =
	"grid grid-cols-2 gap-2 max-[19rem]:grid-cols-1 sm:gap-3 md:grid-cols-3 xl:grid-cols-4";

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
function noMatchWords(filters: MarketFilters, t: Translate): string {
	if (filters.tradable) {
		return t(
			"No listing asks for items you own right now. Listings that ask for items change often."
		);
	}
	if (filters.afford) {
		return t("Nothing that matches is within your credits right now.");
	}
	return t("No item on the market matches this search and these filters.");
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
	const t = useT();
	if (isFiltered(filters)) {
		return (
			<MarketNotice
				action={
					<Button
						onClick={(event) => {
							keepFocusNear(event);
							onClear();
						}}
					>
						{t("Show everything")}
					</Button>
				}
				title={t("Nothing matches")}
			>
				{noMatchWords(filters, t)}
			</MarketNotice>
		);
	}
	return (
		<MarketNotice
			action={
				signedIn ? (
					<Button onClick={onSell}>{t("Sell an item")}</Button>
				) : (
					<Button
						nativeButton={false}
						render={<SignInLink callbackURL="/market" />}
					>
						{t("Sign in to sell")}
					</Button>
				)
			}
			title={t("Nothing is for sale yet")}
		>
			{t(
				"No player has an item listed right now. List one from your inventory and it shows up here at once."
			)}
		</MarketNotice>
	);
}

/**
 * The grid in every state: skeleton while the first answer is on the way,
 * the reason with "Try again" when it failed, the empty states, a page past
 * the end, otherwise the cards (the list end comes from the grid).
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
	const t = useT();
	if (loading) {
		return <GridSkeleton />;
	}
	if (!data) {
		return (
			<MarketNotice
				action={
					<Button onClick={onRetry} variant="outline">
						{t("Try again")}
					</Button>
				}
				alert
				title={t("Couldn't load the market")}
			>
				{errorText(error, t)}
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
				action={
					<Button onClick={() => onPage(1)}>{t("Go to the first page")}</Button>
				}
				title={t("This page is past the end")}
			>
				{t("The list got shorter since this link was made.")}
			</MarketNotice>
		);
	}
	return (
		<ul
			className={cn(GRID, stale && "opacity-60")}
			data-long-list="cards"
			ref={longList}
		>
			{data.items.map((group, index) => (
				<li key={group.item.id}>
					<MarketCard group={group} priority={index < FIRST_ROW} />
				</li>
			))}
		</ul>
	);
}
