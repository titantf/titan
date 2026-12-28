"use client";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";

import { ItemPicker } from "@/components/items/picker/item-picker";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useT } from "@/i18n/provider";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";

import { entryPickerItem, shopPrice } from "./market-picker";
import {
	ListButton,
	PickedItem,
	priceLimit,
	SellPriceField,
	sellErrors,
	submitWords,
} from "./sell/price-field";
import { SellPricePanel, useItemQuote } from "./sell/price-panel";
import { SellForSwitch, useSellExtras } from "./sell/sell-extras";
import { SellForItems, wantsBody } from "./sell/sell-for-items";
import { feeText, SellNowOffer } from "./sell/sell-now-offer";
import { SellShelfLine, ShelfGate } from "./sell/shelf-gate";
import type {
	CreateListingBody,
	CreateListingResult,
	InventoryEntry,
	Items,
} from "./types";
import { MARKET_KEY, useMarketAction } from "./use-market-action";
import { useShelves } from "./use-shelves";

const FAVOURITE = "Favourited items cannot be listed. Unfavourite it first.";

/** Why a copy cannot be listed, or null. */
const listRefusal = (entry: InventoryEntry): string | null =>
	entry.favourite ? FAVOURITE : (entry.refusals?.market ?? null);

function NothingToSell() {
	const t = useT();
	return (
		<p className="text-muted-foreground text-sm">
			{t("Your inventory is empty, so there is nothing to sell yet.")}
		</p>
	);
}

/**
 * List an inventory item on the Marketplace. Pass `preselected` to skip the
 * picker, or `initialItemId` (inventory item id: the inventory's inspect
 * dialog, an item's page, `/market?sell=<id>`) to open with that copy picked.
 *
 * The steps read top to bottom: pick the copy, choose credits or items, see
 * what the market says about the item (lowest listing, highest buy order,
 * last sale, and "Sell now" when a buyer is waiting), name the price. The
 * listing, the sale to a buy order and the "Sell for items" rules are the
 * market package's (`useSellExtras`, `sell/sell-*.tsx`); the pieces that only
 * show and suggest are the shared item picker, `sell/price-panel` and
 * `sell/price-field`.
 */
