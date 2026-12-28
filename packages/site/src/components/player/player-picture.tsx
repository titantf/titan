import { type TitanLook, titanLook } from "@hype/contracts/avatar-look";
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import dynamic from "next/dynamic";
import type { ComponentProps, ReactNode } from "react";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import type { FlairContext } from "@/components/flair/flair-model";
import { PlayerAvatar } from "@/components/flair/player-avatar";
import { AvatarFire } from "@/components/streaks/avatar-fire";
import { avatarFor } from "@/lib/avatar";
import { optionalPart } from "@/lib/optional-part";
import { ReadFlairAvatar } from "./read-flair-avatar";

const LookMotion = dynamic(
	() =>
		optionalPart(
			import("@/components/flair/look-motion").then((m) => m.LookMotion)
		),
	{ loading: () => null }
);

/** What a picture needs to know about its player. */
export interface PicturePlayer {
	avatar?: string | null;
	/** Null: nothing worn. Left out: read by `steamId` (read-flair-avatar.tsx). */
	flair?: FlairLoadout | null;
	/** A Titan 3D avatar drawn in this browser and not saved, instead of `avatar`. */
	look?: TitanLook | null;
	name: string;
	/** Without it (a guest, a removed account) there is no fire. */
	steamId?: string | null;
}

/**
 * A player's picture, the one way to draw it anywhere on the site: the Steam
 * picture (or the class silhouette), the flair around it and the play streak
 * fire. `size` and `className` are those of `Avatar`; the file that fits the
 * drawn size is picked here. A Titan 3D avatar is drawn see-through, so the
 * backdrop its player wears shows behind it and moves (#1833). One in a pose that
 * moves plays while it is on screen (#1969, #1996).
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
	/** Both play; "list" (default) with small files, "profile" in full. */
	context?: FlairContext;
	/** Instead of the class silhouette. */
	fallback?: ReactNode;
	player: PicturePlayer;
}) {
	const { flair, steamId } = player;
	const look = player.look ?? titanLook(player.avatar);
	const picture = (
		<Avatar className={className} size={size} {...props}>
			<AvatarImage
				alt=""
				src={look?.cut ?? avatarFor(player.avatar, size, className)}
			/>
			{look?.motion ? (
				<LookMotion context={context ?? "list"} motion={look.motion} />
			) : null}
			{fallback ?? <ClassAvatarFallback seed={player.name} />}
			<AvatarFire steamId={steamId} />
		</Avatar>
	);
	return flair === undefined && steamId ? (
		<ReadFlairAvatar context={context} look={look} steamId={steamId}>
			{picture}
		</ReadFlairAvatar>
	) : (
		<PlayerAvatar context={context} flair={flair} look={look} steamId={steamId}>
			{picture}
		</PlayerAvatar>
	);
}
