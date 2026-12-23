"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import { cloneElement, type ReactElement, type ReactNode } from "react";

import { ItemImg, itemFrame } from "@/components/items/item-image";
import { ItemHover } from "@/components/items/preview/item-hover";
import { fromMarketItem } from "@/components/items/preview/preview-from";
import { UnusualMark } from "@/components/items/unusual-mark";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { PlayerLink } from "@/components/social/profile-hover";
import type { MarketItem, MarketUser } from "./types";

export function ItemImage({
	item,
	className,
	priority,
	preview = true,
}: {
	item: MarketItem | null;
	className?: string;
	/** First-row tile: eager, high-priority image (see ItemImg). */
	priority?: boolean;
	/**
	 * Open the item preview card from the picture (off inside an ItemTooltip
	 * on its own, which opens the card itself).
	 */
	preview?: boolean;
}) {
	return (
		<div
			className={cn(
				"item-frame relative flex aspect-square items-center justify-center overflow-hidden",
				className
			)}
			{...itemFrame(item?.quality)}
		>
			<ItemImg
				alt={plainText(item?.name ?? "Item")}
				className="p-1"
				effect={item ? { fn: item.effect, type: item.type } : undefined}
				image={item?.image}
				preview={preview && item ? fromMarketItem(item) : false}
				priority={priority}
				quality={item?.quality}
			/>
			{item?.unusual ? (
				<UnusualMark
					className="absolute top-0.5 left-0.5"
					unusual={item.unusual}
				/>
			) : null}
		</div>
	);
}

/**
 * Item thumbnail with the item preview card (TF2 style: name, quality, type,
 * description, sound or chat preview; components/items/preview). Pass the
 * interactive element as `trigger` (e.g. a picker `<button>`) so the card
 * also opens on keyboard focus. `extra` goes under the item's own lines.
 */
export function ItemTooltip({
	item,
	children,
	extra,
	trigger,
}: {
	item: MarketItem | null;
	children: ReactNode;
	extra?: ReactNode;
	trigger?: ReactElement;
}) {
	const element = trigger ? (
		cloneElement(trigger, undefined, children)
	) : (
		<div>{children}</div>
	);
	if (!item) {
		return element;
	}
	return (
		<ItemHover item={{ ...fromMarketItem(item), extra }} render={element} />
	);
}

export function MiniItem({
	item,
	className,
}: {
	item: MarketItem | null;
	className?: string;
}) {
	return (
		<ItemTooltip item={item}>
			<ItemImage className={cn("size-10", className)} item={item} />
		</ItemTooltip>
	);
}

export function avatarSrc(avatar: string | undefined): string | undefined {
	if (!avatar) {
		return;
	}
	return avatar.startsWith("http") || avatar.startsWith("/")
		? avatar
		: undefined;
}

export function UserChip({
	user,
	size = "sm",
	className,
}: {
	user: MarketUser;
	size?: "sm" | "default";
	className?: string;
}) {
	const chip = cn("inline-flex min-w-0 items-center gap-1.5", className);
	const face = (
		<>
			<PlayerPicture
				className={size === "sm" ? "size-5" : "size-8"}
				player={{ ...user, avatar: avatarSrc(user.avatar) }}
			/>
			<span className="truncate">{user.name}</span>
			<PlayerLevel
				marks={size === "sm" ? "icon" : true}
				steamId={user.steamId}
			/>
		</>
	);
	return user.steamId ? (
		<PlayerLink className={cn(chip, "hover:underline")} steamId={user.steamId}>
			{face}
		</PlayerLink>
	) : (
		<span className={chip}>{face}</span>
	);
}