export function SellItemDialog({
	open,
	onOpenChange,
	preselected,
	initialItemId,
	onListed,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	preselected?: InventoryEntry;
	initialItemId?: string;
	/** The copy was listed, or sold to a waiting buyer. */
	onListed?: () => void;
}) {
	const t = useT();
	const [picked, setPicked] = useState<InventoryEntry | null>(null);
	const [price, setPrice] = useState("");
	const form = useFormErrors();
	// Every listing uses a shelf: when none is free the form gives way to
	// the ways out (use a Shelf Expander, get one, remove a listing).
	const shelves = useShelves(open);
	const inventory = useQuery({
		enabled: open && !preselected,
		queryFn: () => api.get<Items<InventoryEntry>>("/api/market/inventory"),
		queryKey: [...MARKET_KEY, "inventory"],
	});
	// Derived (no effect): the deep-linked item counts as picked until the user picks another.
	const initialPick =
		initialItemId && !picked
			? inventory.data?.items.find(
					(e) => e.inventoryItemId === initialItemId && !listRefusal(e)
				)
			: undefined;
	const selected = preselected ?? picked ?? initialPick ?? null;
	// Every copy is listed; one that cannot go shows greyed out with the reason.
	const items = useMemo(
		() => inventory.data?.items.map((e) => entryPickerItem(e, listRefusal(e))),
		[inventory.data]
	);
	const selectedId = selected?.inventoryItemId;
	const pickedIds = useMemo(
		() => (selectedId ? [selectedId] : []),
		[selectedId]
	);

	const attempt = useAttemptKey();
	const finish = () => {
		attempt.reset();
		setPicked(null);
		setPrice("");
		onOpenChange(false);
		onListed?.();
	};
	// Sell for items, and the buy order a seller could sell into right now.
	const extras = useSellExtras(selected, open, finish);
	const list = useMarketAction(
		(vars: CreateListingBody) =>
			api.post<CreateListingResult>("/api/market/listings", vars, {
				idempotencyKey: attempt.keyFor(vars),
			}),
		{
			onSuccess: () => {
				// The next sale starts clean: no wants or waiting buyer of this one.
				extras.reset();
				finish();
			},
			success: (data) => data.message,
		}
	);
	const forItems = extras.mode === "items";
	const submit = (listAnyway = false) => {
		if (!selected) {
			return;
		}
		const { inventoryItemId } = selected;
		if (forItems) {
			list.mutate({
				inventoryItemId,
				price: price || 0,
				wants: wantsBody(extras.wants),
			});
			return;
		}
		// A buyer is already waiting at this price or more: ask first.
		const waiting = listAnyway ? null : extras.waitingFor(price);
		if (waiting !== null) {
			extras.setOffer(waiting);
			return;
		}
		list.mutate({ inventoryItemId, price });
	};

	// What the market says about the picked item (read only), for the
	// numbers above the price and the suggested prices under it.
	const quote = useItemQuote(selected?.item.id, open && !forItems);
	const limit = priceLimit(selected, price, forItems, t);
	const setPriceTo = (next: string) => {
		setPrice(next);
		extras.setOffer(null);
		form.clear("listing-price");
	};
	const pending = list.isPending || extras.sellNow.isPending;
	// Cents of the waiting buy order the seller is being asked about.
	const { offer } = extras;

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>{t("Sell on the Market")}</DialogTitle>
					<DialogDescription>
						{t(
							"The item leaves your inventory while listed. Remove the listing any time to get it back. {fee}.",
							{ fee: feeText(t) }
						)}
					</DialogDescription>
				</DialogHeader>
				<ShelfGate onClose={() => onOpenChange(false)} shelves={shelves}>
					{preselected ? null : (
						<ItemPicker
							className="h-[min(55dvh,26rem)] max-md:h-[18rem]"
							empty={<NothingToSell />}
							error={inventory.error}
							items={items}
							loading={inventory.isPending}
							meta={shopPrice}
							onRetry={() => inventory.refetch()}
							onToggle={(item) => {
								setPicked(item.entry);
								form.clear("listing-item");
							}}
							picked={pickedIds}
						/>
					)}
					<PickedItem error={form.error("listing-item")} selected={selected} />
					<SellForSwitch mode={extras.mode} onChange={extras.setMode} />
					{selected && !forItems ? (
						<SellPricePanel
							feeNote={feeText(t)}
							item={selected.item}
							onSellNow={(minPrice) =>
								extras.sellNow.mutate({
									inventoryItemId: selected.inventoryItemId,
									minPrice,
								})
							}
							pending={pending}
							quote={quote}
						/>
					) : null}
					{forItems ? (
						<div className="space-y-1">
							<SellForItems
								exclude={selected?.item.id}
								onChange={(wants) => {
									extras.setWants(wants);
									form.clear("listing-wants");
								}}
								wants={extras.wants}
							/>
							<span className="sr-only" id="listing-wants" tabIndex={-1}>
								{t("Items you want")}
							</span>
							{form.error("listing-wants")}
						</div>
					) : null}
					{/* useFormErrors: "List item" stays enabled and explains what is
					    missing inline instead of being silently disabled. */}
					<form
						className="space-y-3"
						noValidate
						onSubmit={form.onSubmit(
							() => submit(),
							() =>
								sellErrors(
									{
										forItems,
										limit,
										picked: selected !== null,
										price,
										wants: extras.wants.length,
									},
									t
								)
						)}
					>
						<SellPriceField
							error={form.error("listing-price")}
							forItems={forItems}
							invalid={form.invalid("listing-price")}
							limit={limit}
							onPrice={setPriceTo}
							price={price}
							quote={quote}
						/>
						{offer !== null && selected ? (
							<SellNowOffer
								asked={limit.cents ?? 0}
								onListAnyway={() => submit(true)}
								onSellNow={() =>
									extras.sellNow.mutate({
										inventoryItemId: selected.inventoryItemId,
										minPrice: offer,
									})
								}
								pending={pending}
								waiting={offer}
							/>
						) : (
							<>
								<SellShelfLine shelves={shelves} />
								<ListButton
									label={submitWords(forItems, limit.cents, t)}
									pending={list.isPending}
								/>
							</>
						)}
					</form>
				</ShelfGate>
			</DialogContent>
		</Dialog>
	);
}
