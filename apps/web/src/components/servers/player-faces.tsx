"use client";

import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import type { CSSProperties } from "react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { smallAvatar } from "@/lib/avatar";
import type { TfClass } from "@/lib/class-avatar";

import type { LivePlayer } from "./types";

/**
 * A class silhouette (`public/avatars/class/<class>.svg`, drawn in
 * `currentColor`): a face in the list, a mark in the team columns, the big
 * figure picture of the lobby. Decorative.
 */
export function ClassIcon({
	tfClass,
	className,
	style,
}: {
	tfClass: TfClass;
	className?: string;
	/** A colour that is a value, not a class (`color` sets the drawing). */
	style?: CSSProperties;
}) {
	return (
		<svg
			aria-hidden="true"
			className={cn("block", className)}
			focusable="false"
			style={style}
		>
			<use href={`/avatars/class/${tfClass}.svg#s`} />
		</svg>
	);
}

/** The Titan+ mark beside a player's name (lists, team columns, the lobby). */
export function PlusBadge({ className }: { className?: string }) {
	return (
		<Badge className={className} variant="secondary">
			Titan+
		</Badge>
	);
}

/**
 * A player's Steam picture in a ring of their team colour (servers.css,
 * `.player-face`); a player with no picture gets their class silhouette.
 * Decorative: the name is said next to it or in the stack's label.
 */
export function PlayerFace({
	player,
	size = "sm",
	className,
}: {
	player: Pick<LivePlayer, "avatar" | "name" | "team">;
	size?: "sm" | "default" | "lg";
	className?: string;
}) {
	return (
		<Avatar
			aria-hidden="true"
			className={cn("player-face", className)}
			data-team={player.team}
			size={size}
		>
			<AvatarImage alt="" src={smallAvatar(player.avatar)} />
			<ClassAvatarFallback seed={player.name} />
		</Avatar>
	);
}

/**
 * Up to `max` overlapping faces of the people on a server, the rest folded
 * into "+N". A face that arrives fades in (reduced motion: it is just there).
 * Screen readers hear `label` once instead of every face.
 */
export function FaceStack({
	players,
	max = 5,
	label,
	className,
}: {
	players: readonly LivePlayer[];
	max?: number;
	label: string;
	className?: string;
}) {
	if (players.length === 0) {
		return null;
	}
	const shown = players.slice(0, max);
	const more = players.length - shown.length;
	return (
		<span aria-label={label} className={cn("face-stack", className)} role="img">
			{shown.map((p) => (
				<PlayerFace key={p.steamId} player={p} />
			))}
			{more > 0 ? (
				<span aria-hidden="true" className="face-stack-more tabular-nums">
					+{more}
				</span>
			) : null}
		</span>
	);
}
