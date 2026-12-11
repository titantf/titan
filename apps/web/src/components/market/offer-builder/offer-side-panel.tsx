"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { XIcon } from "lucide-react";
import type { ReactNode } from "react";
import { useRef } from "react";

import { CreditsIcon, GemsIcon } from "@/components/core/currency-icon";
import { formatCredits } from "@/lib/format";

import { ItemImage, ItemTooltip, UserChip } from "../item-tile";
import type { InventoryEntry, MarketUser } from "../types";
import type { SideDraft } from "./offer-draft";
import { hasAmount } from "./offer-draft";

/** Credits or gems on a side of the offer; a click takes the amount out. */
function CurrencyChip({
	children,
	onRemove,
}: {
	children: ReactNode;
	onRemove: () => void;
}) {
	return (
		<button
			className="inline-flex h-10 items-center gap-1 rounded-md border px-2 font-mono text-xs hover:bg-muted"
			onClick={onRemove}
			title="Remove"
			type="button"
		>
			{children}
		</button>
	);
}

/**
 * What one side offers: credits, gems and item tiles, each removable. The
 * panel is the `[data-offer-panel]` focus target once a side's grid is empty.
 */
export function OfferSidePanel({
	title,
	user,
	entries,
	side,
	onRemove,
	onClearCredits,
	onClearGems,
}: {
	entries: InventoryEntry[];
	onClearCredits: () => void;
	onClearGems: () => void;
	onRemove: (id: string) => void;
	side: SideDraft;
	title: string;
	user: MarketUser | null;
}) {
	const listRef = useRef<HTMLDivElement>(null);
	// Removing a tile unmounts the focused button: focus the next one (or the
	// panel) instead of dropping to <body>.
	const removeAt = (id: string, index: number) => {
		onRemove(id);
		requestAnimationFrame(() => {
			const tiles =
				listRef.current?.querySelectorAll<HTMLElement>("button") ?? [];
			(tiles[index] ?? tiles[index - 1] ?? listRef.current)?.focus();
		});
	};
	const credits = hasAmount(side.credits);
	const gems = hasAmount(side.gems);
	return (
		<div className="min-w-0 flex-1 space-y-2 rounded-lg border p-3">
			<div className="flex items-center justify-between gap-2 text-sm">
				{user ? <UserChip user={user} /> : <span>{title}</span>}
				<span className="text-muted-foreground text-xs">
					{entries.length} {entries.length === 1 ? "item" : "items"}
				</span>
			</div>
			<section
				aria-label={`${user ? user.name : title}: offered`}
				className="flex min-h-16 flex-wrap gap-1.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
				data-offer-panel
				ref={listRef}
				tabIndex={-1}
			>
				{credits ? (
					<CurrencyChip onRemove={onClearCredits}>
						<CreditsIcon className="size-3.5" />
						{formatCredits(Math.round(Number(side.credits) * 100))}
					</CurrencyChip>
				) : null}
				{gems ? (
					<CurrencyChip onRemove={onClearGems}>
						<GemsIcon className="size-3.5" />
						{side.gems} Gems
					</CurrencyChip>
				) : null}
				{entries.map((e, i) => (
					<ItemTooltip
						item={e.item}
						key={e.inventoryItemId}
						trigger={
							<button
								aria-label={`Remove ${plainText(e.item.name)}`}
								className="group relative rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
								onClick={() => removeAt(e.inventoryItemId, i)}
								type="button"
							/>
						}
					>
						<ItemImage className="size-10" item={e.item} />
						<XIcon
							aria-hidden="true"
							className="absolute top-0 right-0 hidden size-3 rounded-full bg-background group-hover:block group-focus-visible:block"
						/>
					</ItemTooltip>
				))}
				{entries.length === 0 && !(credits || gems) ? (
					<span className="self-center text-muted-foreground text-xs">
						Nothing added yet.
					</span>
				) : null}
			</section>
		</div>
	);
}
