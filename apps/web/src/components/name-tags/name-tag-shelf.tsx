"use client";

// For a player with no name tag (#1525): the Shop's name tags with their
// prices, right in the picker that asks for one.
import { formatFlairCredits } from "@hype/contracts/flair-catalog";
import { tagFromItem } from "@hype/contracts/name-tags";
import { Button } from "@hype/ui/components/button";
import { Skeleton } from "@hype/ui/components/skeleton";
import { useQuery } from "@tanstack/react-query";
import type { Route } from "next";
import Link from "next/link";

import {
	DEFAULT_SHOP_FILTERS,
	shopItemsQuery,
} from "@/components/commerce/shop-filters";
import type { Paged, ShopItem } from "@/components/commerce/types";
import { ChoiceTile } from "@/components/flair/look-tiles";
import { ItemImg } from "@/components/items/item-image";
import { fromMarketItem } from "@/components/items/preview/preview-from";
import { api } from "@/lib/api-client";

const CATEGORY = "Name Tag";
const SHOP_HREF = "/shop?category=Name%20Tag" as Route;
const SAMPLE_TILES = Array.from({ length: 6 }, (_, i) => `tile-${i}`);

/** The Shop's name tags, the cheapest first. */
function useTagsForSale() {
	return useQuery({
		queryFn: () =>
			api.get<Paged<ShopItem>>(
				"/api/commerce/shop/items",
				shopItemsQuery({
					...DEFAULT_SHOP_FILTERS,
					category: CATEGORY,
					order: "6",
				})
			),
		queryKey: ["commerce", "shop", "name-tags"],
	});
}

/** One name tag for sale: its picture, its words and its price. */
export function SaleTile({
	item,
	onOpen,
}: {
	item: ShopItem;
	onOpen: (itemId: string) => void;
}) {
	return (
		<ChoiceTile
			name={tagFromItem({ function: item.effect, name: item.name }).text}
			note={formatFlairCredits(item.salePrice)}
			onClick={() => onOpen(item.id)}
			quality={item.quality}
		>
			<ItemImg
				alt={item.name}
				color={item.effect}
				image={item.image}
				preview={fromMarketItem(item)}
				quality={item.quality}
			/>
		</ChoiceTile>
	);
}

/** `onOpen` gets the shop item pressed (useItemDialog). */
export function NameTagShelf({
	note,
	onOpen,
	title,
}: {
	note: string;
	onOpen: (itemId: string) => void;
	title: string;
}) {
	const sale = useTagsForSale();
	const items = sale.data?.items ?? [];
	return (
		<section
			aria-label="Name tags for sale"
			className="grid gap-2 rounded-lg bg-tint px-3 py-2.5"
		>
			<p className="text-sm">
				{title}
				<span className="block text-muted-foreground text-xs">{note}</span>
			</p>
			{sale.isError ? (
				<p className="text-destructive text-sm">
					The name tags for sale did not load.{" "}
					<button
						className="underline underline-offset-2"
						onClick={() => sale.refetch()}
						type="button"
					>
						Try again
					</button>
				</p>
			) : (
				<div className="flex max-h-[30vh] flex-wrap gap-2 overflow-y-auto p-1">
					{sale.isPending
						? SAMPLE_TILES.map((key) => (
								<Skeleton className="size-20" key={key} />
							))
						: items.map((item) => (
								<SaleTile item={item} key={item.id} onOpen={onOpen} />
							))}
				</div>
			)}
			<div className="flex flex-wrap gap-2">
				{sale.data && sale.data.total > items.length ? (
					<Button
						nativeButton={false}
						render={<Link href={SHOP_HREF} />}
						size="sm"
						variant="outline"
					>
						All name tags in the Shop
					</Button>
				) : null}
				<Button
					nativeButton={false}
					render={<Link href="/market" />}
					size="sm"
					variant="outline"
				>
					Browse the Market
				</Button>
			</div>
		</section>
	);
}
