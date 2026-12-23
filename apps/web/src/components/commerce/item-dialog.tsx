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
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
	ArrowLeftRightIcon,
	ShoppingBasketIcon,
	ShoppingCartIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { CreditsIcon } from "@/components/core/currency-icon";
import { Credits } from "@/components/core/num";
import {
	EquipButton,
	useEquipDialog,
} from "@/components/inventory/equip-button";
import { ItemName } from "@/components/items/item-name";
import {
	itemKindLabel,
	TypeExplanation,
} from "@/components/items/item-type-info";
import { MvmOnlyBadge } from "@/components/items/mvm-only";
import { LazyItemPreview } from "@/components/items/preview/lazy-item-preview";
import {
	CopyCommandButton,
	PreviewToggle,
} from "@/components/items/preview/preview-actions";
import { fromMarketItem } from "@/components/items/preview/preview-from";
import { SoundPackNote } from "@/components/items/preview/sound-pack-note";
import { useItemPreview } from "@/components/items/preview/use-item-preview";
import { ShareToFeedButton } from "@/components/items/share/share-to-feed";
import { PaintShopNote } from "@/components/paint/paint-shop-note";
import { SkeletonOf } from "@/components/site/skullet";
import { useItemReveal } from "@/components/unbox/item-reveal";
import { rolledLine } from "@/components/unbox/item-reveal-card";
import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { steamSignInUrl } from "@/lib/steam-sign-in";
import { toast } from "@/lib/toast";

import { SAMPLE_ITEM_DETAIL } from "./commerce-sample";
import { toEquipItem } from "./equip-item";
import { FavouriteButton } from "./favourites";
import { useAddToCart, useAttemptKeys, useInvalidateCommerce } from "./hooks";
import { ItemImage, QualityTag } from "./item-visuals";
import { OwnedCount } from "./owned-count";
import { changedPrice, withNewPrice } from "./price-changed";
import { PictureOrBlock } from "./sample-art";
import type { PurchaseResult, ShopItemDetail, ShopVariant } from "./types";
import { toastError } from "./use-api-error";

/** Inspect modal (load_shop_item.php): description, Buy Now, Add to Cart, Marketplace, the item's preview. */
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
	const queryClient = useQueryClient();
	const attempts = useAttemptKeys();
	const invalidate = useInvalidateCommerce();
	const addToCart = useAddToCart();
	const itemReveal = useItemReveal();
	const equipDialog = useEquipDialog();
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
				// The dialog may be open by legacy id (a site look's link).
				{ expectedPrice: loaded?.salePrice, itemId: loaded?.id ?? itemId },
				{
					idempotencyKey: attempts.keyFor(`buy:${itemId}`, loaded?.salePrice),
				}
			),
		onError: (e) => {
			// A final answer (IDEMPOTENT_REPLAY_UNAVAILABLE, INSUFFICIENT_FUNDS…)
			// retires the key: the next "Buy now" of this item is a new
			// purchase, not a replay that fails until the page reloads.
			// Balances are refetched by the global MutationCache handler.
			const settled = attempts.settle(`buy:${itemId}`, e);
			const price = changedPrice(e);
			if (price !== null) {
				// Show the price of the refusal itself: a refetch could still
				// get the old one from the browser's 30 s copy.
				queryClient.setQueryData<ShopItemDetail>(
					["commerce", "item", itemId],
					(item) => item && withNewPrice(item, price)
				);
			} else if (settled) {
				invalidate().catch(() => undefined);
			}
			toastError(e);
		},
		onSuccess: async (res) => {
			const [bought] = res.items;
			if (loaded && bought && loaded.id === bought.id && !res.recipient) {
				// The item card turns over and shows the level this copy rolled (#852).
				const level = bought.level ?? null;
				const rolled = rolledLine(level, loaded.levelRange);
				itemReveal.reveal({
					action: (
						<EquipButton
							item={toEquipItem(loaded)}
							onEquip={equipDialog.equip}
							size="lg"
							variant="default"
						/>
					),
					item: {
						function: loaded.effect,
						image: loaded.image,
						level,
						levelRange: loaded.levelRange ?? null,
						name: loaded.name,
						quality: loaded.quality,
						type: loaded.type,
					},
					line: rolled
						? `${rolled} It is in your inventory.`
						: "It is in your inventory.",
					title: "Bought",
				});
			} else {
				toast.success(
					`Purchased ${bought?.quality ?? ""} ${plainText(bought?.name ?? "item")}`,
					{
						description: "It is now in your inventory.",
					}
				);
			}
			attempts.done(`buy:${itemId}`);
			onOpenChange(false);
			await invalidate();
		},
	});

	const credits = me?.balances.credits ?? 0;

	return (
		<>
			{itemReveal.layer}
			{equipDialog.layer}
			<Dialog onOpenChange={onOpenChange} open={Boolean(itemId)}>
				<DialogContent className="sm:max-w-lg">
					<SkeletonOf
						data={isPending ? null : loaded}
						label="Loading the item"
						sample={SAMPLE_ITEM_DETAIL}
					>
						{(item) => (
							<ItemBody
								actions={
									<ItemActions
										addPending={addToCart.isPending}
										affordable={credits >= item.salePrice}
										buyPending={buy.isPending}
										item={item}
										onAdd={() => addToCart.mutate(item.id)}
										onBuy={() => buy.mutate()}
										signedIn={Boolean(me)}
									/>
								}
								equip={
									<EquipButton
										className="w-full"
										item={toEquipItem(item)}
										onEquip={(picked) => {
											// One window at a time: Esc would close both.
											onOpenChange(false);
											equipDialog.equip(picked);
										}}
										size="default"
									/>
								}
								item={item}
								// Another rarity starts on its picture again.
								key={item.id}
								onSelect={onSelect}
							/>
						)}
					</SkeletonOf>
				</DialogContent>
			</Dialog>
		</>
	);
}

