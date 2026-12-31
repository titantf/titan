"use client";

import { shownName } from "@hype/contracts/colour-codes";
import {
	BUY_ORDER_MAX_QUANTITY,
	BUY_ORDER_TTL_DAYS,
} from "@hype/contracts/market-exchange-limits";
import { dollarInputToCents } from "@hype/contracts/money";
import { qualityBefore } from "@hype/contracts/quality-name";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useState } from "react";
import { AmountControl } from "@/components/core/amount-control";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { ItemTile } from "@/components/items/item-tile";
import {
	amountError,
	creditPrice,
	listingCap,
} from "@/components/market/browse/price-words";
import type { Listing, MarketItem } from "@/components/market/types";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { useFormErrors } from "@/hooks/use-form-errors";
import { useT } from "@/i18n/provider";
import { mostAffordable } from "@/lib/amount";
import { formatCredits } from "@/lib/format";

import type { PlaceBuyOrderBody } from "./types";

interface BuyOrderFormProps {
	/** The cheapest credit listing of another player, if any. */
	cheapest?: Listing;
	/** The viewer's spendable credits, in cents. */
	credits: number;
	item: MarketItem;
	/** Buys `cheapest` at its price (after this dialog's own confirmation). */
	onBuyNow: (listing: Listing) => void;
	onOpenChange: (open: boolean) => void;
	onSubmit: (body: PlaceBuyOrderBody) => void;
	pending?: boolean;
	/** Cents that pre-fill the price (the top open order). */
	suggested?: number | null;
}

/**
 * "Place a buy order": name a price and a quantity; the total is held from
 * the balance until the order fills, is cancelled or expires. When a listing
 * is already for sale at or below the price, the buyer is told and chooses:
 * buy that listing now, or place the order anyway. Nothing is matched in the
 * background.
 */
