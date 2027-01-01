"use client";

import { plainText, shownName } from "@hype/contracts/colour-codes";
import { MAX_BUY_AMOUNT } from "@hype/contracts/commerce";
import {
	SHOP_CURRENCY_LABELS,
	shopAmountText,
} from "@hype/contracts/shop-currency";
import { Button } from "@hype/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@hype/ui/components/card";
import {
	Empty,
	EmptyContent,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { Separator } from "@hype/ui/components/separator";
import { keepFocusNear } from "@hype/ui/lib/focus-near";
import { useMutation } from "@tanstack/react-query";
import { Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { RecipientPicker } from "@/components/commerce/recipient-picker";
import { AmountControl } from "@/components/core/amount-control";
import { CurrencyText } from "@/components/core/currency-amount";
import { usePurchaseMoment } from "@/components/core/micro/purchase-moment";
import { Credits } from "@/components/core/num";
import {
	EquipBought,
	type EquipItem,
} from "@/components/inventory/equip-button";
import { BoughtNow } from "@/components/inventory/item-now-button";
import { ItemTile } from "@/components/items/item-tile";
import { MvmOnlyBadge } from "@/components/items/mvm-only";
import { OffFeedSwitch } from "@/components/items/off-feed-switch";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryView } from "@/components/site/query-state";
import { useKeptChoices } from "@/hooks/use-kept-choices";
import { useMe } from "@/hooks/use-me";
import { announce } from "@/lib/a11y";
import { api } from "@/lib/api-client";
import { countLabel, formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";
import {
	CART_LIMIT,
	cartWithDrafts,
	missingFor,
	mostInCart,
	placesInUse,
} from "./cart-change";
import { CartVoucherBox } from "./cart-voucher";
import { CheckoutButton } from "./checkout-button";
import { SAMPLE_CART } from "./commerce-sample";
import { SupportingCreator } from "./creator-code-card";
import { EndedCartItems } from "./ended-cart-items";
import { toEquipItem } from "./equip-item";
import {
	cartAttempt,
	useAttemptKeys,
	useCart,
	useInvalidateCommerce,
} from "./hooks";
import { QualityTag } from "./item-visuals";
import { SaleRuleBadges } from "./sale-rules";
import { PictureOrBlock } from "./sample-art";
import { CartTotal, ShopPrice } from "./shop-price";
import type { CartLine, PurchaseResult, Recipient } from "./types";
import { toastBuyError } from "./use-api-error";
import { useChangeCart } from "./use-change-cart";

/** What the cart page asks next to the items, which the server keeps. */
interface CartChoices {
	offFeed: boolean;
	recipient: Recipient | null;
}

/** "$12.50 credits and 200 gems": what a purchase cost, in every currency. */
const paidText = ({
	currency,
	otherTotals = [],
	total,
}: PurchaseResult): string =>
	[{ amount: total, currency }, ...otherTotals]
		.map((paid) =>
			paid.currency === "credits"
				? formatCredits(paid.amount, { unit: true })
				: shopAmountText(paid.currency, paid.amount)
		)
		.join(" and ");

/** cart.php + load_user_cart.php + increment/decrement/remove/checkout_cart.php. */
export function CartView() {
	const { data: me } = useMe();
	const { data: cart, error, isPending, refetch } = useCart();
	const invalidate = useInvalidateCommerce();
	const [recipient, setRecipient] = useState<Recipient | null>(null);
	const [offFeed, setOffFeed] = useState(false);
	// Back from getting credits or gems: the same friend again (#2057).
	useKeptChoices<CartChoices>("cart", true, (kept) => {
		setRecipient(kept.recipient ?? null);
		setOffFeed(kept.offFeed === true);
	});
	// Only a gift to another player can be kept off the drops feed (#1061).
	const toFriend = recipient !== null && recipient.id !== me?.user.id;
	const keepOff = toFriend && offFeed;
	const attempts = useAttemptKeys();
	const [result, setResult] = useState<PurchaseResult | null>(null);
	const [bought, setBought] = useState<EquipItem[]>([]);
	const moment = usePurchaseMoment();
	const checkoutButton = useRef<HTMLElement | null>(null);

	// The amounts on the page are saved once the presses stop; the checkout
	// waits for that, so it buys what is shown.
	const { change, drafts, waiting } = useChangeCart(() =>
		attempts.done("cart")
	);
	const shownCart = cartWithDrafts(cart, drafts);

	// One attempt = this recipient, the feed switch *and* these cart lines:
	// the request body names no items (`{ expectedOther, expectedTotal,
	// offFeed, recipientId }`), so a key kept across cart changes would replay an older checkout of different items
	// and report it as this one's success.
	const checkoutAttempt = {
		...cartAttempt(recipient?.id ?? null, cart),
		offFeed: keepOff,
	};
	const checkout = useMutation({
		meta: { refreshed: true },
		mutationFn: () =>
			api.post<PurchaseResult>(
				"/api/commerce/cart/checkout",
				{
					expectedOther: cart?.otherTotals,
					expectedTotal: cart?.total,
					offFeed: keepOff,
					recipientId: recipient?.id ?? null,
				},
				{ idempotencyKey: attempts.keyFor("cart", checkoutAttempt) }
			),
		onError: (e) => {
			attempts.settle("cart", e);
			toastBuyError(e);
			// Whatever happened (lost ack, sold out, prices changed), show
			// the server's cart and balance instead of the stale ones.
			invalidate();
		},
		onSuccess: (res) => {
			const only = res.items.length === 1 ? res.items[0] : undefined;
			const what = only ? plainText(only.name) : `${res.items.length} items`;
			moment.celebrate({
				// A haul of three or more is a big buy.
				big: res.items.length >= 3,
				from: checkoutButton.current,
				label: res.recipient
					? `Sent ${what} to ${res.recipient.name}`
					: `Bought: ${what}`,
				stamp: res.recipient ? "Sent" : "Purchased",
			});
			setResult(res);
			// The cart is empty after this: keep what was bought to equip it.
			const got = new Set(res.items.map((item) => item.id));
			setBought(
				res.recipient
					? []
					: (cart?.lines ?? [])
							.filter((l) => got.has(l.item.id))
							.map((l) => toEquipItem(l.item))
			);
			attempts.done("cart");
			toast.success(
				res.recipient
					? `Gift sent to ${res.recipient.name}!`
					: "Purchase complete. Items are in your inventory."
			);
			invalidate();
		},
	});

	if (result) {
		return (
			<PageContainer className="max-w-2xl">
				{moment.layer}
				<Empty className="border">
					<EmptyHeader>
						<EmptyTitle>
							{result.recipient ? "Gift sent" : "Thank you for your purchase"}
						</EmptyTitle>
						<EmptyDescription>
							<CurrencyText>
								{result.recipient
									? `${result.recipient.name} received ${countLabel(result.items.length, "item")} worth ${paidText(result)}.`
									: `${countLabel(result.items.length, "item")} for ${paidText(result)} ${result.items.length === 1 ? "was" : "were"} added to your inventory.`}
							</CurrencyText>
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent className="flex-row flex-wrap justify-center gap-2">
						{bought[0] && bought.length === 1 ? (
							<BoughtNow itemId={bought[0].itemId} size="default" />
						) : null}
						<EquipBought items={bought} />
						<Button
							nativeButton={false}
							render={<Link href="/inventory" />}
							variant={result.recipient ? "default" : "outline"}
						>
							View inventory
						</Button>
						<Button
							nativeButton={false}
							render={<Link href="/shop" />}
							variant="outline"
						>
							Continue shopping
						</Button>
					</EmptyContent>
				</Empty>
			</PageContainer>
		);
	}

	const credits = me?.balances.credits ?? 0;

	return (
		<PageContainer>
			{moment.layer}
			<PageHeader
				description="Review your items, send them as a gift or check out."
				title={`Cart (${shownCart?.count ?? 0})`}
			/>
			<EndedCartItems change={change} items={shownCart?.ended} />
			<QueryView
				data={shownCart}
				empty={
					<Empty className="border border-dashed">
						<EmptyHeader>
							<EmptyTitle>Your shopping cart is empty</EmptyTitle>
							<EmptyDescription>
								Find something you like in the shop.
							</EmptyDescription>
						</EmptyHeader>
						<EmptyContent>
							<Button nativeButton={false} render={<Link href="/shop" />}>
								Continue shopping
							</Button>
						</EmptyContent>
					</Empty>
				}
				error={error}
				errorTitle="Couldn't load your cart"
				isEmpty={(shown) => shown.lines.length === 0}
				label="Loading your cart"
				loading={isPending}
				onRetry={() => refetch()}
				sample={SAMPLE_CART}
			>
				{(shown) => (
					<div className="grid gap-4 lg:grid-cols-[1fr_320px]">
						<div className="divide-y rounded-lg bg-tint">
							{shown.lines.map((line) => {
								const balance =
									me?.balances[line.item.currency ?? "credits"] ?? 0;
								const limit =
									line.quantity + Math.max(0, CART_LIMIT - placesInUse(shown));
								return (
									<CartLineRow
										key={line.item.id}
										limit={limit}
										line={line}
										most={mostInCart(shown, line.item.id, balance, limit)}
										onChange={(quantity) =>
											change({ itemId: line.item.id, quantity })
										}
									/>
								);
							})}
						</div>
						<Card className="h-fit" size="sm">
							<CardHeader>
								<CardTitle>Checkout</CardTitle>
								<CardDescription>
									Optionally send the whole cart to another player.
								</CardDescription>
							</CardHeader>
							<CardContent className="space-y-3">
								<div className="space-y-1.5">
									<p className="font-medium text-xs">Gift to (optional)</p>
									<RecipientPicker onChange={setRecipient} value={recipient} />
								</div>
								{toFriend ? (
									<OffFeedSwitch
										checked={offFeed}
										onCheckedChange={setOffFeed}
									/>
								) : null}
								<Separator />
								<div className="flex justify-between text-sm">
									<span className="text-muted-foreground">Items</span>
									<span className="tabular-nums">{shown.count}</span>
								</div>
								{placesInUse(shown) >= CART_LIMIT ? (
									<p className="text-muted-foreground text-xs">
										Your cart is full: it holds at most {CART_LIMIT} items. For
										more of one item, open it in the shop and buy up to{" "}
										{MAX_BUY_AMOUNT} at once.
									</p>
								) : null}
								{waiting ? (
									<p className="text-muted-foreground text-xs" role="status">
										Too many changes in a short time. Your amounts are kept and
										save on their own in a moment. Nothing was bought.
									</p>
								) : null}
								<CartVoucherBox voucher={shown.voucher} />
								<SupportingCreator />
								<div className="flex justify-between text-sm">
									<span className="text-muted-foreground">Your credits</span>
									<span className="inline-flex items-center gap-1 tabular-nums">
										<Credits cents={credits} />
									</span>
								</div>
								{shown.otherTotals?.map(({ currency }) => (
									<div className="flex justify-between text-sm" key={currency}>
										<span className="text-muted-foreground">
											Your {SHOP_CURRENCY_LABELS[currency].toLowerCase()}
										</span>
										<span className="inline-flex items-center gap-1 tabular-nums">
											<ShopPrice
												amount={me?.balances[currency] ?? 0}
												currency={currency}
											/>
										</span>
									</div>
								))}
								{shown.voucher && shown.voucher.discount > 0 ? (
									<div className="flex justify-between text-sm">
										<span className="text-muted-foreground">Voucher</span>
										<span className="inline-flex items-center tabular-nums">
											-<Credits cents={shown.voucher.discount} />
										</span>
									</div>
								) : null}
								<div className="flex justify-between font-medium">
									<span>Total</span>
									<span className="inline-flex flex-wrap items-center justify-end gap-1 tabular-nums">
										<CartTotal cart={shown} />
									</span>
								</div>
								<CheckoutButton
									busy={checkout.isPending}
									cart={shown}
									keep={{
										choices: { offFeed, recipient } satisfies CartChoices,
										place: "cart",
									}}
									label={recipient ? "Send gift" : "Checkout"}
									missing={missingFor(shown, me?.balances)}
									onClick={(e) => {
										checkoutButton.current = e.currentTarget;
										checkout.mutate();
									}}
									saving={drafts.size > 0}
									signedIn={Boolean(me)}
								/>
							</CardContent>
						</Card>
					</div>
				)}
			</QueryView>
		</PageContainer>
	);
}

function CartLineRow({
	limit,
	line,
	most,
	onChange,
}: {
	/** How many fit in the cart next to the rest of it. */
	limit: number;
	line: CartLine;
	/** How many the player's balance pays for next to the rest of the cart. */
	most: number;
	/** 0 takes the line out. */
	onChange: (quantity: number) => void;
}) {
	const name = plainText(line.item.name);
	return (
		<div className="flex flex-wrap items-center gap-3 p-3">
			<PictureOrBlock className="aspect-square size-14 shrink-0 rounded-md">
				<ItemTile className="shrink-0" item={line.item} size="sm" />
			</PictureOrBlock>
			<div className="min-w-0 flex-1">
				<p className="break-words font-medium text-sm">
					<ColouredText text={shownName(line.item)} />
				</p>
				<QualityTag quality={line.item.quality} />
				<MvmOnlyBadge className="h-4 px-1.5 text-[10px]" item={line.item} />
				<SaleRuleBadges rules={line.item.saleRules} small />
			</div>
			{/* A row of its own on a phone, under the item. */}
			<AmountControl
				className="max-sm:order-last max-sm:w-full sm:w-56"
				label={`How many of ${name}`}
				limit={limit}
				most={most}
				onChange={onChange}
				size="sm"
				value={line.quantity}
			/>
			<div className="w-24 text-right">
				<p className="flex items-center justify-end gap-1 text-sm tabular-nums">
					<ShopPrice amount={line.lineTotal} currency={line.item.currency} />
				</p>
				<p className="flex items-center justify-end gap-1 text-muted-foreground text-xs tabular-nums">
					<ShopPrice amount={line.unitPrice} currency={line.item.currency} />{" "}
					each
				</p>
			</div>
			<Button
				aria-label={`Remove ${name} from cart`}
				onClick={(event) => {
					keepFocusNear(event);
					onChange(0);
					announce(`${name} removed from your cart`);
				}}
				size="icon-sm"
				variant="ghost"
			>
				<Trash2Icon />
			</Button>
		</div>
	);
}