/**
 * The item: its picture, or its in-game preview (ItemPreview) while Preview
 * is on, then its text and actions. Preview shows only for items that get a
 * preview; Copy command only for items the server can preview in game.
 */
function ItemBody({
	item,
	actions,
	equip,
	onSelect,
}: {
	item: ShopItemDetail;
	actions: ReactNode;
	/** Equip, for an item the player owns. */
	equip: ReactNode;
	onSelect?: (itemId: string) => void;
}) {
	const preview = useItemPreview(fromMarketItem(item));
	const [previewing, setPreviewing] = useState(false);
	const shown = previewing && preview.kind !== "none";
	return (
		<div className="grid gap-4">
			<DialogHeader>
				<DialogTitle className="flex items-center gap-2">
					<ItemName name={item.name} />
					{item.sale > 0 ? (
						<Badge variant="destructive">
							{Math.round(item.sale * 100)}% OFF
						</Badge>
					) : null}
				</DialogTitle>
				<DialogDescription render={<div />}>
					<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
						<QualityTag quality={item.quality} />
						<span className="text-xs">{itemKindLabel(item)}</span>
						<MvmOnlyBadge item={item} />
						<OwnedCount className="text-xs" itemId={item.id} />
					</div>
				</DialogDescription>
			</DialogHeader>
			{shown ? (
				<LazyItemPreview item={preview.item} />
			) : (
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
			)}
			{equip}
			<Variants onSelect={onSelect} variants={item.variants} />
			{item.description ? (
				<p className="whitespace-pre-line text-muted-foreground text-sm">
					{item.description}
				</p>
			) : null}
			<SoundPackNote item={preview.item} />
			<PaintShopNote item={item} />
			<TypeExplanation text={item.typeExplanation} />
			{item.levelRange && item.levelRange.max > item.levelRange.min ? (
				<p className="text-muted-foreground text-xs">
					Each copy rolls its own level between {item.levelRange.min} and{" "}
					{item.levelRange.max} when you get it.
				</p>
			) : null}
			<DialogFooter className="flex-wrap gap-2 sm:justify-between">
				<div className="flex flex-wrap gap-2">
					<FavouriteButton itemId={item.id} withLabel />
					<Button
						nativeButton={false}
						render={
							<Link href={`/market/${item.legacyId ?? item.id}` as Route} />
						}
						size="sm"
						variant="outline"
					>
						<ArrowLeftRightIcon />
						Market
					</Button>
					{preview.kind === "none" ? null : (
						<PreviewToggle
							onToggle={() => setPreviewing((on) => !on)}
							open={shown}
						/>
					)}
					{item.previewable ? (
						<CopyCommandButton
							command={`/preview ${item.legacyId ?? item.id}`}
						/>
					) : null}
					<ShareToFeedButton
						name={item.name}
						target={{ place: "shop", ref: item.id }}
						variant="ghost"
					/>
				</div>
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:justify-end">
					<OldPrice item={item} />
					{actions}
				</div>
			</DialogFooter>
		</div>
	);
}

/** The price before today's discount; nothing without one. */
function OldPrice({ item }: { item: ShopItemDetail }) {
	return item.sale > 0 && item.purchasable ? (
		<s className="text-muted-foreground text-sm tabular-nums">
			<span className="sr-only">Was </span>
			<Credits cents={item.price} />
			<span className="sr-only"> credits</span>
		</s>
	) : null;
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
				{item.purchasable ? (
					<>
						{" "}
						·
						<CreditsIcon className="size-3.5" />
						<Credits cents={item.salePrice} />
						<span className="sr-only"> credits</span>
					</>
				) : null}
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
