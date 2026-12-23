"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Button } from "@hype/ui/components/button";
import { cn } from "@hype/ui/lib/utils";
import { PlayIcon, ShoppingBasketIcon, SquareIcon } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useAddToCart } from "@/components/commerce/hooks";
import { ItemImg, itemFrame, QualityTag } from "@/components/items/item-image";
import { ItemName } from "@/components/items/item-name";
import { LazyItemPreview } from "@/components/items/preview/lazy-item-preview";
import { fromMarketItem } from "@/components/items/preview/preview-from";
import { useItemPreview } from "@/components/items/preview/use-item-preview";
import { useMe } from "@/hooks/use-me";
import { steamSignInUrl } from "@/lib/steam-sign-in";

import type { ShopItem } from "../types";
import { artRounding } from "./front-tile";
import { OffBadge, OwnedBadge, TilePrice } from "./tile-parts";

const HOVER_DELAY_MS = 250;

/**
 * The large tile's art: the picture, or the item's preview after a short
 * hover or from the Preview chip. Nothing of the preview loads before that.
 */
function HeroArt({ item, onOpen }: { item: ShopItem; onOpen: () => void }) {
	const preview = useItemPreview(fromMarketItem(item));
	const [playing, setPlaying] = useState(false);
	const timer = useRef<number | undefined>(undefined);
	const name = plainText(item.name);
	const can = preview.kind !== "none";
	const shown = can && playing;
	const stop = () => window.clearTimeout(timer.current);
	useEffect(() => () => window.clearTimeout(timer.current), []);
	return (
		<div
			className="shop-art relative flex min-h-56 flex-1 items-center justify-center overflow-hidden"
			onPointerEnter={(e) => {
				const still = window.matchMedia("(prefers-reduced-motion: reduce)");
				if (can && e.pointerType === "mouse" && !still.matches) {
					timer.current = window.setTimeout(
						() => setPlaying(true),
						HOVER_DELAY_MS
					);
				}
			}}
			onPointerLeave={(e) => {
				stop();
				if (e.pointerType === "mouse") {
					setPlaying(false);
				}
			}}
			{...itemFrame(item.quality)}
		>
			<span aria-hidden className="shop-rays" />
			{shown ? (
				<div className="relative w-full p-3">
					<LazyItemPreview compact item={preview.item} />
				</div>
			) : (
				<button
					aria-label={`Open ${name}`}
					className="relative flex size-full items-center justify-center p-6 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
					onClick={onOpen}
					tabIndex={-1}
					type="button"
				>
					<ItemImg
						alt={name}
						className={cn("max-h-64", artRounding(item.type))}
						effect={{ fn: item.effect, type: item.type }}
						image={item.image}
						preview={false}
						priority
						quality={item.quality}
						size={256}
					/>
				</button>
			)}
			<OffBadge sale={item.sale} />
			<OwnedBadge itemId={item.id} />
			{can ? (
				<Button
					className="absolute right-2 bottom-2 z-10 max-md:h-11"
					onClick={() => {
						stop();
						setPlaying((on) => !on);
					}}
					size="sm"
					variant="secondary"
				>
					{shown ? <SquareIcon /> : <PlayIcon />}
					{shown ? "Close preview" : "Preview"}
				</Button>
			) : null}
		</div>
	);
}

/** The large tile's "Add to cart"; signed out it signs in first. */
function HeroCartButton({ itemId }: { itemId: string }) {
	const { data: me } = useMe();
	const addToCart = useAddToCart();
	if (!me) {
		return (
			<Button
				className="max-md:h-11"
				nativeButton={false}
				render={<a href={steamSignInUrl("/shop")} />}
				variant="outline"
			>
				Sign in to buy
			</Button>
		);
	}
	return (
		<Button
			className="max-md:h-11"
			disabled={addToCart.isPending}
			onClick={() => addToCart.mutate(itemId)}
		>
			<ShoppingBasketIcon />
			Add to cart
		</Button>
	);
}

/** The large deal. */
export function HeroTile({
	item,
	onInspect,
	className,
}: {
	item: ShopItem;
	onInspect: (itemId: string) => void;
	className?: string;
}) {
	const open = () => onInspect(item.id);
	return (
		<article
			className={cn(
				"shop-tile relative flex min-h-[372px] min-w-0 flex-col overflow-hidden rounded-xl bg-card",
				className
			)}
		>
			<HeroArt item={item} onOpen={open} />
			<div className="flex flex-wrap items-end justify-between gap-3 p-3">
				<button
					className="flex min-w-0 flex-col items-start gap-1.5 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
					onClick={open}
					type="button"
				>
					<ItemName
						className="font-display font-extrabold text-3xl uppercase leading-none"
						lines={2}
						name={item.name}
					/>
					<QualityTag quality={item.quality} />
					<TilePrice className="text-[34px]" item={item} />
				</button>
				<HeroCartButton itemId={item.id} />
			</div>
		</article>
	);
}
