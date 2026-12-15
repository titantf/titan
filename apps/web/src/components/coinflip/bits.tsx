"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { Credits } from "@/components/core/num";
import { ItemImg } from "@/components/items/item-image";
import { ItemHover } from "@/components/items/preview/item-hover";
import { Highlight } from "@/components/site/highlight";
import { PlayerLink } from "@/components/social/profile-hover";
import { smallAvatar } from "@/lib/avatar";
import { nameColorStyle, SIDE_DOT, SIDE_LABEL } from "./lib";
import type { ItemView, PlayerCard, Side } from "./types";

/**
 * The red/blue side marker. Not colour-only: it is an image named after the
 * side ("Red side"), or hidden from assistive tech when `decorative` (the
 * surrounding text already names the side).
 */
export function SideDot({
	side,
	className,
	title,
	decorative = false,
}: {
	side: Side;
	className?: string;
	title?: string;
	decorative?: boolean;
}) {
	const label = title ?? `${SIDE_LABEL[side]} side`;
	return (
		<span
			className={cn(
				"inline-block size-2.5 shrink-0 rounded-full",
				SIDE_DOT[side],
				className
			)}
			title={label}
			{...(decorative
				? { "aria-hidden": true }
				: { "aria-label": label, role: "img" })}
		/>
	);
}

export function PlayerAvatar({
	player,
	size = "default",
}: {
	player: PlayerCard | null;
	size?: "sm" | "default" | "lg";
}) {
	const sizeClass = { default: "size-8", lg: "size-16", sm: "size-6" }[size];
	return (
		<Avatar className={sizeClass}>
			{player?.avatar ? (
				<AvatarImage
					alt=""
					src={size === "lg" ? player.avatar : smallAvatar(player.avatar)}
				/>
			) : null}
			{player ? (
				<ClassAvatarFallback seed={player.name} />
			) : (
				<AvatarFallback className="text-[10px]">?</AvatarFallback>
			)}
		</Avatar>
	);
}

export function PlayerName({
	player,
	className,
	words = [],
}: {
	player: PlayerCard | null;
	className?: string;
	/** Searched words to mark in the name. */
	words?: readonly string[];
}) {
	if (!player) {
		return <span className={cn("text-muted-foreground", className)}>—</span>;
	}
	return (
		<PlayerLink
			className={cn("truncate font-medium hover:underline", className)}
			steamId={player.steamId}
			style={nameColorStyle(player.nameColor)}
		>
			<Highlight text={player.name || "Unknown player"} words={words} />
		</PlayerLink>
	);
}

export function PlayerChip({
	player,
	size = "sm",
	words,
}: {
	player: PlayerCard | null;
	size?: "sm" | "default";
	/** Searched words to mark in the name. */
	words?: readonly string[];
}) {
	return (
		<span className="inline-flex min-w-0 items-center gap-2">
			<PlayerAvatar player={player} size={size} />
			<PlayerName player={player} words={words} />
		</span>
	);
}

/** Item thumbnail that opens the item preview card (with its price). */
export function ItemTile({
	item,
	selected,
	onClick,
	size = "sm",
	showPrice = false,
}: {
	item: ItemView;
	selected?: boolean;
	onClick?: () => void;
	size?: "sm" | "md";
	showPrice?: boolean;
}) {
	const box = size === "md" ? "size-16" : "size-9";
	const tile = (
		<span
			className={cn(
				"relative flex shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted/40",
				box,
				onClick && "cursor-pointer hover:bg-tint-strong",
				selected && "border-foreground ring-1 ring-foreground"
			)}
		>
			<ItemImg
				alt={plainText(item.name)}
				className="p-0.5"
				image={item.image}
				quality={item.quality}
				size={64}
			/>
			{showPrice ? (
				<span className="absolute inset-x-0 bottom-0 bg-background/85 text-center font-mono text-[10px] tabular-nums">
					<Credits cents={item.price} />
				</span>
			) : null}
		</span>
	);
	// `item.id` is the staked copy, not the item definition, so the preview
	// card shows the fields the game sends (no catalog lookup).
	return (
		<ItemHover
			item={{
				description: item.description,
				extra: (
					<p className="tabular-nums">
						<Credits cents={item.price} />
					</p>
				),
				image: item.image,
				name: item.name,
				quality: item.quality,
			}}
			label={`${item.quality} ${plainText(item.name)}`}
			render={
				onClick ? (
					<button aria-pressed={selected} onClick={onClick} type="button">
						{tile}
					</button>
				) : (
					<span>{tile}</span>
				)
			}
		/>
	);
}

export function ItemStrip({
	items,
	max = 12,
}: {
	items: ItemView[];
	max?: number;
}) {
	const shown = items.slice(0, max);
	const rest = items.length - shown.length;
	return (
		<div className="flex flex-wrap items-center gap-1">
			{shown.map((item) => (
				<ItemTile item={item} key={item.id} />
			))}
			{rest > 0 ? (
				<span className="px-1 font-mono text-muted-foreground text-xs">
					+{rest}
				</span>
			) : null}
		</div>
	);
}

export function Mono({
	children,
	className,
}: {
	children: React.ReactNode;
	className?: string;
}) {
	return (
		<span className={cn("break-all font-mono text-xs", className)}>
			{children}
		</span>
	);
}
