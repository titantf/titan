"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Badge } from "@hype/ui/components/badge";
import { Button } from "@hype/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import { useMutation, useQuery } from "@tanstack/react-query";
import {
	ArrowLeftRightIcon,
	EyeIcon,
	ShoppingBasketIcon,
	ShoppingCartIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import { EffectPreview } from "@/components/items/effect-preview";
import {
	itemKindLabel,
	TypeExplanation,
} from "@/components/items/item-type-info";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { SkeletonOf } from "@/components/site/skullet";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { toast } from "@/lib/toast";

import { SAMPLE_ITEM_DETAIL } from "./commerce-sample";
import { FavouriteButton } from "./favourites";
import { useAddToCart, useAttemptKeys, useInvalidateCommerce } from "./hooks";
import { ItemImage, QualityTag } from "./item-visuals";
import { PictureOrBlock } from "./sample-art";
import type { PurchaseResult, ShopItemDetail, ShopVariant } from "./types";
import { toastError } from "./use-api-error";

/** Inspect modal (load_shop_item.php): description, Buy Now, Add to Cart, Marketplace, preview. */
export function ItemDialog({
	itemId,
	onOpenChange,
	onSelect,
}: {
	itemId: string | null;
	onOpenChange: (open: boolean) => void;
	/** Open another item (a rarity variant) in the same dialog. */
	onSelect?: (itemId: string) => void;
}) {
	const { data: me } = useMe();
	const attempts = useAttemptKeys();
	const invalidate = useInvalidateCommerce();
	const addToCart = useAddToCart();
	const { data: loaded, isPending } = useQuery({
		enabled: Boolean(itemId),
		queryFn: () =>
			api.get<ShopItemDetail>(`/api/commerce/shop/items/${itemId}`),
		queryKey: ["commerce", "item", itemId],
	});
	const buy = useMutation({
		mutationFn: () =>
			api.post<PurchaseResult>(
				"/api/commerce/shop/buy",
				{ itemId },
				{ idempotencyKey: attempts.keyFor(`buy:${itemId}`) }
			),
		onError: (e) => {
			// A final answer (IDEMPOTENT_REPLAY_UNAVAILABLE, INSUFFICIENT_FUNDS…)
			// retires the key: the next "Buy now" of this item is a new
			// purchase, not a replay that fails until the page reloads.
			// Balances are refetched by the global MutationCache handler.
			if (attempts.settle(`buy:${itemId}`, e)) {
				invalidate().catch(() => undefined);
			}
			toastError(e);
		},
		onSuccess: async (res) => {
			toast.success(
				`Purchased ${res.items[0]?.quality ?? ""} ${plainText(res.items[0]?.name ?? "item")}`,
				{
					description: "It is now in your inventory.",
				}
			);
			attempts.done(`buy:${itemId}`);
			onOpenChange(false);
			await invalidate();
		},
	});

	const credits = me?.balances.credits ?? 0;

	return (
		<Dialog onOpenChange={onOpenChange} open={Boolean(itemId)}>
			<DialogContent className="sm:max-w-lg">
				<SkeletonOf
					data={isPending ? null : loaded}
					label="Loading the item"
					sample={SAMPLE_ITEM_DETAIL}
				>
					{(item) => (
						<div className="grid gap-4">
							<DialogHeader>
								<DialogTitle className="flex items-center gap-2">
									<ColouredText text={item.name} />
									{item.sale > 0 ? (
										<Badge variant="destructive">
											{Math.round(item.sale * 100)}% OFF
										</Badge>
									) : null}
								</DialogTitle>
								<DialogDescription render={<div />}>
									<div className="flex items-center gap-3">
										<QualityTag quality={item.quality} />
										<span className="text-xs">{itemKindLabel(item)}</span>
									</div>
								</DialogDescription>
							</DialogHeader>
							<PictureOrBlock className="mx-auto aspect-square w-48 rounded-md">
								<ItemImage
									className="mx-auto w-48"
									effect={item.effect}
									image={item.image}
									name={plainText(item.name)}
									// The dialog already shows this item in full: no preview card.
									preview={null}
									quality={item.quality}
									type={item.type}
								/>
							</PictureOrBlock>
							<EffectPreview item={{ fn: item.effect, type: item.type }} />
							<Variants onSelect={onSelect} variants={item.variants} />
							{item.description ? (
								<p className="whitespace-pre-line text-muted-foreground text-sm">
									{item.description}
								</p>
							) : null}
							<TypeExplanation text={item.typeExplanation} />
							{item.levelRange && item.levelRange.max > item.levelRange.min ? (
								<p className="text-muted-foreground text-xs">
									Each copy rolls its own level between {item.levelRange.min}{" "}
									and {item.levelRange.max} when you get it.
								</p>
							) : null}
							<DialogFooter className="flex-wrap gap-2 sm:justify-between">
								<div className="flex gap-2">
									<FavouriteButton itemId={item.id} withLabel />
									<Button
										nativeButton={false}
										render={
											<Link
												href={`/market/${item.legacyId ?? item.id}` as Route}
											/>
										}
										size="sm"
										variant="outline"
									>
										<ArrowLeftRightIcon />
										Market
									</Button>
									<PreviewButton item={item} />
								</div>
								<ItemActions
									addPending={addToCart.isPending}
									affordable={credits >= item.salePrice}
									buyPending={buy.isPending}
									item={item}
									onAdd={() => addToCart.mutate(item.id)}
									onBuy={() => buy.mutate()}
									signedIn={Boolean(me)}
								/>
							</DialogFooter>
						</div>
					)}
				</SkeletonOf>
			</DialogContent>
		</Dialog>
	);
}

/** The other rarities of the same base item (TF2 style), lowest first. */
function Variants({
	variants,
	onSelect,
}: {
	variants?: ShopVariant[];
	onSelect?: (itemId: string) => void;
}) {
	if (!variants || variants.length < 2) {
		return null;
	}
	return (
		<div className="space-y-1.5">
			<p className="text-muted-foreground text-xs">Also in other rarities</p>
			<div className="flex flex-wrap gap-1.5">
				{variants.map((v) => (
					<button
						aria-current={v.current ? "true" : undefined}
						className={cn(
							"flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs transition-colors",
							v.current ? "border-foreground" : "hover:bg-muted",
							!(onSelect || v.current) && "cursor-default"
						)}
						disabled={v.current || !onSelect}
						key={v.id}
						onClick={() => onSelect?.(v.id)}
						type="button"
					>
						<QualityTag quality={v.quality} />
						<CreditsIcon className="size-3" />
						<span className="tabular-nums">
							<Credits cents={v.salePrice} />
							<span className="sr-only"> credits</span>
						</span>
					</button>
				))}
			</div>
		</div>
	);
}

function PreviewButton({ item }: { item: ShopItemDetail }) {
	if (!item.previewable) {
		return (
			<Button disabled size="sm" title="No previews" variant="ghost">
				<EyeIcon />
			</Button>
		);
	}
	const command = `/preview ${item.legacyId ?? item.id}`;
	return (
		<Button
			onClick={async () => {
				await navigator.clipboard.writeText(command).catch(() => undefined);
				toast.success("Copied. Paste it into the chat of any titan.tf server", {
					description: command,
				});
			}}
			size="sm"
			title="Preview in-game"
			variant="ghost"
		>
			<EyeIcon />
			Preview
		</Button>
	);
}

function ItemActions({
	item,
	signedIn,
	affordable,
	onBuy,
	onAdd,
	buyPending,
	addPending,
}: {
	item: ShopItemDetail;
	signedIn: boolean;
	affordable: boolean;
	onBuy: () => void;
	onAdd: () => void;
	buyPending: boolean;
	addPending: boolean;
}) {
	if (!signedIn) {
		return (
			<Button
				nativeButton={false}
				render={<a href={steamSignInUrl("/shop")} />}
				size="sm"
			>
				Sign in to buy
			</Button>
		);
	}
	if (!item.purchasable) {
		return (
			<Button disabled size="sm" variant="outline">
				This item is not purchasable
			</Button>
		);
	}
	return (
		<div className="flex gap-2">
			<Button
				aria-label="Add to cart"
				disabled={addPending}
				onClick={onAdd}
				size="sm"
				variant="outline"
			>
				<ShoppingBasketIcon />
			</Button>
			<Button disabled={!affordable || buyPending} onClick={onBuy} size="sm">
				<ShoppingCartIcon />
				{affordable ? "Buy now" : "Not enough credits"} ·
				<CreditsIcon className="size-3.5" />
				<Credits cents={item.salePrice} />
			</Button>
		</div>
	);
}
