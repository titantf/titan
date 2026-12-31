"use client";

// The card of one shop item: its picture or preview, its text, its other
// rarities, its price and its buttons. Shown in the shop's window
// (item-dialog.tsx) and inside a picker's own window (item-view.tsx).
import { plainText, shownName } from "@hype/contracts/colour-codes";
import { MAX_BUY_AMOUNT } from "@hype/contracts/commerce";
import { CONSUMABLE_TYPE } from "@hype/contracts/consumable-kinds";
import { findFlairItem } from "@hype/contracts/flair-catalog";
import { siteItemOfLegacyId } from "@hype/contracts/site-items";
import { siteThemeOfItem } from "@hype/contracts/site-themes";
import {
	BULK_DISCOUNTS,
	type PurchaseQuantity,
} from "@hype/game-contract/domains/store/consumables";
import { Button } from "@hype/ui/components/button";
import {
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
} from "@hype/ui/components/dialog";
import { cn } from "@hype/ui/lib/utils";
import {
	ArrowLeftRightIcon,
	ShoppingBasketIcon,
	ShoppingCartIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";

import { AmountControl } from "@/components/core/amount-control";
import { Credits } from "@/components/core/num";
import { TryThemeButton } from "@/components/flair/try-theme-button";
import { ItemTagShopNote } from "@/components/item-tags/item-tag-shop-note";
import { FailChanceBadge, UseNotes } from "@/components/items/fail-chance";
import { ItemName } from "@/components/items/item-name";
import { ItemNumberLines } from "@/components/items/item-numbers";
import { ItemTile } from "@/components/items/item-tile";
import { itemKindLabel } from "@/components/items/item-type-info";
import { MvmOnlyBadge } from "@/components/items/mvm-only";
import { WindowItemPreview } from "@/components/items/preview/lazy-item-preview";
import {
	CopyCommandButton,
	PreviewToggle,
} from "@/components/items/preview/preview-actions";
import { previewDescription } from "@/components/items/preview/preview-data";
import { shownItem } from "@/components/items/preview/preview-from";
import { SoundPackNote } from "@/components/items/preview/sound-pack-note";
import { useItemPreview } from "@/components/items/preview/use-item-preview";
import { ShareToFeedButton } from "@/components/items/share/share-to-feed";
import { PaintShopNote } from "@/components/paint/paint-shop-note";
import { EggOddsNote } from "@/components/pets/egg-odds-note";
import { SignInLink } from "@/components/site/sign-in-link";
import { useIsSample } from "@/components/site/skullet";
import { TrySiteThemeButton } from "@/components/site-themes/try-site-theme-button";
import { StrangeShopNote } from "@/components/strange/strange-shop-note";
import { TitleSizeShopNote } from "@/components/title-size/title-size-shop-note";
import { WishButton } from "@/components/wishlist/wish-button";
import { mostAffordable } from "@/lib/amount";

import { PartOfBundles } from "./bundles/part-of-bundles";
import { SaleMark } from "./front/tile-parts";
import { QualityTag } from "./item-visuals";
import { OwnedCount } from "./owned-count";
import { SaleRuleBadges } from "./sale-rules";
import { PictureOrBlock } from "./sample-art";
import { shopItemHref } from "./shop-filters";
import { ShopPrice } from "./shop-price";
import { GetCurrencyButton, MissingNote } from "./swap/get-currency-button";
import type { ShopItemDetail, ShopVariant } from "./types";
import type { ItemPurchase } from "./use-item-purchase";
import { SALE_BLOCK_TEXT, useSaleBlock } from "./use-sale-block";

const percentOff = (quantity: PurchaseQuantity) =>
	Math.round(BULK_DISCOUNTS[quantity] * 100);

/** Buying several at once is cheaper in the game's own shop only (#2221). */
const GameBulkNote = () => (
	<p className="w-full text-muted-foreground text-xs">
		In the game's shop, 5 at once cost {percentOff(5)}% less and 10 at once{" "}
		{percentOff(10)}% less.
	</p>
);

/** The profile theme an item is, by its Flair id; null for any other item. */
function themeOf({ legacyId }: ShopItemDetail): string | null {
	const ref = siteItemOfLegacyId(legacyId);
	return ref?.source === "flair" && findFlairItem(ref.id)?.kind === "theme"
		? ref.id
		: null;
}

/** The item's name, its discount, and what kind of item it is. */
function ItemHeading({
	as,
	item,
}: {
	as: "text" | "title";
	item: ShopItemDetail;
}) {
	// The window is named after its title: not after the sample's name.
	const sample = useIsSample();
	const name = (
		<>
			<ItemName name={sample ? "Loading the item" : shownName(item)} />
			<SaleMark sale={item.sale} />
		</>
	);
	const facts = (
		<div className="flex flex-wrap items-center gap-x-3 gap-y-1">
			<QualityTag quality={item.quality} />
			<span className="text-xs">{itemKindLabel(item)}</span>
			<MvmOnlyBadge item={item} />
			<FailChanceBadge item={item} />
			<SaleRuleBadges rules={item.saleRules} />
			<OwnedCount className="text-xs" itemId={item.id} />
		</div>
	);
	if (as === "text") {
		return (
			<div className="flex flex-col gap-2">
				<h3 className="flex items-center gap-2 font-medium text-base leading-none">
					{name}
				</h3>
				<div className="text-muted-foreground text-sm">{facts}</div>
			</div>
		);
	}
	return (
		<DialogHeader>
			<DialogTitle className="flex items-center gap-2 md:pr-8">
				{name}
			</DialogTitle>
			<DialogDescription render={<div />}>{facts}</DialogDescription>
		</DialogHeader>
	);
}

/**
 * The item: its picture, or its in-game preview (ItemPreview) while Preview
 * is on, then its text and actions. Preview shows only for items that get a
 * preview; Copy command only for items the server can preview in game.
 */
export function ItemBody({
	item,
	buying,
	equip,
	heading = "title",
	onSelect,
	share = true,
}: {
	item: ShopItemDetail;
	/** Its price, Buy now and Add to cart (useItemPurchase). */
	buying: ItemPurchase;
	/** Equip, for an item the player owns. */
	equip?: ReactNode;
	/** "text" where the window keeps a title of its own (the phone's sheet). */
	heading?: "text" | "title";
	onSelect?: (itemId: string) => void;
	/** Off inside a picker: sharing opens a window, and there is only one. */
	share?: boolean;
}) {
	const preview = useItemPreview(shownItem(item));
	const [previewing, setPreviewing] = useState(false);
	const description = previewDescription(preview.item);
	const shown = previewing && preview.kind !== "none";
	const theme = themeOf(item);
	const block = useSaleBlock(item.saleRules);
	const mostCopies = Math.min(
		MAX_BUY_AMOUNT,
		item.saleRules?.left ?? MAX_BUY_AMOUNT
	);
	const siteTheme = siteThemeOfItem(siteItemOfLegacyId(item.legacyId)?.id);
	return (
		<div className="grid gap-4">
			<ItemHeading as={heading} item={item} />
			{shown ? (
				<WindowItemPreview item={preview.item} />
			) : (
				<PictureOrBlock className="mx-auto aspect-square w-48 rounded-md">
					<ItemTile
						className="mx-auto"
						item={item}
						// The dialog already shows this item in full: no preview card.
						preview={false}
						size={192}
						sizes="192px"
						tooltip={false}
						turning
					/>
				</PictureOrBlock>
			)}
			{theme ? (
				<TryThemeButton
					className="w-full"
					label="Try the whole set on my profile"
					theme={theme}
				/>
			) : null}
			{siteTheme ? (
				<TrySiteThemeButton className="w-full" theme={siteTheme} />
			) : null}
			{equip}
			<Variants onSelect={onSelect} variants={item.variants} />
			<PartOfBundles bundles={item.bundles} />
			{description ? (
				<p className="whitespace-pre-line text-muted-foreground text-sm">
					{description}
				</p>
			) : null}
			<SoundPackNote item={preview.item} />
			<PaintShopNote item={item} />
			<TitleSizeShopNote type={item.type} />
			<ItemTagShopNote type={item.type} />
			<StrangeShopNote type={item.type} />
			<EggOddsNote fn={item.effect} type={item.type} />
			<UseNotes item={item} />
			{item.levelRange && item.levelRange.max > item.levelRange.min ? (
				<p className="text-muted-foreground text-xs">
					Each copy rolls its own level between {item.levelRange.min} and{" "}
					{item.levelRange.max} when you get it.
				</p>
			) : null}
			{item.numbers ? (
				<ItemNumberLines
					className="text-muted-foreground text-xs"
					numbers={item.numbers}
				/>
			) : null}
			{buying.signedIn && item.purchasable && block === null ? (
				<div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
					<p className="font-medium text-sm">How many</p>
					<AmountControl
						className="max-sm:w-full sm:w-64"
						disabled={buying.buyPending || buying.addPending}
						label={`How many of ${plainText(item.name)}`}
						limit={mostCopies}
						most={mostAffordable(buying.balance, item.salePrice, mostCopies)}
						onChange={buying.setAmount}
						value={buying.amount}
					/>
					{item.type === CONSUMABLE_TYPE && !item.currency ? (
						<GameBulkNote />
					) : null}
				</div>
			) : null}
			<DialogFooter className="flex-wrap gap-2 sm:justify-between">
				<div className="flex flex-wrap gap-2">
					<WishButton itemId={item.id} withLabel />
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
					{share ? (
						<ShareToFeedButton
							name={item.name}
							target={{ place: "shop", ref: item.id }}
							variant="ghost"
						/>
					) : null}
				</div>
				<div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:justify-end">
					<OldPrice amount={buying.amount} item={item} />
					<ItemActions
						addPending={buying.addPending}
						amount={buying.amount}
						buyPending={buying.buyPending}
						item={item}
						missing={item.salePrice * buying.amount - buying.balance}
						onAdd={buying.onAdd}
						onBuy={buying.onBuy}
						signedIn={buying.signedIn}
					/>
				</div>
			</DialogFooter>
		</div>
	);
}

/** The price before today's discount; nothing without one. */
function OldPrice({ amount, item }: { amount: number; item: ShopItemDetail }) {
	return item.sale > 0 && item.purchasable ? (
		<s className="text-muted-foreground text-sm tabular-nums">
			<span className="sr-only">Was </span>
			<Credits cents={item.price * amount} />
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
						<ShopPrice amount={v.salePrice} currency={v.currency} />
					</button>
				))}
			</div>
		</div>
	);
}