export function BuyOrderDialog({
	open,
	...form
}: BuyOrderFormProps & { open: boolean }) {
	const t = useT();
	return (
		<Dialog onOpenChange={form.onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>{t("Place a buy order")}</DialogTitle>
					<DialogDescription>
						{t(
							"You get the item as soon as someone sells it at your price. The credits are held until then. Cancelling gives them back, and so does the end of the {days} days an order stays open.",
							{ days: BUY_ORDER_TTL_DAYS }
						)}
					</DialogDescription>
				</DialogHeader>
				<BuyOrderForm {...form} />
			</DialogContent>
		</Dialog>
	);
}

/** Made anew for each opening, so an old price or notice never stays (#5858). */
export function BuyOrderForm({
	onOpenChange,
	item,
	credits,
	suggested,
	cheapest,
	pending = false,
	onSubmit,
	onBuyNow,
}: BuyOrderFormProps) {
	const t = useT();
	// The top order when the form opened, or once the prices are there: it does
	// not move while the buyer looks at it.
	const [top, setTop] = useState(suggested);
	if (!top && suggested) {
		setTop(suggested);
	}
	const [typed, setTyped] = useState<string | null>(null);
	const price = typed ?? (top ? (top / 100).toFixed(2) : "");
	const [quantity, setQuantity] = useState(1);
	// Set once the buyer has been told about a cheaper listing.
	const [told, setTold] = useState(false);
	const form = useFormErrors();
	const cents = dollarInputToCents(price) ?? 0;
	const total = cents * quantity;
	const cap = listingCap(creditPrice(item));
	const crossing =
		cheapest && cents > 0 && cents >= cheapest.price ? cheapest : undefined;
	const body = (allowAboveListing: boolean): PlaceBuyOrderBody => ({
		allowAboveListing,
		itemId: item.id,
		price,
		quantity,
	});
	const edited = () => {
		setTold(false);
		form.clear("order-price");
		form.clear("order-total");
	};

	return (
		<form
			className="space-y-4"
			noValidate
			onSubmit={form.onSubmit(
				() => {
					// Enter only asks, also the second time: the order above a
					// listing needs its own button.
					if (crossing) {
						setTold(true);
						return;
					}
					onSubmit(body(false));
				},
				() => ({
					"order-price":
						amountError(price, t) ??
						(cap !== null && cents > cap
							? t("At most {price} for this item (2× the shop price).", {
									price: formatCredits(cap, { unit: true }),
								})
							: null),
					"order-total":
						total > credits
							? t("You have {price}. Lower the price or the quantity.", {
									price: formatCredits(credits, { unit: true }),
								})
							: null,
				})
			)}
		>
			<div className="flex items-center gap-3">
				<ItemTile item={item} preview={false} size={48} tooltip={false} />
				<p className="min-w-0 break-words font-medium text-sm">
					{qualityBefore(item.quality, item.name)}{" "}
					<ColouredText text={shownName(item)} />
				</p>
			</div>
			<div className="grid gap-3 sm:grid-cols-2">
				<div className="space-y-1">
					<Label htmlFor="order-price">
						<CreditsIcon className="size-3.5" />
						{t("Price each ($)")}
					</Label>
					<Input
						id="order-price"
						inputMode="decimal"
						min="0.01"
						onChange={(e) => {
							setTyped(e.target.value);
							edited();
						}}
						placeholder="9.99"
						step="0.01"
						type="number"
						value={price}
						{...form.invalid("order-price")}
					/>
					{form.error("order-price")}
				</div>
				<div className="space-y-1">
					<Label htmlFor="order-quantity">{t("Quantity")}</Label>
					<AmountControl
						id="order-quantity"
						label={t("Quantity")}
						limit={BUY_ORDER_MAX_QUANTITY}
						most={
							cents > 0
								? mostAffordable(credits, cents, BUY_ORDER_MAX_QUANTITY)
								: undefined
						}
						onChange={(next) => {
							setQuantity(next);
							edited();
						}}
						value={quantity}
					/>
				</div>
			</div>
			<dl className="space-y-1.5 rounded-xl bg-muted px-3 py-2.5 text-sm">
				<div className="flex justify-between gap-3">
					<dt className="text-muted-foreground">{t("Held now")}</dt>
					<dd
						className="inline-flex items-center gap-1 font-semibold tabular-nums outline-none"
						id="order-total"
						tabIndex={-1}
					>
						<Credits cents={total} />
					</dd>
				</div>
				<div className="flex justify-between gap-3">
					<dt className="text-muted-foreground">{t("Balance after")}</dt>
					<dd className="tabular-nums">
						<Credits cents={total <= credits ? credits - total : credits} />
					</dd>
				</div>
			</dl>
			{form.error("order-total")}
			{crossing && told ? (
				<div
					className="space-y-2 rounded-xl bg-brand/15 px-3 py-2.5 text-sm"
					role="status"
				>
					<p>
						One is for sale right now at{" "}
						<span className="inline-flex items-center gap-1 align-bottom font-semibold tabular-nums">
							<Credits cents={crossing.price} />
						</span>
						, at or below your price. Buy it now for{" "}
						<Credits cents={crossing.price} /> instead of waiting?
					</p>
					<div className="flex flex-wrap gap-2">
						<Button
							busy={pending}
							disabled={credits < crossing.price}
							onClick={() => {
								onBuyNow(crossing);
								onOpenChange(false);
							}}
							size="sm"
							type="button"
						>
							{t("Buy now")}
							<span className="inline-flex items-center">
								(<Credits cents={crossing.price} />)
							</span>
						</Button>
						<Button
							busy={pending}
							onClick={() => onSubmit(body(true))}
							size="sm"
							type="button"
							variant="outline"
						>
							{t("Place order anyway")}
						</Button>
					</div>
				</div>
			) : (
				<DialogFooter>
					<Button busy={pending} type="submit">
						{pending ? t("Placing…") : t("Place buy order")}
					</Button>
				</DialogFooter>
			)}
		</form>
	);
}
