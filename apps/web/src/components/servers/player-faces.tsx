"use client";

import { cn } from "@hype/ui/lib/utils";
import type { ComponentProps, CSSProperties } from "react";

import { PlayerPicture } from "@/components/player/player-picture";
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

/**
 * A player's Steam picture in a ring of their team colour (servers.css,
 * `.player-face`); a player with no picture gets their class silhouette.
 * Decorative: the name is said next to it or in the stack's label.
 */
export function PlayerFace({
	player,
	size = "sm",
	className,
	...picture
}: {
	player: Pick<LivePlayer, "avatar" | "name" | "steamId" | "team">;
} & Pick<
	ComponentProps<typeof PlayerPicture>,
	"className" | "size" | "title"
>) {
	return (
		<PlayerPicture
			{...picture}
			aria-hidden="true"
			className={cn("player-face", className)}
			data-team={player.team}
			player={player}
			size={size}
		/>
	);
}

/**
 * Up to `max` overlapping faces of the people on a server, the rest folded
 * into "+N". A face that arrives fades in (reduced motion: it is just there).
 * There is no room for level badges here: each face says its level in its title.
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
				<PlayerFace
					key={p.steamId}
					player={p}
					title={`${p.name}, level ${p.level}`}
				/>
			))}
			{more > 0 ? (
				<span aria-hidden="true" className="face-stack-more tabular-nums">
					+{more}
				</span>
			) : null}
		</span>
	);
}
