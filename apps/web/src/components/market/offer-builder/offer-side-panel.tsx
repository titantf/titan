"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { XIcon } from "lucide-react";
import { useRef } from "react";

import { CurrencyAmount } from "@/components/core/currency-amount";
import { currencyWords } from "@/components/core/currency-words";
import { ItemTile } from "@/components/items/item-tile";
import { PetBriefs } from "@/components/pets/pet-brief";

import { useT } from "@/i18n/provider";
import { TradeTaxNote } from "../trade-tax-note";
import type { InventoryEntry, MarketUser } from "../types";
import { UserChip } from "../user-chip";
import { hasAmount, type SideDraft, sideCount } from "./offer-draft";

/** Credits or gems on a side of the offer; a click takes the amount out. */
function CurrencyChip({
	amount,
	currency,
	onRemove,
}: {
	/** Credits in cents. */
	amount: number;
	currency: "credits" | "gems";
	onRemove: () => void;
}) {
	const t = useT();
	const label = t("Remove {name}", { name: currencyWords(currency, amount) });
	return (
		<button
			aria-label={label}
			className="inline-flex h-10 items-center rounded-md border px-2 text-xs hover:bg-muted"
			onClick={onRemove}
			title={label}
			type="button"
		>
			<CurrencyAmount
				amount={amount}
				currency={currency}
				iconClassName="size-3.5"
			/>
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
	taxPercent,
	unlisted,
	onRemove,
	onClearCredits,
	onClearGems,
}: {
	entries: InventoryEntry[];
	onClearCredits: () => void;
	onClearGems: () => void;
	onRemove: (id: string) => void;
	side: SideDraft;
	/** The trade tax on what this side gives, in percent. */
	taxPercent?: number;
	title: string;
	/** Offered ids without a tile (unlistedItems). */
	unlisted: string[];
	user: MarketUser | null;
}) {
	const t = useT();
	const listRef = useRef<HTMLDivElement>(null);
	// Removing something unmounts the focused button: focus the next one (or the
	// panel) instead of dropping to <body>. `index` counts the amounts too.
	const removeAt = (remove: () => void, index: number) => {
		remove();
		requestAnimationFrame(() => {
			const tiles =
				listRef.current?.querySelectorAll<HTMLElement>("button") ?? [];
			(tiles[index] ?? tiles[index - 1] ?? listRef.current)?.focus();
		});
	};
	const credits = hasAmount(side.credits);
	const gems = hasAmount(side.gems);
	const amounts = Number(credits) + Number(gems);
	return (
		<div className="min-w-0 flex-1 space-y-2 rounded-lg bg-tint p-3">
			<div className="flex items-center justify-between gap-2 text-sm">
				{user ? <UserChip user={user} /> : <span>{title}</span>}
				<span className="shrink-0 text-muted-foreground text-xs tabular-nums">
					{sideCount(side.items.length, t)}
				</span>
			</div>
			<section
				aria-label={t("{name}: offered", { name: user ? user.name : title })}
				className="flex min-h-16 flex-wrap gap-1.5 rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
				data-offer-panel
				ref={listRef}
				tabIndex={-1}
			>
				{credits ? (
					<CurrencyChip
						amount={Math.round(Number(side.credits) * 100)}
						currency="credits"
						onRemove={() => removeAt(onClearCredits, 0)}
					/>
				) : null}
				{gems ? (
					<CurrencyChip
						amount={Number(side.gems)}
						currency="gems"
						onRemove={() => removeAt(onClearGems, amounts - 1)}
					/>
				) : null}
				{entries.map((e, i) => (
					<ItemTile
						badge={
							<XIcon
								aria-hidden="true"
								className="absolute top-0 right-0 pointer-coarse:block hidden size-3 rounded-full bg-background group-hover:block group-focus-visible:block"
							/>
						}
						item={e.item}
						key={e.inventoryItemId}
						label={t("Remove {name}", { name: plainText(e.item.name) })}
						onClick={() =>
							removeAt(() => onRemove(e.inventoryItemId), amounts + i)
						}
						size={40}
					/>
				))}
				{side.items.length === 0 && !(credits || gems) ? (
					<span className="self-center text-muted-foreground text-xs">
						{t("Nothing added yet.")}
					</span>
				) : null}
			</section>
			{unlisted.length > 0 ? (
				<div
					className="flex flex-wrap items-center gap-2 text-xs"
					role="status"
				>
					<span className="min-w-0 flex-1">
						{t(
							"Not in the item list: {count}. Take them out if the offer cannot be sent.",
							{ count: unlisted.length }
						)}
					</span>
					<Button
						onClick={() => {
							for (const id of unlisted) {
								onRemove(id);
							}
							listRef.current?.focus();
						}}
						size="sm"
						type="button"
						variant="outline"
					>
						{t("Remove")}
					</Button>
				</div>
			) : null}
			<TradeTaxNote
				amounts={{
					credits: credits ? Math.round(Number(side.credits) * 100) : 0,
					gems: gems ? Number(side.gems) : 0,
				}}
				percent={taxPercent}
				receiver={user ? "You get" : "They get"}
			/>
			<PetBriefs entries={entries} />
		</div>
	);
}
