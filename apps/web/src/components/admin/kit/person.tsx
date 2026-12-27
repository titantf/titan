import { plainPlayerName } from "@hype/contracts/colour-codes";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { PlayerLink } from "@/components/social/profile-hover";
import { PlayerLevel, PlayerPicture, ReadFlairName } from "./player-parts";

/**
 * The name comes first (#2581): when it has under 5rem beside the role symbols
 * and the level, they go to a second line, which is cut off whole. The row
 * keeps its height, and the frame of a name style still shows around it.
 */
const ONE_LINE =
	"max-h-[1lh] flex-wrap content-start gap-y-4 [clip-path:inset(-0.5rem_-100vw)]";

/** The staff page of a player. */
export const staffPlayerHref = (id: string) => `/admin/users/${id}` as Route;

/**
 * A player in a staff list: face, name, one quiet line under it (SteamID,
 * username, or what they did). Links to the player's staff page when `id` is given.
 *
 * With `steamId` the player looks as they do everywhere on the site (#2581):
 * the avatar they picked, their flair, and the role symbols and level beside
 * the name, all read once for the whole page (player-levels.ts).
 *
 * With both, the face and the name also open the player's profile card like
 * everywhere else on the site (#1071): on hover or keyboard focus, and on a
 * phone a tap on the face opens it as a bottom sheet (a tap on the name still
 * goes to the staff page, a long press opens the sheet). A row that is a link
 * or a button itself gives `steamId` without `id`: no link inside a link.
 */
export function Person({
	name,
	avatar,
	id,
	steamId,
	sub,
	fullName = false,
	size = "md",
	className,
}: {
	name: string;
	avatar?: string | null;
	/** User id; makes the name a link to /admin/users/:id. */
	id?: string | null;
	/** Their flair and level; with `id`, their profile card as well. */
	steamId?: string | null;
	sub?: ReactNode;
	/** A long name goes on to a second line; without it, it is cut. For cards. */
	fullName?: boolean;
	size?: "sm" | "md";
	className?: string;
}) {
	// Some players keep chat colour tags (`<#ef8141>`) in their Steam name.
	const shown = plainPlayerName(name) || name;
	const face = (
		<PlayerPicture
			className={size === "sm" ? "size-6" : "size-9"}
			player={{ avatar, name: shown, steamId }}
		/>
	);
	const text = (
		<span className="min-w-0">
			<span
				className={cn(
					"flex min-w-0 items-center gap-x-1.5",
					!fullName && ONE_LINE
				)}
			>
				<ReadFlairName
					className={cn(
						"min-w-0 font-medium group-hover/person:underline",
						fullName ? "break-words" : "max-w-max grow basis-20 truncate"
					)}
					steamId={steamId}
				>
					{shown}
				</ReadFlairName>
				{/* In a table on a phone the name needs their room, and the status column says it. */}
				<PlayerLevel
					brief
					className="max-sm:[td_&_[data-role-mark]]:hidden"
					steamId={steamId}
				/>
			</span>
			{sub ? (
				<span className="block truncate text-muted-foreground text-xs tabular-nums">
					{sub}
				</span>
			) : null}
		</span>
	);
	const classes = cn(
		"group/person flex min-w-0 max-w-64 items-center gap-2.5",
		className
	);
	if (id && steamId) {
		const href = staffPlayerHref(id);
		return (
			<span className={classes}>
				<PlayerLink
					aria-hidden="true"
					className="shrink-0 rounded-full"
					href={href}
					steamId={steamId}
					tabIndex={-1}
					tapOpensCard
				>
					{face}
				</PlayerLink>
				<PlayerLink className="min-w-0" href={href} steamId={steamId}>
					{text}
				</PlayerLink>
			</span>
		);
	}
	return id ? (
		<Link className={classes} href={staffPlayerHref(id)}>
			{face}
			{text}
		</Link>
	) : (
		<span className={classes}>
			{face}
			{text}
		</span>
	);
}
