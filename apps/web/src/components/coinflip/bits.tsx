"use client";

import { plainPlayerName } from "@hype/contracts/colour-codes";
import { Avatar, AvatarFallback } from "@hype/ui/components/avatar";
import { cn } from "@hype/ui/lib/utils";
import { PlayerPicture } from "@/components/player/player-picture";
import { ReadFlairName } from "@/components/player/read-flair-name";
import { PlayerBadges } from "@/components/player/row-badges";
import { Highlight } from "@/components/site/highlight";
import { PlayerLink } from "@/components/social/profile-hover";
import { SIDE_DOT, SIDE_LABEL } from "./lib";
import type { PlayerCard, Side } from "./types";

/**
 * The red/blue side marker: the dot with the side in words beside it. Screen
 * readers get the `title` ("Red side"). `decorative` is the dot alone, for a
 * place where the text beside it already names the side.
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
	const dot = (
		<span
			aria-hidden="true"
			className={cn(
				"inline-block size-2.5 shrink-0 rounded-full",
				SIDE_DOT[side],
				className
			)}
			title={label}
		/>
	);
	if (decorative) {
		return dot;
	}
	return (
		<span
			className="inline-flex shrink-0 items-center gap-1.5 text-muted-foreground text-xs"
			title={label}
		>
			{dot}
			{/* As wide for both sides, so the names in a list start in line. */}
			<span aria-hidden="true" className="min-w-[2.2em]">
				{SIDE_LABEL[side]}
			</span>
			<span className="sr-only">{label}</span>
		</span>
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
	return player ? (
		<PlayerPicture className={sizeClass} player={player} />
	) : (
		<Avatar className={sizeClass}>
			<AvatarFallback className="text-[10px]">?</AvatarFallback>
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
	const name = player.name || "Unknown player";
	return (
		<PlayerLink
			className={cn("truncate font-medium hover:underline", className)}
			steamId={player.steamId}
		>
			<ReadFlairName nameColor={player.nameColor} steamId={player.steamId}>
				<Highlight text={plainPlayerName(name) || name} words={words} />
			</ReadFlairName>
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
			<PlayerBadges steamId={player?.steamId} />
		</span>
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
