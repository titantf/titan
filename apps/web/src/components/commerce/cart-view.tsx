"use client";

import { plainText } from "@hype/contracts/colour-codes";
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
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MinusIcon, PlusIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { usePurchaseMoment } from "@/components/core/micro/purchase-moment";
import { Credits } from "@/components/core/num";
import {
	EquipBought,
	type EquipItem,
} from "@/components/inventory/equip-button";
import { OffFeedSwitch } from "@/components/items/off-feed-switch";
import { fromMarketItem } from "@/components/items/preview/preview-from";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { PageContainer, PageHeader } from "@/components/site/page-header";
import { QueryView } from "@/components/site/query-state";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { formatCredits } from "@/lib/format";
import { toast } from "@/lib/toast";

import { SAMPLE_CART } from "./commerce-sample";
import { toEquipItem } from "./equip-item";
import {
	CART_KEY,
	cartAttempt,
	useAttemptKeys,
	useCart,
	useInvalidateCommerce,
} from "./hooks";
import { ItemImage, QualityTag } from "./item-visuals";
import { RecipientPicker } from "./recipient-picker";
import { PictureOrBlock } from "./sample-art";
import type { Cart, CartLine, PurchaseResult, Recipient } from "./types";
import { toastError } from "./use-api-error";

/** cart.php + load_user_cart.php + increment/decrement/remove/checkout_cart.php. */
export function CartView() {
	const { data: me } = useMe();
	const { data: cart, error, isPending, refetch } = useCart();
	const queryClient = useQueryClient();
	const invalidate = useInvalidateCommerce();
	const [recipient, setRecipient] = useState<Recipient | null>(null);
	const [offFeed, setOffFeed] = useState(false);
	// Only a gift to another player can be kept off the drops feed (#1061).
	const toFriend = recipient !== null && recipient.id !== me?.user.id;
	const keepOff = toFriend && offFeed;
	const attempts = useAttemptKeys();
	const [result, setResult] = useState<PurchaseResult | null>(null);
	const [bought, setBought] = useState<EquipItem[]>([]);
	const moment = usePurchaseMoment();
	const checkoutButton = useRef<HTMLElement | null>(null);

	const change = useMutation({
		mutationFn: ({
			itemId,
			op,
		}: {
			itemId: string;
			op: "inc" | "dec" | "remove";
		}) => {
			if (op === "inc") {
				return api.post<{ cart: Cart }>("/api/commerce/cart/items", { itemId });
			}
			if (op === "dec") {
				return api.post<{ cart: Cart }>(
					`/api/commerce/cart/items/${itemId}/decrement`
				);
			}
			return api.delete<{ cart: Cart }>(`/api/commerce/cart/items/${itemId}`);
		},
		onError: (e) => toastError(e),
		onSuccess: (res) => {
			queryClient.setQueryData(CART_KEY, res.cart);
			attempts.done("cart");
		},
	});

	// One attempt = this recipient, the feed switch *and* these cart lines:
	// the request body names no items (`{ expectedTotal, offFeed,
	// recipientId }`), so a key kept across cart changes would replay an older checkout of different items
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
					expectedTotal: cart?.total,
					offFeed: keepOff,
					recipientId: recipient?.id ?? null,
				},
				{ idempotencyKey: attempts.keyFor("cart", checkoutAttempt) }
			),
		onError: async (e) => {
			attempts.settle("cart", e);
			toastError(e);
			// Whatever happened (lost ack, sold out, prices changed), show
			// the server's cart and balance instead of the stale ones.
			await invalidate();
		},
		onSuccess: async (res) => {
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
			// The cart is empty after this: keep its items to equip them.
			setBought(
				res.recipient ? [] : (cart?.lines ?? []).map((l) => toEquipItem(l.item))
			);
			attempts.done("cart");
			toast.success(
				res.recipient
					? `Gift sent to ${res.recipient.name}!`
					: "Purchase complete. Items are in your inventory."
			);
			await invalidate();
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
							{result.recipient
								? `${result.recipient.name} received ${result.items.length} item(s) worth ${formatCredits(result.total)}.`
								: `${result.items.length} item(s) for ${formatCredits(result.total)} were added to your inventory.`}
						</EmptyDescription>
					</EmptyHeader>
					<EmptyContent className="flex-row flex-wrap justify-center gap-2">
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
				title={`Cart (${cart?.count ?? 0})`}
			/>
			<QueryView
				data={cart}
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
							{shown.lines.map((line) => (
								<CartLineRow
									key={line.item.id}
									line={line}
									onChange={(op) => change.mutate({ itemId: line.item.id, op })}
									pending={change.isPending}
								/>
							))}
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
								<div className="flex justify-between text-sm">
									<span className="text-muted-foreground">Your credits</span>
									<span className="inline-flex items-center gap-1 tabular-nums">
										<CreditsIcon className="size-3.5" />
										<Credits cents={credits} />
									</span>
								</div>
								<div className="flex justify-between font-medium">
									<span>Total</span>
									<span className="inline-flex items-center gap-1 tabular-nums">
										<CreditsIcon className="size-4" />
										<Credits cents={shown.total} />
									</span>
								</div>
								<Button
									className="w-full"
									disabled={checkout.isPending || credits < shown.total}
									onClick={(e) => {
										checkoutButton.current = e.currentTarget;
										checkout.mutate();
									}}
								>
									{credits < shown.total ? (
										"Not enough credits"
									) : (
										<>
											{recipient ? "Send gift" : "Checkout"}
											<span className="inline-flex items-center">
												(<CreditsIcon className="mr-0.5 size-4 scale-100" />
												<Credits cents={shown.total} />
												<span className="sr-only"> credits</span>)
											</span>
										</>
									)}
								</Button>
							</CardContent>
						</Card>
					</div>
				)}
			</QueryView>
		</PageContainer>
	);
}

