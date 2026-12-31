"use client";

import { dollarInputToCents } from "@hype/contracts/money";
import { Button } from "@hype/ui/components/button";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import type {
	ItemViewerState,
	SellToOrderResult,
} from "@/components/market/item-market/types";
import type { InventoryEntry } from "@/components/market/types";
import {
	MARKET_KEY,
	useMarketAction,
} from "@/components/market/use-market-action";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";

import type { WantDraft } from "./sell-for-items";

export type SellMode = "credits" | "items";

/** A waiting buy order the seller is asked about, and the copy it is for. */
export interface AskedOffer {
	cents: number;
	copyId: string;
}

/**
 * Cents of the asked buy order, for the copy it was asked about only: another
 * copy picked afterwards has its own buyers, or none. `top` is the highest buy
 * order now: once that is lower, the asked one is gone and cannot be sold into.
 */
export const offerFor = (
	asked: AskedOffer | null,
	copyId: string | undefined,
	top: number | null
): number | null =>
	asked && asked.copyId === copyId && top !== null && top >= asked.cents
		? asked.cents
		: null;

/**
 * What the sell dialog needs beyond a plain credit listing: the "Sell for"
 * mode with the chosen wants, and the buy order a seller could sell into
 * right now instead of listing (asked before the listing is made).
 */
export function useSellExtras(
	selected: InventoryEntry | null,
	open: boolean,
	onSold: () => void
) {
	const t = useT();
	const [mode, setMode] = useState<SellMode>("credits");
	const [wants, setWants] = useState<WantDraft[]>([]);
	const [asked, setAsked] = useState<AskedOffer | null>(null);
	const copyId = selected?.inventoryItemId;
	const itemId = selected?.item.id;
	const quote = useQuery({
		enabled: open && Boolean(itemId) && mode === "credits",
		queryFn: () => api.get<ItemViewerState>(`/api/market/items/${itemId}/me`),
		queryKey: [...MARKET_KEY, "exchange", itemId, "me"],
	});
	const reset = () => {
		setWants([]);
		setAsked(null);
		setMode("credits");
	};
	const sellNow = useMarketAction(
		(body: { inventoryItemId: string; minPrice: number }, attempt) =>
			api.post<SellToOrderResult>("/api/market/orders/sell", body, attempt),
		{
			credits: true,
			onSuccess: () => {
				reset();
				onSold();
			},
			success: (sold) =>
				t("{label} sold for {price}. {net} was added to your balance.", {
					label: sold.label,
					net: formatCredits(sold.net, { unit: true }),
					price: formatCredits(sold.price, { unit: true }),
				}),
		}
	);
	return {
		mode,
		/** Cents of the waiting buy order the seller is being asked about. */
		offer: offerFor(asked, copyId, quote.data?.sellNow ?? null),
		reset,
		sellNow,
		setMode: (next: SellMode) => {
			setMode(next);
			setAsked(null);
		},
		setOffer: (cents: number | null) =>
			setAsked(cents === null || !copyId ? null : { cents, copyId }),
		setWants,
		/** Cents a waiting buyer pays, when the typed price is at or below it. */
		waitingFor(price: string): number | null {
			const cents = dollarInputToCents(price);
			const top = quote.data?.sellNow ?? null;
			return mode === "credits" &&
				top !== null &&
				cents !== null &&
				cents > 0 &&
				cents <= top
				? top
				: null;
		},
		wants,
	};
}

/** "Sell for": credits (a price) or items (what you want in return). */
export function SellForSwitch({
	mode,
	onChange,
}: {
	mode: SellMode;
	onChange: (mode: SellMode) => void;
}) {
	const t = useT();
	return (
		<fieldset className="flex flex-wrap items-center gap-2">
			<legend className="float-left mr-1 font-medium text-sm">
				{t("Sell for")}
			</legend>
			{(
				[
					["credits", t("Credits")],
					["items", t("Items")],
				] as const
			).map(([value, label]) => (
				<Button
					aria-pressed={mode === value}
					key={value}
					onClick={() => onChange(value)}
					size="sm"
					type="button"
					variant={mode === value ? "default" : "outline"}
				>
					{label}
				</Button>
			))}
			<span className="basis-full text-muted-foreground text-xs">
				{mode === "credits"
					? t(
							"A listing is instant and at a fixed price: the first buyer who pays gets the item."
						)
					: t(
							"A listing is instant and fixed: the first player who has every item you ask for gets yours. For open offers, write a trade post instead."
						)}
			</span>
		</fieldset>
	);
}
