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
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";

import type { WantDraft } from "./sell-for-items";

export type SellMode = "credits" | "items";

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
	const [mode, setMode] = useState<SellMode>("credits");
	const [wants, setWants] = useState<WantDraft[]>([]);
	// Cents of the waiting buy order the seller is being asked about.
	const [offer, setOffer] = useState<number | null>(null);
	const itemId = selected?.item.id;
	const quote = useQuery({
		enabled: open && Boolean(itemId) && mode === "credits",
		queryFn: () => api.get<ItemViewerState>(`/api/market/items/${itemId}/me`),
		queryKey: [...MARKET_KEY, "exchange", itemId, "me"],
	});
	const reset = () => {
		setWants([]);
		setOffer(null);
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
				`${sold.label} sold for ${formatCredits(sold.price)}. ${formatCredits(sold.net)} was added to your balance.`,
		}
	);
	return {
		mode,
		offer,
		reset,
		sellNow,
		setMode: (next: SellMode) => {
			setMode(next);
			setOffer(null);
		},
		setOffer,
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
	return (
		<fieldset className="flex flex-wrap items-center gap-2">
			<legend className="float-left mr-1 text-sm font-medium">Sell for</legend>
			{(
				[
					["credits", "Credits"],
					["items", "Items"],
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
			<span className="text-muted-foreground basis-full text-xs">
				{mode === "credits"
					? "A listing is instant and at a fixed price: the first buyer who pays gets the item."
					: "A listing is instant and fixed: the first player who has every item you ask for gets yours. For open offers, write a trade post instead."}
			</span>
		</fieldset>
	);
}