function CartLineRow({
	line,
	pending,
	onChange,
}: {
	line: CartLine;
	pending: boolean;
	onChange: (op: "inc" | "dec" | "remove") => void;
}) {
	return (
		<div className="flex items-center gap-3 p-3">
			<PictureOrBlock className="aspect-square size-14 shrink-0 rounded-md">
				<ItemImage
					className="size-14 shrink-0"
					image={line.item.image}
					name={plainText(line.item.name)}
					preview={fromMarketItem(line.item)}
					quality={line.item.quality}
					sizes="56px"
				/>
			</PictureOrBlock>
			<div className="min-w-0 flex-1">
				<p className="truncate font-medium text-sm">
					<ColouredText text={line.item.name} />
				</p>
				<QualityTag quality={line.item.quality} />
			</div>
			<div className="flex items-center gap-1">
				<Button
					aria-label="Remove one"
					disabled={pending}
					onClick={() => onChange("dec")}
					size="icon-sm"
					variant="outline"
				>
					<MinusIcon />
				</Button>
				<span className="w-8 text-center text-sm tabular-nums">
					{line.quantity}
				</span>
				<Button
					aria-label="Add one"
					disabled={pending}
					onClick={() => onChange("inc")}
					size="icon-sm"
					variant="outline"
				>
					<PlusIcon />
				</Button>
			</div>
			<div className="w-24 text-right">
				<p className="flex items-center justify-end gap-1 text-sm tabular-nums">
					<CreditsIcon className="size-3.5" />
					<Credits cents={line.lineTotal} />
				</p>
				<p className="flex items-center justify-end gap-1 text-muted-foreground text-xs tabular-nums">
					<CreditsIcon className="size-3" />
					<Credits cents={line.unitPrice} /> each
				</p>
			</div>
			<Button
				aria-label="Remove from cart"
				disabled={pending}
				onClick={() => onChange("remove")}
				size="icon-sm"
				variant="ghost"
			>
				<Trash2Icon />
			</Button>
		</div>
	);
}
