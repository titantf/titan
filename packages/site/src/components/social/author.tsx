import { roleMarkOf } from "@hype/contracts/role-marks";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";

import type { FlairContext } from "@/components/flair/flair-model";
import { PlayerName } from "@/components/flair/player-name";
import { PlayerPicture } from "@/components/player/player-picture";
import { profileHref as siteProfileHref } from "@/components/site/user-chip";
import { PlayerLink } from "@/components/social/profile-hover";
import { AuthorLevel, type ShowLevel } from "./author-level";
import { PlayerMarks } from "./player-marks";
import { RoleMark } from "./role-mark";
import type { AuthorSummary, Badge as BadgeT } from "./types";

/** Shared /u/<steamId> link; unknown authors (no SteamID) fall back to the directory. */
export const profileHref = (steamId: string): Route =>
	((siteProfileHref(steamId) as string | null) ?? "/profiles") as Route;

export function AuthorAvatar({
	author,
	size = "default",
	className,
	context,
}: {
	author: Pick<AuthorSummary, "avatar" | "name" | "plus"> &
		Partial<Pick<AuthorSummary, "flair" | "steamId">>;
	size?: "default" | "sm" | "lg";
	className?: string;
	/** Flair motion: "list" (default) moves on hover, "profile" plays. */
	context?: FlairContext;
}) {
	return (
		<PlayerPicture
			className={cn(author.plus && "ring-1 ring-foreground/40", className)}
			context={context}
			player={author}
			size={size}
		/>
	);
}

/**
 * Staff / Titan+ mark (#767): the role's symbol, its name in the tooltip. The
 * owner wears Admin's mark and name.
 */
export function RoleBadge({ badge }: { badge: BadgeT | null }) {
	return badge ? <RoleMark kind={roleMarkOf(badge.kind)} /> : null;
}

/**
 * Name (coloured), role badge, Contributor mark and guild tag (#766) and
 * level — the legacy author line.
 */
export function AuthorLine({
	author,
	className,
	levelClassName,
	showLevel = true,
	stacked = false,
}: {
	author: AuthorSummary;
	className?: string;
	/** For the level, e.g. to hide it where the row shows it elsewhere. */
	levelClassName?: string;
	showLevel?: ShowLevel;
	/**
	 * In a PostRow that has the author too: on phones the level and the guild
	 * tag are on the line under the name, not here.
	 */
	stacked?: boolean;
}) {
	return (
		// max-w-full: without it a long name (or a name with tags) pushes the
		// line past its column instead of being cut with "…".
		<span
			className={cn(
				"inline-flex min-w-0 max-w-full items-center gap-1.5",
				className
			)}
		>
			{author.steamId ? (
				<PlayerLink
					className="truncate font-medium text-sm hover:underline"
					steamId={author.steamId}
				>
					<PlayerName
						birthday={author.birthday}
						flair={author.flair}
						nameColor={author.nameColor}
						steamId={author.steamId}
						tags={author.tags}
						title={author.title}
					>
						{author.name}
					</PlayerName>
				</PlayerLink>
			) : (
				<span className="truncate font-medium text-sm">{author.name}</span>
			)}
			<RoleBadge badge={author.badge} />
			<PlayerMarks
				guildClassName={stacked ? "max-sm:hidden" : undefined}
				player={author}
			/>
			<AuthorLevel
				author={author}
				className={cn(stacked && "max-sm:hidden", levelClassName)}
				show={showLevel}
			/>
		</span>
	);
}
