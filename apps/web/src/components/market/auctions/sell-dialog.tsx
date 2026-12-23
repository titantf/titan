"use client";

import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { ToggleGroup, ToggleGroupItem } from "@hype/ui/components/toggle-group";
import { GavelIcon, TagIcon } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { ItemPicker } from "@/components/items/picker/item-picker";
import { entryPickerItem, shopPrice } from "@/components/market/market-picker";
import type {
	CreateListingBody,
	InventoryEntry,
} from "@/components/market/types";

import { AuctionForm } from "./auction-form";
import { FixedPriceForm } from "./fixed-price-form";
import { type ExpanderActions, ShelfFull, ShelfLine } from "./shelf-parts";
import { type ShelfUsage, shelfState } from "./shelves";
import type { StartAuctionBody } from "./types";

const FAVOURITE = "Favourited items cannot be sold. Unfavourite it first.";

export type SellMode = "auction" | "fixed";

const MODES = [
	{ Icon: TagIcon, label: "Fixed price", value: "fixed" },
	{ Icon: GavelIcon, label: "Auction", value: "auction" },
] as const;

const INTRO: Record<SellMode, string> = {
	auction:
		"The item leaves your inventory until the auction ends. The highest bid wins. With no bids it comes back to you.",
	fixed:
		"The item leaves your inventory while listed. Remove the listing any time to get it back.",
};

/**
 * "Sell an item" for both ways to sell: pick an item, then a fixed price or
 * an auction. It shows what the listing does to the stall's shelves, and with
 * no shelf free the way out replaces the form. Data comes in through props;
 * the container owns the API calls.
 */
export function SellDialog({
	open,
	onOpenChange,
	mode,
	onModeChange,
	inventory,
	usage,
	now,
	pending = false,
	onList,
	onStartAuction,
	onManageStall,
	...expander
}: ExpanderActions & {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	mode: SellMode;
	onModeChange: (mode: SellMode) => void;
	/** Items the viewer can sell (favourites included, they are disabled). */
	inventory: InventoryEntry[];
	usage: ShelfUsage;
	now: number;
	onList: (body: CreateListingBody) => void;
	onStartAuction: (body: StartAuctionBody) => void;
	/** "Remove a listing" in the full-shelf state. */
	onManageStall: () => void;
}) {
	const [pickedId, setPickedId] = useState<string>();
	const state = shelfState(usage);
	const blocked = state === "full" || state === "over";
	// Using an expander here swaps the full-shelf box (and the button that had
	// focus) for the form: move focus to the form so the keyboard is not lost.
	const formStart = useRef<HTMLDivElement>(null);
	const wasBlocked = useRef(blocked);
	useEffect(() => {
		if (wasBlocked.current && !blocked) {
			formStart.current?.focus();
		}
		wasBlocked.current = blocked;
	}, [blocked]);
	// An item that sold or was listed meanwhile is no longer picked.
	const picked =
		inventory.find((e) => e.inventoryItemId === pickedId && !e.favourite) ??
		null;
	// Every copy is listed; a favourite shows greyed out with the reason.
	const items = useMemo(
		() =>
			inventory.map((e) => entryPickerItem(e, e.favourite ? FAVOURITE : null)),
		[inventory]
	);
	const pickedKey = picked?.inventoryItemId;
	const pickedIds = useMemo(() => (pickedKey ? [pickedKey] : []), [pickedKey]);

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-2xl">
				<DialogHeader>
					<DialogTitle>Sell an item</DialogTitle>
					<DialogDescription>{INTRO[mode]}</DialogDescription>
				</DialogHeader>
				{blocked ? (
					<ShelfFull
						{...expander}
						onManage={onManageStall}
						pending={pending}
						usage={usage}
					/>
				) : (
					<>
						<div
							className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
							ref={formStart}
							tabIndex={-1}
						>
							<ToggleGroup
								aria-label="How to sell"
								onValueChange={(value) => {
									if (value[0]) {
										onModeChange(value[0] as SellMode);
									}
								}}
								value={[mode]}
								variant="outline"
							>
								{MODES.map(({ Icon, label, value }) => (
									<ToggleGroupItem
										className="aria-pressed:bg-brand aria-pressed:text-brand-foreground aria-pressed:hover:bg-brand"
										key={value}
										value={value}
									>
										<Icon data-icon="inline-start" />
										{label}
									</ToggleGroupItem>
								))}
							</ToggleGroup>
							<ShelfLine usage={usage} />
						</div>
						<ItemPicker
							className="h-[min(50dvh,24rem)] max-sm:h-[18rem]"
							empty={
								<p className="text-muted-foreground text-sm">
									No items in your inventory.{" "}
									<Link className="underline" href="/inventory">
										Open inventory
									</Link>
								</p>
							}
							items={items}
							meta={shopPrice}
							onToggle={(item) => setPickedId(item.id)}
							picked={pickedIds}
						/>
						{mode === "fixed" ? (
							<FixedPriceForm
								entry={picked}
								onSubmit={onList}
								pending={pending}
							/>
						) : (
							<AuctionForm
								entry={picked}
								now={now}
								onSubmit={onStartAuction}
								pending={pending}
							/>
						)}
					</>
				)}
			</DialogContent>
		</Dialog>
	);
}
