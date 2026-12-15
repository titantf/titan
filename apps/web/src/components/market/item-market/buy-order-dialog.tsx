"use client";

import {
	BUY_ORDER_MAX_QUANTITY,
	BUY_ORDER_TTL_DAYS,
} from "@hype/contracts/market-exchange-limits";
import { LISTING_PRICE_MULTIPLIER } from "@hype/contracts/market-limits";
import { dollarInputToCents } from "@hype/contracts/money";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { FieldError } from "@hype/ui/components/field";
import { Input } from "@hype/ui/components/input";
import { Label } from "@hype/ui/components/label";
import { useState } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { ItemImage } from "@/components/market/item-tile";
import type { Listing, MarketItem } from "@/components/market/types";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { useFormErrors } from "@/hooks/use-form-errors";
import { formatCredits } from "@/lib/format";

import { ORDER_QUANTITY_HINT, orderQuantity } from "./order-quantity";
import type { PlaceBuyOrderBody } from "./types";

/**
 * "Place a buy order": name a price and a quantity; the total is held from
 * the balance until the order fills, is cancelled or expires. When a listing
 * is already for sale at or below the price, the buyer is told and chooses:
 * buy that listing now, or place the order anyway. Nothing is matched in the
 * background.
 */
export function BuyOrderDialog({
	open,
	onOpenChange,
	item,
	credits,
	suggested,
	cheapest,
	pending = false,
	onSubmit,
	onBuyNow,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	item: MarketItem;
	/** The viewer's spendable credits, in cents. */
	credits: number;
	/** Cents that pre-fill the price (the top open order). */
	suggested?: number | null;
	/** The cheapest credit listing of another player, if any. */
	cheapest?: Listing;
	pending?: boolean;
	onSubmit: (body: PlaceBuyOrderBody) => void;
	/** Buys `cheapest` at its price (after this dialog's own confirmation). */
	onBuyNow: (listing: Listing) => void;
}) {
	const [price, setPrice] = useState(
		suggested ? (suggested / 100).toFixed(2) : ""
	);
	const [quantity, setQuantity] = useState("1");
	// Set once the buyer has been told about a cheaper listing.
	const [told, setTold] = useState(false);
	const form = useFormErrors();
	// null while the box holds no orderable quantity (empty, 0, 2.5, > cap).
	const count = orderQuantity(quantity);
	const cents = dollarInputToCents(price) ?? 0;
	const total = count === null ? 0 : cents * count;
	const cap = item.price > 0 ? item.price * LISTING_PRICE_MULTIPLIER : null;
	const crossing =
		cheapest && cents > 0 && cents >= cheapest.price ? cheapest : undefined;
	const body = (allowAboveListing: boolean): PlaceBuyOrderBody => ({
		allowAboveListing,
		itemId: item.id,
		price,
		// Only built after the quantity check passed.
		quantity: count ?? 0,
	});
	const edit = (set: (value: string) => void, field: string, value: string) => {
		set(value);
		setTold(false);
		form.clear(field);
		form.clear("order-total");
	};

	return (
		<Dialog onOpenChange={onOpenChange} open={open}>
			<DialogContent className="sm:max-w-md">
				<DialogHeader>
					<DialogTitle>Place a buy order</DialogTitle>
					<DialogDescription>
						You get the item as soon as someone sells it at your price. The
						credits are held until then. Cancelling gives them back, and so does
						the end of the {BUY_ORDER_TTL_DAYS} days an order stays open.
					</DialogDescription>
				</DialogHeader>
				<form
					className="space-y-4"
					noValidate
					onSubmit={form.onSubmit(
						() => {
							if (crossing && !told) {
								setTold(true);
								return;
							}
							onSubmit(body(Boolean(crossing)));
						},
						() => ({
							"order-price":
								(cents > 0 ? null : "Enter a price above $0.") ??
								(cap !== null && cents > cap
									? `At most ${formatCredits(cap)} for this item (2× the shop price).`
									: null),
							"order-quantity": count === null ? ORDER_QUANTITY_HINT : null,
							"order-total":
								total > credits
									? `You have ${formatCredits(credits)}. Lower the price or the quantity.`
									: null,
						})
					)}
				>
					<div className="flex items-center gap-3">
						<ItemImage
							className="size-12 shrink-0"
							item={item}
							preview={false}
						/>
						<p className="min-w-0 truncate font-medium text-sm">
							{item.quality} <ColouredText text={item.name} />
						</p>
					</div>
					<div className="grid grid-cols-2 gap-3">
						<div className="space-y-1">
							<Label htmlFor="order-price">Price each ($)</Label>
							<Input
								id="order-price"
								inputMode="decimal"
								min="0.01"
								onChange={(e) => edit(setPrice, "order-price", e.target.value)}
								placeholder="9.99"
								step="0.01"
								type="number"
								value={price}
								{...form.invalid("order-price")}
							/>
							{form.error("order-price")}
						</div>
						<div className="space-y-1">
							<Label htmlFor="order-quantity">Quantity</Label>
							<Input
								id="order-quantity"
								inputMode="numeric"
								max={BUY_ORDER_MAX_QUANTITY}
								min="1"
								onChange={(e) =>
									edit(setQuantity, "order-quantity", e.target.value)
								}
								step="1"
								type="number"
								value={quantity}
								{...(count === null
									? {
											"aria-describedby": "order-quantity-error",
											"aria-invalid": true,
										}
									: form.invalid("order-quantity"))}
							/>
							{form.error("order-quantity") ??
								(count === null ? (
									<FieldError id="order-quantity-error">
										{ORDER_QUANTITY_HINT}
									</FieldError>
								) : null)}
						</div>
					</div>
					<dl className="space-y-1.5 rounded-xl bg-muted px-3 py-2.5 text-sm">
						<div className="flex justify-between gap-3">
							<dt className="text-muted-foreground">Held now</dt>
							<dd
								className="inline-flex items-center gap-1 font-semibold tabular-nums outline-none"
								id="order-total"
								tabIndex={-1}
							>
								{count === null ? (
									<span className="font-normal text-destructive">
										Check the quantity
									</span>
								) : (
									<>
										<CreditsIcon className="size-3.5" />
										<Credits cents={total} />
									</>
								)}
							</dd>
						</div>
						<div className="flex justify-between gap-3">
							<dt className="text-muted-foreground">Balance after</dt>
							<dd className="inline-flex items-center gap-1 tabular-nums">
								<CreditsIcon className="size-3.5" />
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
									<CreditsIcon className="size-3.5" />
									<Credits cents={crossing.price} />
								</span>
								, at or below your price. Buy it now for{" "}
								<Credits cents={crossing.price} /> instead of waiting?
							</p>
							<div className="flex flex-wrap gap-2">
								<Button
									disabled={pending || credits < crossing.price}
									onClick={() => {
										onBuyNow(crossing);
										onOpenChange(false);
									}}
									size="sm"
									type="button"
								>
									Buy now
									<span className="inline-flex items-center">
										(<CreditsIcon className="mr-0.5 size-3.5 scale-100" />
										<Credits cents={crossing.price} />)
									</span>
								</Button>
								<Button
									disabled={pending}
									size="sm"
									type="submit"
									variant="outline"
								>
									Place order anyway
								</Button>
							</div>
						</div>
					) : (
						<DialogFooter>
							<Button disabled={pending} type="submit">
								{pending ? "Placing…" : "Place buy order"}
							</Button>
						</DialogFooter>
					)}
				</form>
			</DialogContent>
		</Dialog>
	);
}
