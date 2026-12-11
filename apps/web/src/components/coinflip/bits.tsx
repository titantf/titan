"use client";

import { plainText } from "@hype/contracts/colour-codes";
import {
	Avatar,
	AvatarFallback,
	AvatarImage,
} from "@hype/ui/components/avatar";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { ItemImg } from "@/components/items/item-image";
import { ColouredText } from "@/components/name-tags/coloured-text";
import { Highlight } from "@/components/site/highlight";
import { smallAvatar } from "@/lib/avatar";
import { formatCredits } from "@/lib/format";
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
		<Link
			className={cn("truncate font-medium hover:underline", className)}
			href={`/u/${player.steamId}` as Route}
			prefetch={false}
			style={nameColorStyle(player.nameColor)}
		>
			<Highlight text={player.name || "Unknown player"} words={words} />
		</Link>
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

/** Item thumbnail with a tooltip (quality, name, description, price). */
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
				"bg-muted/40 relative flex shrink-0 items-center justify-center overflow-hidden rounded-md border",
				box,
				onClick && "hover:bg-tint-strong cursor-pointer",
				selected && "border-foreground ring-foreground ring-1"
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
				<span className="bg-background/85 absolute inset-x-0 bottom-0 text-center font-mono text-[10px] tabular-nums">
					{formatCredits(item.price)}
				</span>
			) : null}
		</span>
	);
	return (
		<Tooltip>
			<TooltipTrigger
				render={
					onClick ? (
						<button aria-pressed={selected} onClick={onClick} type="button" />
					) : (
						<span />
					)
				}
			>
				{tile}
			</TooltipTrigger>
			<TooltipContent className="max-w-60">
				<div className="space-y-0.5">
					<p className="font-medium">
						{item.quality} <ColouredText text={item.name} />
					</p>
					{item.description ? (
						<p className="text-xs opacity-80">{item.description}</p>
					) : null}
					<p className="font-mono text-xs">{formatCredits(item.price)}</p>
				</div>
			</TooltipContent>
		</Tooltip>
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
				<span className="text-muted-foreground px-1 font-mono text-xs">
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
		<span className={cn("font-mono text-xs break-all", className)}>
			{children}
		</span>
	);
}
