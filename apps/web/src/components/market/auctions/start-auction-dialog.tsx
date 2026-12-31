"use client";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ItemPicker } from "@/components/items/picker/item-picker";
import { copyRefusal } from "@/components/market/copy-refusal";
import { entryPickerItem, shopPrice } from "@/components/market/market-picker";
import { SellShelfLine, ShelfGate } from "@/components/market/sell/shelf-gate";
import type { InventoryEntry, Items } from "@/components/market/types";
import {
	MARKET_KEY,
	useMarketAction,
} from "@/components/market/use-market-action";
import { useShelves } from "@/components/market/use-shelves";
import { api } from "@/lib/api-client";

import { AuctionForm, NEW_AUCTION } from "./auction-form";
import type { Auction, StartAuctionBody } from "./types";
import { AUCTIONS_API, auctionHref } from "./views";

/** Why a copy cannot be auctioned, or null. */
const refusal = (entry: InventoryEntry): string | null =>
	copyRefusal(entry, "auctioned");

function NothingToAuction() {
	return (
		<p className="text-muted-foreground text-sm">
			Your inventory is empty, so there is nothing to auction yet.
		</p>
	);
}

/**
 * "Start an auction": pick a copy, then the prices and how long it runs. A
 * running auction uses a shelf like a listing does, so without a free one the
 * form gives way to the ways out. Opens the new auction's page when it runs.
 */
export function StartAuctionDialog({
	open,
	onOpenChange,
	now,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** The page clock, for the end time in the form. */
	now: number;
}) {
	const router = useRouter();
	const [picked, setPicked] = useState<InventoryEntry | null>(null);
	const [terms, setTerms] = useState(NEW_AUCTION);
	const shelves = useShelves(open);
	const inventory = useQuery({
		enabled: open,
		queryFn: () => api.get<Items<InventoryEntry>>("/api/market/inventory"),
		queryKey: [...MARKET_KEY, "inventory"],
	});
	// Every copy is listed; one that cannot go shows greyed out with the reason.
	const items = useMemo(
		() => inventory.data?.items.map((e) => entryPickerItem(e, refusal(e))),
		[inventory.data]
	);
	const pickedId = picked?.inventoryItemId;
	const pickedIds = useMemo(() => (pickedId ? [pickedId] : []), [pickedId]);
	const start = useMarketAction(
		(body: StartAuctionBody, attempt) =>
			api.post<Auction>(AUCTIONS_API, body, attempt),
		{
			onSuccess: (auction) => {
				setPicked(null);
				setTerms(NEW_AUCTION);
				onOpenChange(false);
				router.push(auctionHref(auction.id));
			},
			success: () => "Your auction is running.",
		}
	);
	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Start an auction</DialogTitle>
					<DialogDescription>
						The item leaves your inventory while the auction runs. The highest
						bid at the end wins it.
					</DialogDescription>
				</DialogHeader>
				<ShelfGate onClose={() => onOpenChange(false)} shelves={shelves}>
					<ItemPicker
						className="h-[min(45dvh,22rem)] max-md:h-[16rem]"
						empty={<NothingToAuction />}
						error={inventory.error}
						items={items}
						loading={inventory.isPending}
						meta={shopPrice}
						onRetry={() => inventory.refetch()}
						onToggle={(item) => setPicked(item.entry)}
						picked={pickedIds}
					/>
					<AuctionForm
						entry={picked}
						now={now}
						onSubmit={(body) => start.mutate(body)}
						onTerms={setTerms}
						pending={start.isPending}
						shelfLine={<SellShelfLine shelves={shelves} />}
						terms={terms}
					/>
				</ShelfGate>
			</DialogContent>
		</Dialog>
	);
}
