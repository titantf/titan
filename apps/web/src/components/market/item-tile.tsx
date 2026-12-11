"use client";

import { plainText } from "@hype/contracts/colour-codes";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import {
	Tooltip,
	TooltipContent,
	TooltipTrigger,
} from "@hype/ui/components/tooltip";
import { cn } from "@hype/ui/lib/utils";
import type { ReactElement, ReactNode } from "react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { ItemImg, itemFrame } from "@/components/items/item-image";
import { smallAvatar } from "@/lib/avatar";
import type { MarketItem, MarketUser } from "./types";

export function ItemImage({
	item,
	className,
	priority,
}: {
	item: MarketItem | null;
	className?: string;
	/** First-row tile: eager, high-priority image (see ItemImg). */
	priority?: boolean;
}) {
	return (
		<div
			className={cn(
				"item-frame flex aspect-square items-center justify-center overflow-hidden",
				className
			)}
			{...itemFrame(item?.quality)}
		>
			<ItemImg
				alt={plainText(item?.name ?? "Item")}
				className="p-1"
				effect={item ? { fn: item.effect, type: item.type } : undefined}
				image={item?.image}
				priority={priority}
				quality={item?.quality}
			/>
		</div>
	);
}

/**
 * Item thumbnail with a hover card (name, quality, description). Pass the
 * interactive element as `trigger` (e.g. a picker `<button>`) so the card also
 * opens on keyboard focus — a `<div>` trigger nested in a button never gets
 * focus.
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
	return (
		<Tooltip>
			<TooltipTrigger render={trigger ?? <div />}>{children}</TooltipTrigger>
			<TooltipContent className="max-w-64">
				<div className="space-y-1">
					<p className="font-medium">
						{item ? `${item.quality} ${plainText(item.name)}` : "Unknown item"}
					</p>
					{item?.description ? (
						<p className="whitespace-pre-line text-xs opacity-80">
							{item.description.replaceAll("\\n", "\n")}
						</p>
					) : null}
					{extra}
				</div>
			</TooltipContent>
		</Tooltip>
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
	return (
		<span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
			<Avatar className={size === "sm" ? "size-5" : "size-8"}>
				<AvatarImage alt="" src={smallAvatar(avatarSrc(user.avatar))} />
				<ClassAvatarFallback seed={user.name} />
			</Avatar>
			<span className="truncate">{user.name}</span>
		</span>
	);
}
