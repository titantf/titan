"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { useMemo, useState } from "react";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";
import type { ItemMarketProps } from "./market-item-view";
import { MarketItemView } from "./market-item-view";
import type { PriceRange } from "./price-history";
import { DAY_MS } from "./price-history";
import type { SampleState } from "./sample-market";
import { sampleMarket } from "./sample-market";
import type { Block, BuyOrder } from "./types";

/** A block as a finished read (the preview never fails one). */
const block = <T,>(data: T | undefined): Block<T> => ({
	data,
	error: null,
	retry: () => undefined,
});

/**
 * The market item page on sample data (dev preview, no API call). Buying
 * removes the listing, a buy order becomes "Your order", a new range loads
 * for a moment: enough to try every state by hand. `listings` leaves the
 * other blocks loading, so only the listings show.
 */
export function MarketItemPreview({
	now,
	state,
}: {
	/** Start of the current hour, computed once on the server. */
	now: number;
	state: SampleState;
}) {
	const sample = useMemo(() => sampleMarket(now, state), [now, state]);
	const [range, setRange] = useState<PriceRange>("30d");
	const [loading, setLoading] = useState(false);
	const [bought, setBought] = useState<string[]>([]);
	const [mine, setMine] = useState<BuyOrder | null>(null);
	const listings = sample.listings.filter((l) => !bought.includes(l.id));
	const full = state !== "listings";
	const shown = <T,>(data: T) => block(full ? data : undefined);

	const market: ItemMarketProps = {
		book: shown(sample.book),
		history: {
			...shown(sample.history[range]),
			loading,
			range,
			setRange: (next) => {
				setRange(next);
				setLoading(true);
				setTimeout(() => setLoading(false), 250);
			},
		},
		onCancelOrder: () => setMine(null),
		onPlaceOrder: (body) => {
			const price = Math.round(Number(body.price) * 100);
			setMine({
				closedAt: null,
				createdAt: new Date(now).toISOString(),
				expiresAt: new Date(now + 30 * DAY_MS).toISOString(),
				filled: 0,
				held: price * body.quantity,
				id: "sample-order",
				item: sample.item,
				price,
				quantity: body.quantity,
				refunded: 0,
				remaining: body.quantity,
				status: "open",
			});
		},
		onSellNow: (_copy, minPrice) =>
			toast.success(
				`Your ${plainText(sample.item.name)} was sold for ${formatCredits(minPrice)}.`
			),
		onTrade: (listing) =>
			toast.success(
				`Traded. ${plainText(listing.item?.name ?? "The item")} is yours.`
			),
		pending: false,
		sales: shown({ items: sample.sales }),
		summary: shown(sample.summary),
		trades: shown([]),
		viewerState:
			full && sample.viewerState
				? { ...sample.viewerState, myOrder: mine }
				: undefined,
	};

	return (
		<MarketItemView
			buyPending={false}
			count={String(listings.length)}
			item={sample.item}
			listings={listings}
			market={market}
			onBuy={(listing) => {
				setBought((ids) => [...ids, listing.id]);
				toast.success(
					`${sample.item.quality} ${plainText(sample.item.name)} was successfully purchased for ${formatCredits(listing.price)}.`
				);
			}}
			viewer={sample.viewer}
		/>
	);
}
