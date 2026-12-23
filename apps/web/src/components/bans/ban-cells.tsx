import type { PublicBan } from "@hype/contracts/public-bans";
import { cn } from "@hype/ui/lib/utils";

import { ViewerDate } from "@/components/core/viewer-date";
import { PlayerLevel } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { Highlight } from "@/components/site/highlight";
import { PlayerLink } from "@/components/social/profile-hover";
import { banDurationLabel, banHasEnded } from "@/lib/ban-board";

/** The banned player: picture, name and career level, linking to their profile. */
export function BanPlayer({
	ban,
	words = [],
	className,
}: {
	ban: PublicBan;
	/** Searched words, marked in the name. */
	words?: readonly string[];
	className?: string;
}) {
	const { player } = ban;
	return (
		<PlayerLink
			className={cn(
				"flex min-w-0 items-center gap-2 font-medium hover:underline",
				className
			)}
			steamId={player.steamId}
		>
			<PlayerPicture player={player} size="sm" />
			<span className="truncate">
				<Highlight text={player.name || player.steamId} words={words} />
			</span>
			<PlayerLevel steamId={player.steamId} />
		</PlayerLink>
	);
}

/** The day the ban was issued, in the viewer's time zone, and its number. */
export function BanIssued({ ban }: { ban: PublicBan }) {
	return (
		<span className="flex flex-col">
			<ViewerDate at={ban.createdAt} className="whitespace-nowrap" />
			<span className="break-all text-muted-foreground text-xs tabular-nums">
				#{ban.id}
			</span>
		</span>
	);
}

/**
 * How long the ban runs: "Permanent", or the length and when it ends
 * ("7 days", "Ends Mar 4, 2026").
 */
export function BanLength({ ban, now }: { ban: PublicBan; now: number }) {
	if (ban.permanent || !ban.expiresAt) {
		return <span className="font-medium">Permanent</span>;
	}
	const duration = banDurationLabel(ban);
	return (
		<span className="flex flex-col">
			{duration ? <span className="whitespace-nowrap">{duration}</span> : null}
			<span
				className={cn(
					"whitespace-nowrap",
					duration && "text-muted-foreground text-xs"
				)}
			>
				{banHasEnded(ban, now) ? "Ended" : "Ends"}{" "}
				<ViewerDate at={ban.expiresAt} />
			</span>
		</span>
	);
}
