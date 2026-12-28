// Where a player is, as a dot: one place for its colours and its words, for
// the profile, the player pickers, the chat and the server lists (#200).
import { cn } from "@hype/ui/lib/utils";

import type { Presence } from "@/components/social/types";

type PresenceKind = "away" | Presence["state"];

// Away is a ring, not a full dot, so it differs from playing without colour too.
const DOT: Record<PresenceKind, string> = {
	away: "bg-amber-500 [mask-image:radial-gradient(circle_closest-side,transparent_45%,black_55%)]",
	offline: "bg-muted-foreground/50",
	online: "bg-sky-500",
	playing: "bg-emerald-500",
};

/** In game, and the game marks them AFK. */
export const isAway = (presence: Presence): boolean =>
	presence.state === "playing" && presence.away === true;

/** "Playing on [HK] MvM x1000", "Away on ...", "Online on the site", "Offline". */
export function presenceLabel(presence: Presence): string {
	if (presence.state === "playing") {
		const doing = isAway(presence) ? "Away" : "Playing";
		const place = presence.country ? `[${presence.country}] ` : "";
		return presence.server ? `${doing} on ${place}${presence.server}` : doing;
	}
	return presence.state === "online" ? "Online on the site" : "Offline";
}

/** A profile's dot. The words are beside it (`presenceLabel`). */
export function PresenceDot({
	className,
	presence,
}: {
	className?: string;
	presence: Presence;
}) {
	const kind: PresenceKind = isAway(presence) ? "away" : presence.state;
	return (
		<span
			aria-hidden="true"
			className={cn(
				"block size-2.5 shrink-0 rounded-full",
				DOT[kind],
				className
			)}
		/>
	);
}

/** The dot beside an online player's name in a list. */
export function OnlineDot({ away = false }: { away?: boolean }) {
	const label = away ? "Away" : "Online now";
	return (
		<span
			aria-label={label}
			className={cn(
				"size-2 shrink-0 rounded-full",
				away ? DOT.away : DOT.playing
			)}
			role="img"
			title={label}
		/>
	);
}

/** Beside the name of an AFK player in a list where everybody is online. */
export function AwayMark() {
	return (
		<span className="inline-flex shrink-0 items-center gap-1 text-muted-foreground text-xs">
			<span
				aria-hidden="true"
				className={cn("size-2 rounded-full", DOT.away)}
			/>
			Away
		</span>
	);
}
