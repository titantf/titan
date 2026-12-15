import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import type { Route } from "next";

import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { LevelNum } from "@/components/core/num";
import type { FlairContext } from "@/components/flair/flair-model";
import { PlayerAvatar } from "@/components/flair/player-avatar";
import { PlayerName } from "@/components/flair/player-name";
import { SantaHat } from "@/components/seasonal/santa-hat";
import { profileHref as siteProfileHref } from "@/components/site/user-chip";
import { PlayerLink } from "@/components/social/profile-hover";
import { smallAvatar } from "@/lib/avatar";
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
		<PlayerAvatar
			context={context}
			flair={author.flair}
			steamId={author.steamId}
		>
			<Avatar
				className={cn(author.plus && "ring-1 ring-foreground/40", className)}
				size={size}
			>
				<AvatarImage alt="" src={smallAvatar(author.avatar)} />
				<ClassAvatarFallback seed={author.name} />
				<SantaHat />
			</Avatar>
		</PlayerAvatar>
	);
}

export function RoleBadge({ badge }: { badge: BadgeT | null }) {
	if (!badge) {
		return null;
	}
	return (
		<Badge
			className="h-4 px-1.5 text-[10px]"
			variant={badge.kind === "plus" ? "outline" : "secondary"}
		>
			{badge.label}
		</Badge>
	);
}

/** Name (coloured), role badge and level — the legacy author line. */
export function AuthorLine({
	author,
	className,
	levelClassName,
	showLevel = true,
}: {
	author: AuthorSummary;
	className?: string;
	/** For the level, e.g. to hide it where the row shows it elsewhere. */
	levelClassName?: string;
	showLevel?: boolean;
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
					>
						{author.name}
					</PlayerName>
				</PlayerLink>
			) : (
				<span className="truncate font-medium text-sm">{author.name}</span>
			)}
			<RoleBadge badge={author.badge} />
			{showLevel ? (
				<span
					className={cn(
						"shrink-0 text-muted-foreground text-xs tabular-nums",
						levelClassName
					)}
				>
					Lv <LevelNum value={author.level} />
				</span>
			) : null}
		</span>
	);
}
