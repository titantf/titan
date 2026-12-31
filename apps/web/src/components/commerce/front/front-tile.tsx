"use client";

import { plainText, shownName } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import type { ReactNode } from "react";
import { PictureLabel } from "@/components/core/picture-label";

import { QualityTag } from "@/components/items/item-image";
import { ItemName } from "@/components/items/item-name";
import { SoldThisWeek } from "@/components/items/item-numbers";
import { ItemPicture } from "@/components/items/item-picture";
import { ItemSoundChip } from "@/components/items/preview/item-sound";
import { NewMark } from "@/components/site/new-mark";
import { itemDescriptionLine } from "@/lib/item-description";
import { isSoundItemType } from "@/lib/item-sounds";

import { SaleRuleBadges } from "../sale-rules";
import type { ShopItem } from "../types";
import { DealCartButton } from "./deal-cart-button";
import { shopArt } from "./shop-art";
import { OffBadge, OwnedBadge, TilePrice } from "./tile-parts";

/** Trail pictures are full squares. */
export const artRounding = (type: string) =>
	type.includes("Trail") ? "rounded-xl" : undefined;

/** What a wide tile says under the name: the description, else the type. */
const about = (item: ShopItem) => {
	const line = itemDescriptionLine(item.description);
	return line && line !== "No description." ? line : item.type;
};

/**
 * One small or wide tile: the art on its colour, then name and price. The
 * whole tile opens the item. A `wide` one asks its own width (a container
 * query): over two columns the art stands left and the words fill the rest,
 * in the large deal's style with its button (#1632); in one column it is a
 * small tile like the others.
 */
export function FrontTile({
	item,
	onInspect,
	className,
	wide = false,
	creator,
	isNew = false,
	timeLeft,
	priority,
}: {
	item: ShopItem;
	onInspect: (itemId: string) => void;
	className?: string;
	/** It can be two columns wide on some screens. */
	wide?: boolean;
	/** Workshop items: who made it, in place of the quality. */
	creator?: string | null;
	/** It came since the player's last visit (#1559). */
	isNew?: boolean;
	/** Its sale has an end: how long it still runs (#312). */
	timeLeft?: ReactNode;
	/** In view when the page opens: its picture is asked for early (#1459). */
	priority?: boolean;
}) {
	const name = plainText(item.name);
	const open = () => onInspect(item.id);
	return (
		<article
			className={cn(
				"shop-tile relative flex min-w-0 flex-col overflow-hidden rounded-xl bg-card",
				wide && "@container",
				className
			)}
		>
			<div
				className={cn("flex min-w-0 flex-1 flex-col", wide && "@xs:flex-row")}
			>
				<div
					className={cn(
						"shop-art relative h-36 shrink-0",
						wide && "@xs:h-auto @xs:w-[45%]"
					)}
					{...shopArt(item.quality)}
				>
					<button
						className="flex size-full items-center justify-center p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
						onClick={open}
						tabIndex={-1}
						type="button"
					>
						<PictureLabel label={`Open ${name}`}>
							<ItemPicture
								className={cn(
									"max-h-32",
									wide && "@xs:max-h-52",
									artRounding(item.type)
								)}
								item={item}
								priority={priority}
								size={wide ? 208 : 128}
							/>
						</PictureLabel>
					</button>
					<OffBadge sale={item.sale} />
					<OwnedBadge itemId={item.id} />
					{isSoundItemType(item.type) ? (
						<ItemSoundChip
							className="absolute right-2 bottom-2"
							item={{ function: item.effect, itemId: item.id, type: item.type }}
							name={name}
						/>
					) : null}
				</div>
				<div className="flex min-w-0 flex-1 flex-col">
					<button
						className={cn(
							"flex min-w-0 flex-1 flex-col items-start gap-1 p-2.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
							wide && "@xs:gap-1.5 @xs:p-3"
						)}
						onClick={open}
						type="button"
					>
						{isNew ? <NewMark /> : null}
						<ItemName
							className={cn(
								"font-medium text-sm",
								wide &&
									"@xs:font-display @xs:font-extrabold @md:text-3xl @sm:text-2xl @xs:text-xl @xs:uppercase @xs:leading-none"
							)}
							name={shownName(item)}
						/>
						{creator ? (
							<span className="line-clamp-1 text-muted-foreground text-xs">
								by {creator}
							</span>
						) : (
							<QualityTag
								className={cn(wide && "@xs:text-sm")}
								quality={item.quality}
							/>
						)}
						<SaleRuleBadges rules={item.saleRules} small />
						{timeLeft ? (
							<span className="text-muted-foreground text-xs">{timeLeft}</span>
						) : null}
						<SoldThisWeek sold={item.soldThisWeek} />
						{wide ? (
							<span className="@xs:line-clamp-2 hidden text-muted-foreground text-sm">
								{about(item)}
							</span>
						) : null}
						<span className="mt-auto pt-1">
							<TilePrice className={cn(wide && "@xs:text-3xl")} item={item} />
						</span>
					</button>
					{wide ? (
						<div className="@xs:flex hidden flex-col px-3 pb-3">
							<DealCartButton itemId={item.id} rules={item.saleRules} />
						</div>
					) : null}
				</div>
			</div>
		</article>
	);
}
