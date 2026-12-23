import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import type { ComponentProps, ReactNode } from "react";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import type { FlairContext } from "@/components/flair/flair-model";
import { PlayerAvatar } from "@/components/flair/player-avatar";
import { AvatarFire } from "@/components/streaks/avatar-fire";
import { avatarFor } from "@/lib/avatar";

/** What a picture needs to know about its player. */
export interface PicturePlayer {
	avatar?: string | null;
	flair?: FlairLoadout | null;
	name: string;
	/** Without it (a guest, a removed account) there is no fire. */
	steamId?: string | null;
}

/**
 * A player's picture, the one way to draw it anywhere on the site: the Steam
 * picture (or the class silhouette), the flair around it and the play streak
 * fire. `size` and `className` are those of `Avatar`; the file that fits the
 * drawn size is picked here.
 *
 * The level goes next to the name, not on the face: `PlayerLevel`
 * (player-level.tsx). A face with no name beside it stands in a `PlayerLink`,
 * whose hover card has the level, or says it in its `title`.
 *
 * player-picture.guard.test.ts fails when a page draws a player without this.
 */
export function PlayerPicture({
	className,
	context,
	fallback,
	player,
	size,
	...props
}: Omit<ComponentProps<typeof Avatar>, "children" | "className"> & {
	className?: string;
	/** Flair motion: "list" (default) moves on hover, "profile" plays. */
	context?: FlairContext;
	/** Instead of the class silhouette. */
	fallback?: ReactNode;
	player: PicturePlayer;
}) {
	return (
		<PlayerAvatar
			context={context}
			flair={player.flair}
			steamId={player.steamId}
		>
			<Avatar className={className} size={size} {...props}>
				<AvatarImage alt="" src={avatarFor(player.avatar, size, className)} />
				{fallback ?? <ClassAvatarFallback seed={player.name} />}
				<AvatarFire steamId={player.steamId} />
			</Avatar>
		</PlayerAvatar>
	);
}
