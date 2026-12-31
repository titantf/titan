"use client";

import { dollarInputToCents } from "@hype/contracts/money";
import { shownCopyName } from "@hype/contracts/shiny";
import { Button } from "@hype/ui/components/button";
import { DialogFooter } from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import type { ReactNode } from "react";
import { CurrencyText } from "@/components/core/currency-amount";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { QualityTag } from "@/components/items/item-image";
import { ItemTile } from "@/components/items/item-tile";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { useT } from "@/i18n/provider";
import type { Translate } from "@/i18n/translate";
import {
	amountError,
	capWords,
	creditPrice,
	dollarField,
	listingCap,
	overCap,
} from "../browse/price-words";
import type { InventoryEntry } from "../types";
import { type ItemQuote, PriceChips } from "./price-panel";

/** The typed price against the cap of the picked item. */
export interface PriceLimit {
	/** Highest price in cents; null: no cap known on this side. */
	cap: number | null;
	/** The cap in plain words; null while nothing is picked. */
	capNote: string | null;
	/** The typed price in cents; null when it is not an amount. */
	cents: number | null;
	/** Above the cap. It also holds for the credits on top of wanted items. */
	tooHigh: boolean;
}

export function priceLimit(
	selected: InventoryEntry | null,
	price: string,
	t: Translate
): PriceLimit {
	const cents = dollarInputToCents(price);
	const cap = selected ? listingCap(creditPrice(selected.item)) : null;
	return {
		cap,
		capNote: selected
			? capWords(
					creditPrice(selected.item),
					selected.item.quality,
					t,
					selected.item.shopValue !== undefined
				)
			: null,
		cents,
		tooHigh: overCap(cents, cap),
	};
}

/** What is wrong with the typed price, in words; null when it can be sent. */
export function priceError(
	price: string,
	forItems: boolean,
	limit: PriceLimit,
	t: Translate
): string | null {
	// The credits on top of wanted items are optional: none, or 0.
	if (forItems && (price === "" || limit.cents === 0)) {
		return null;
	}
	return amountError(price, t) ?? (limit.tooHigh ? limit.capNote : null);
}

/**
 * What the sell form still misses, by the id of the element each message
 * belongs to (`useFormErrors`): the item, the price, the wanted items.
 */
export function sellErrors(
	{
		picked,
		price,
		forItems,
		limit,
		wants,
	}: {
		/** A copy is picked. */
		picked: boolean;
		price: string;
		forItems: boolean;
		limit: PriceLimit;
		/** How many items the seller asks for. */
		wants: number;
	},
	t: Translate
): Record<string, string | null> {
	return {
		"listing-item": picked ? null : t("Pick an item to list."),
		"listing-price": priceError(price, forItems, limit, t),
		"listing-wants":
			!forItems || wants > 0 ? null : t("Choose at least one item you want."),
	};
}

/** "List for $4.10", "List for items", or "List item" before a price is typed. */
export function submitWords(
	forItems: boolean,
	cents: number | null,
	t: Translate
): ReactNode {
	if (forItems) {
		return t("List for items");
	}
	return cents !== null && cents > 0 ? (
		<>
			List for
			<Credits cents={cents} />
		</>
	) : (
		t("List item")
	);
}

/** The copy being sold, or the prompt to pick one. */
export function PickedItem({
	selected,
	error,
}: {
	selected: InventoryEntry | null;
	/** The form's message for this step ("Pick an item to list."). */
	error: ReactNode;
}) {
	const t = useT();
	return (
		<div className="flex min-w-0 items-center gap-3 rounded-2xl bg-tint p-2.5">
			<ItemTile
				item={selected?.item ?? null}
				preview={false}
				size={56}
				tooltip={false}
			/>
			<div className="min-w-0 space-y-0.5">
				<p
					className="truncate font-semibold outline-none"
					id="listing-item"
					tabIndex={-1}
				>
					{selected ? (
						<ColouredText text={shownCopyName(selected.item)} />
					) : (
						t("Pick an item to sell")
					)}
				</p>
				{selected ? <QualityTag quality={selected.item.quality} /> : null}
				{error}
			</div>
		</div>
	);
}

/** The cap under the price field: a quiet line, or the reason once it is hit. */
function CapNote({
	limit,
	onPrice,
}: {
	limit: PriceLimit;
	onPrice: (price: string) => void;
}) {
	const t = useT();
	const { cap, capNote, tooHigh } = limit;
	if (!capNote) {
		return null;
	}
	if (!tooHigh) {
		return (
			<p className="text-muted-foreground text-xs">
				<CurrencyText>{capNote}</CurrencyText>
			</p>
		);
	}
	return (
		<p className="rounded-xl bg-warning/15 px-3 py-2 text-sm" role="status">
			{t("This price is above the limit.")}{" "}
			<CurrencyText>{capNote}</CurrencyText>
			{cap === null ? null : (
				<Button
					className="ml-2 align-baseline"
					onClick={() => onPrice(dollarField(cap))}
					size="xs"
					type="button"
					variant="outline"
				>
					Use
					<Credits cents={cap} />
				</Button>
			)}
		</p>
	);
}

/**
 * The price: the field, the suggested prices as chips (match lowest, undercut
 * by 1%, last sale) and the cap in plain words. For a listing that asks for
 * items the field is the optional credits on top: no chips, the same cap.
 */
export function SellPriceField({
	forItems,
	price,
	onPrice,
	limit,
	quote,
	invalid,
	error,
}: {
	forItems: boolean;
	price: string;
	onPrice: (price: string) => void;
	limit: PriceLimit;
	quote: ItemQuote;
	/** `form.invalid("listing-price")`. */
	invalid: { "aria-describedby"?: string; "aria-invalid"?: true };
	/** `form.error("listing-price")`. */
	error: ReactNode;
}) {
	const t = useT();
	return (
		<div className="space-y-1.5">
			<Label htmlFor="listing-price">
				<CreditsIcon className="size-3.5" />
				{forItems ? t("Credits on top ($), optional") : t("Price ($)")}
			</Label>
			<Input
				className="h-11 text-lg tabular-nums sm:max-w-48"
				id="listing-price"
				inputMode="decimal"
				min={forItems ? "0" : "0.01"}
				onChange={(e) => onPrice(e.target.value)}
				placeholder="9.99"
				step="0.01"
				type="number"
				value={price}
				{...invalid}
			/>
			{error}
			{forItems ? null : (
				<PriceChips
					cap={limit.cap}
					current={limit.cents}
					onPick={(chip) => onPrice(dollarField(chip.cents))}
					quote={quote}
				/>
			)}
			<CapNote limit={limit} onPrice={onPrice} />
		</div>
	);
}

/** The button that sends the form, named after what it does. */
export function ListButton({
	pending,
	label,
}: {
	pending: boolean;
	label: ReactNode;
}) {
	const t = useT();
	const text = pending ? t("Listing…") : label;
	return (
		<DialogFooter>
			<Button busy={pending} type="submit">
				{text}
			</Button>
		</DialogFooter>
	);
}