function ItemActions({
	item,
	signedIn,
	missing,
	amount,
	onBuy,
	onAdd,
	buyPending,
	addPending,
}: {
	item: ShopItemDetail;
	signedIn: boolean;
	/** What the player is short of, in the item's currency; 0 or less: enough. */
	missing: number;
	amount: number;
	onBuy: () => void;
	onAdd: () => void;
	buyPending: boolean;
	addPending: boolean;
}) {
	const block = useSaleBlock(item.saleRules);
	// The window opens over other pages too: a bundle, the seasonal items.
	const pathname = usePathname() || "/shop";
	if (!signedIn) {
		return (
			<Button
				nativeButton={false}
				render={<SignInLink callbackURL={pathname} />}
				size="sm"
			>
				Sign in to buy
				{item.purchasable ? (
					<>
						{" "}
						·
						<ShopPrice amount={item.salePrice} currency={item.currency} />
					</>
				) : null}
			</Button>
		);
	}
	// Outside its sale dates the button says so (#312).
	const offSale = block === "ended" || block === "notYet";
	if (!(item.purchasable || offSale)) {
		return (
			<Button disabled size="sm" variant="outline">
				This item is not purchasable
			</Button>
		);
	}
	if (block === "plus") {
		return (
			<Button nativeButton={false} render={<Link href="/plus" />} size="sm">
				Get Titan+ to buy
			</Button>
		);
	}
	if (block) {
		return (
			<Button disabled size="sm" variant="outline">
				{SALE_BLOCK_TEXT[block]}
			</Button>
		);
	}
	const { currency = "credits" } = item;
	const price = item.salePrice * amount;
	return (
		<div className="flex flex-wrap items-center gap-2">
			{missing > 0 ? (
				<MissingNote amount={missing} currency={currency} price={price} />
			) : null}
			<Button
				aria-label={amount > 1 ? `Add ${amount} to cart` : "Add to cart"}
				busy={addPending}
				onClick={onAdd}
				size="sm"
				variant="outline"
			>
				<ShoppingBasketIcon />
			</Button>
			{missing > 0 ? (
				<GetCurrencyButton
					amount={missing}
					back={shopItemHref(item)}
					currency={currency}
					keep={{ choices: { amount }, place: `item:${item.id}` }}
					size="sm"
				/>
			) : (
				<Button busy={buyPending} onClick={onBuy} size="sm">
					<ShoppingCartIcon />
					{amount > 1 ? `Buy ${amount} now` : "Buy now"} ·
					<ShopPrice amount={price} currency={currency} />
				</Button>
			)}
		</div>
	);
}
