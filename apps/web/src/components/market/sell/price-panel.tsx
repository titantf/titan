"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ConfirmButton } from "@/components/core/confirm-button";
import { CurrencyAmount } from "@/components/core/currency-amount";
import { Credits } from "@/components/core/num";
import { FilterChip } from "@/components/site/filter-chip";
import { RelativeTime } from "@/components/site/relative-time";
import { useT } from "@/i18n/provider";
import { formatCredits } from "@/lib/format";
import {
	fetchItemSales,
	fetchItemSummary,
	fetchItemViewer,
} from "../browse/market-api";
import { type PriceSuggestion, suggestedPrices } from "../browse/price-words";
import type { MarketItem } from "../types";
import { MARKET_KEY } from "../use-market-action";
import { feeWords } from "./sell-now-offer";

/**
 * What the market says about the picked item, read from the market
 * package's public item routes (the same query keys as the item page, so the
 * two share their cache): the lowest listing, the highest buy order and the
 * newest credit sale.
 */
export function useItemQuote(itemId: string | undefined, enabled: boolean) {
	const on = enabled && Boolean(itemId);
	const key = [...MARKET_KEY, "exchange", itemId] as const;
	const summary = useQuery({
		enabled: on,
		queryFn: () => fetchItemSummary(itemId ?? ""),
		queryKey: [...key, "summary"],
	});
	const sales = useQuery({
		enabled: on,
		queryFn: () => fetchItemSales(itemId ?? ""),
		queryKey: [...key, "sales"],
	});
	const viewer = useQuery({
		enabled: on,
		queryFn: () => fetchItemViewer(itemId ?? ""),
		queryKey: [...key, "me"],
	});
	const lastSale = sales.data?.items.find((s) => s.price > 0) ?? null;
	return {
		lastSale,
		loading: on && (summary.isPending || sales.isPending),
		lowest: summary.data?.lowestListing ?? null,
		/** The highest buy order of ANOTHER player: what "Sell now" pays. */
		sellNow: viewer.data?.sellNow ?? null,
		topOrder: summary.data?.topOrder ?? null,
	};
}

export type ItemQuote = ReturnType<typeof useItemQuote>;

function Quote({
	label,
	value,
	note,
}: {
	label: string;
	value: ReactNode;
	note?: ReactNode;
}) {
	return (
		<div className="min-w-0 rounded-xl bg-tint px-3 py-2">
			<dt className="text-muted-foreground text-xs">{label}</dt>
			<dd className="truncate font-semibold text-base tabular-nums">{value}</dd>
			{note ? (
				<dd className="truncate text-muted-foreground text-xs">{note}</dd>
			) : null}
		</div>
	);
}

/** A credit amount in a quote box, with the coin before it. */
function QuoteCredits({ cents }: { cents: number }) {
	return (
		<span className="inline-flex items-center gap-1">
			<Credits cents={cents} />
		</span>
	);
}

/**
 * The three numbers a seller checks before naming a price, and the way out
 * when a buyer is already waiting: "Sell now for $4.10 to a waiting buyer".
 * `onSellNow` is the market package's action; the confirmation here restates
 * what leaves the inventory and what is paid.
 */
export function SellPricePanel({
	item,
	quote,
	feeNote,
	pending,
	onSellNow,
}: {
	item: MarketItem;
	quote: ItemQuote;
	/** "No fee", from the market package. */
	feeNote: string;
	pending: boolean;
	/** Sell the picked copy into the highest buy order, at `price` cents or more. */
	onSellNow: (price: number) => void;
}) {
	const t = useT();
	if (quote.loading) {
		return (
			<div aria-busy="true" className="grid grid-cols-3 gap-2">
				<Skeleton className="h-14 rounded-xl" />
				<Skeleton className="h-14 rounded-xl" />
				<Skeleton className="h-14 rounded-xl" />
			</div>
		);
	}
	const none = <span className="text-muted-foreground">{t("None")}</span>;
	const { sellNow } = quote;
	return (
		<div className="space-y-2">
			<dl className="grid grid-cols-3 gap-2">
				<Quote
					label={t("Lowest listing")}
					value={
						quote.lowest === null ? none : <QuoteCredits cents={quote.lowest} />
					}
				/>
				<Quote
					label={t("Highest buy order")}
					value={
						quote.topOrder === null ? (
							none
						) : (
							<QuoteCredits cents={quote.topOrder} />
						)
					}
				/>
				<Quote
					label={t("Last sale")}
					note={
						quote.lastSale ? (
							<RelativeTime
								date={quote.lastSale.soldAt}
								prefix={quote.lastSale.approximate ? "about" : undefined}
							/>
						) : undefined
					}
					value={
						quote.lastSale ? (
							<QuoteCredits cents={quote.lastSale.price} />
						) : (
							none
						)
					}
				/>
			</dl>
			{sellNow === null ? null : (
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl bg-brand/15 px-3 py-2.5">
					<ConfirmButton
						busy={pending}
						confirmLabel={t("Sell now for {price}", {
							price: formatCredits(sellNow, { unit: true }),
						})}
						description={
							<>
								{item.quality} {plainText(item.name)} leaves your inventory and{" "}
								<CurrencyAmount amount={sellNow} currency="credits" /> is added
								to your balance right away. {feeWords}. This cannot be undone.
							</>
						}
						onConfirm={() => onSellNow(sellNow)}
						title={t("Sell to the waiting buyer?")}
						variant="default"
					>
						Sell now for
						<span className="inline-flex items-center gap-1">
							<Credits cents={sellNow} />
						</span>
						to a waiting buyer
					</ConfirmButton>
					<p className="text-muted-foreground text-xs">
						{t("Paid at once, no listing and no waiting. {fee}.", {
							fee: feeNote,
						})}
					</p>
				</div>
			)}
		</div>
	);
}

/**
 * Suggested prices as chips under the price field: match the lowest listing,
 * undercut it by 1%, or take the last sale. A tap writes the price into the
 * field; nothing is listed until the form is sent.
 */
export function PriceChips({
	quote,
	cap,
	current,
	onPick,
}: {
	quote: ItemQuote;
	cap: number | null;
	/** Cents in the price field now, to mark the chip that matches. */
	current: number | null;
	onPick: (suggestion: PriceSuggestion) => void;
}) {
	const t = useT();
	const chips = suggestedPrices(
		{
			cap,
			lastSale: quote.lastSale?.price ?? null,
			lowest: quote.lowest,
		},
		t
	);
	if (chips.length === 0) {
		return null;
	}
	return (
		<ul aria-label={t("Suggested prices")} className="flex flex-wrap gap-1.5">
			{chips.map((chip) => (
				<li key={chip.id}>
					<FilterChip
						onClick={() => onPick(chip)}
						pressed={current === chip.cents}
					>
						{chip.label}
						<span className="inline-flex items-center gap-1 font-semibold tabular-nums">
							<Credits cents={chip.cents} />
						</span>
					</FilterChip>
				</li>
			))}
		</ul>
	);
}
