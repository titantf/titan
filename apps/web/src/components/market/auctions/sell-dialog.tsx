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
import type { ReactNode } from "react";
import { useEffect, useRef, useState } from "react";

import type {
	CreateListingBody,
	InventoryEntry,
} from "@/components/market/types";

import { AuctionForm } from "./auction-form";
import { FixedPriceForm } from "./fixed-price-form";
import { ItemPicker } from "./item-picker";
import type { ExpanderActions } from "./shelf-parts";
import { ShelfFull, ShelfLine } from "./shelf-parts";
import type { ShelfUsage } from "./shelves";
import { shelfState } from "./shelves";
import type { StartAuctionBody } from "./types";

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
	inventoryStatus,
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
	/** Loading skeleton or load error of the inventory. */
	inventoryStatus?: ReactNode;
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
							className="focus-visible:ring-ring flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-md outline-none focus-visible:ring-2"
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
							entries={inventory}
							onPick={(entry) => setPickedId(entry.inventoryItemId)}
							selectedId={picked?.inventoryItemId}
							status={inventoryStatus}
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
