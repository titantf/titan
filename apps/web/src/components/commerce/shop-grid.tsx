"use client";

import { Button } from "@hype/ui/components/button";
import {
	Empty,
	EmptyDescription,
	EmptyHeader,
	EmptyTitle,
} from "@hype/ui/components/empty";
import { cn } from "@hype/ui/lib/utils";
import { ShoppingCartIcon } from "lucide-react";
import Link from "next/link";
import {
	EquipButton,
	type EquipItem,
	useEquipDialog,
} from "@/components/inventory/equip-button";
import { QueryView } from "@/components/site/query-state";
import { SignInLink } from "@/components/site/sign-in-link";
import { useMe } from "@/hooks/use-me";
import { SAMPLE_SHOP_ITEMS } from "./commerce-sample";
import { toEquipItem } from "./equip-item";
import { FavouriteButton } from "./favourites";
import { useAddToCart, useCart } from "./hooks";
import { ItemCard } from "./item-card";
import { ITEM_TILES } from "./item-tiles";
import { ShopPrice } from "./shop-price";
import type { ShopItem } from "./types";
import { useSaleBlock } from "./use-sale-block";

/**
 * Tiles whose art loads first (eager, high priority, preloaded): the phone's
 * first row and the likely LCP. The rest of the grid loads lazily: six
 * preloaded pictures held the phone's first paint back by seconds.
 */
const FIRST_ROW = 2;

/** What the empty grid says. */
function emptyText(favouritesOnly: boolean, siteMatches: boolean) {
	if (favouritesOnly) {
		return "Tap the heart on any shop item to keep it here.";
	}
	return siteMatches
		? "No other shop item matches your search."
		: "No items found of this item type.";
}

/** A tile's buttons: Equip on an item you own, and add to the cart. */
export function TileFooter({
	item,
	onEquip,
}: {
	item: ShopItem;
	onEquip: (item: EquipItem) => void;
}) {
	const { data: me } = useMe();
	const addToCart = useAddToCart();
	const block = useSaleBlock(item.saleRules);
	if (!me) {
		return (
			<Button
				className="w-full px-1"
				nativeButton={false}
				render={<SignInLink callbackURL="/shop" />}
				size="sm"
				variant="outline"
			>
				Sign in ·
				<ShopPrice amount={item.salePrice} currency={item.currency} />
			</Button>
		);
	}
	return (
		<div className="grid gap-1.5">
			<EquipButton
				className="w-full"
				item={toEquipItem(item)}
				onEquip={onEquip}
			/>
			<Button
				busy={addToCart.isPending}
				className="w-full"
				disabled={
					block !== null ||
					me.balances[item.currency ?? "credits"] < item.salePrice
				}
				onClick={() => addToCart.mutate({ itemId: item.id })}
				size="sm"
				variant="secondary"
			>
				<ShoppingCartIcon />
				<ShopPrice amount={item.salePrice} currency={item.currency} />
			</Button>
		</div>
	);
}

/** The catalogue grid (or the favourites), with its loading and empty states. */
export function ShopGrid({
	state,
	favouritesOnly,
	siteMatches,
	faded,
	below,
	newIds,
	onInspect,
}: {
	state: {
		data: ShopItem[] | undefined;
		error: unknown;
		loading: boolean;
		retry: () => void;
	};
	favouritesOnly: boolean;
	/** Site look items matched the search above the grid. */
	siteMatches: boolean;
	/** The previous page shows while the next one loads. */
	faded: boolean;
	/** Under the front page's shelves: no picture loads ahead of theirs. */
	below: boolean;
	/** Items that came since the player's last visit (#1559). */
	newIds: ReadonlySet<string>;
	onInspect: (itemId: string) => void;
}) {
	const equipDialog = useEquipDialog();
	return (
		<QueryView
			data={state.data}
			empty={
				<Empty className="border border-dashed">
					<EmptyHeader>
						<EmptyTitle>
							{favouritesOnly ? "No favourites yet" : "No items found"}
						</EmptyTitle>
						<EmptyDescription>
							{emptyText(favouritesOnly, siteMatches)}
						</EmptyDescription>
					</EmptyHeader>
				</Empty>
			}
			error={state.error}
			errorTitle="Couldn't load the shop"
			isEmpty={(shown) => shown.length === 0}
			label="Loading the shop"
			loading={state.loading}
			onRetry={state.retry}
			sample={SAMPLE_SHOP_ITEMS}
		>
			{(shown) => (
				<div
					className={cn(ITEM_TILES, faded && "opacity-60")}
					data-long-list="cards"
				>
					{equipDialog.layer}
					{shown.map((item, index) => (
						<ItemCard
							corner={
								<FavouriteButton
									className="bg-background/70 backdrop-blur-sm"
									itemId={item.id}
								/>
							}
							footer={<TileFooter item={item} onEquip={equipDialog.equip} />}
							isNew={newIds.has(item.id)}
							item={item}
							key={item.id}
							onInspect={() => onInspect(item.id)}
							priority={!below && index < FIRST_ROW}
						/>
					))}
				</div>
			)}
		</QueryView>
	);
}

/** The header's Cart button, signed in. */
export function CartButton() {
	const { data: me } = useMe();
	const { data: cart } = useCart();
	if (!me) {
		return null;
	}
	return (
		<Button
			nativeButton={false}
			render={<Link href="/cart" />}
			variant="outline"
		>
			<ShoppingCartIcon />
			Cart ({cart?.count ?? 0})
		</Button>
	);
}
