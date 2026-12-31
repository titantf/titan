"use client";

import type {
	ServerBoostMark,
	ServerBoostPlayer,
} from "@hype/contracts/server-boosts-rules";
import { Badge } from "@hype/ui/components/badge";
import { cn } from "@hype/ui/lib/utils";
import { ChevronsUpIcon } from "lucide-react";

import { PlayerName } from "@/components/flair/player-name";
import { PlayerRole } from "@/components/player/player-level";
import { AuthorAvatar } from "@/components/social/author";
import { PlayerLink } from "@/components/social/profile-hover";
import { useServerNow } from "@/hooks/use-server-now";

import { TapHint } from "../tap-hint";
import {
	boostBadgeText,
	boostedBy,
	boosterName,
	boostTip,
	boostXp,
	levelLabel,
} from "./boosts-model";

/** Mounted while the hint is open, so a long list runs no clocks. */
function Tip({ boost }: { boost: ServerBoostMark }) {
	const now = useServerNow(30_000);
	return <>{boostTip(boost, now)}</>;
}

/**
 * A boosted server (#429), beside its name: its level, and its extra XP while
 * that runs. The hint says who boosts it, how long the XP has left and what is
 * missing for the next level.
 */
export function BoostBadge({ boost }: { boost: ServerBoostMark }) {
	return (
		<TapHint tip={<Tip boost={boost} />}>
			<Badge className="bg-brand/20 text-foreground" variant="secondary">
				<ChevronsUpIcon aria-hidden="true" />
				{boostBadgeText(boost)}
			</Badge>
		</TapHint>
	);
}

/** The small mark of a boosted server where a badge has no room. */
export function BoostMark({ boost }: { boost: ServerBoostMark }) {
	const label = `${boostBadgeText(boost)}. ${boostedBy(boost.players)}`;
	return (
		<span
			aria-label={label}
			className="inline-flex h-4.5 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-brand/20 px-1.5 font-medium text-[10px] text-foreground tabular-nums"
			role="img"
			title={label}
		>
			{levelLabel(boost.level)}
			{boost.xpEndsAt ? <span>{boostXp(boost.level, boost.mode)}</span> : null}
		</span>
	);
}

/** Who boosts a server, as the feed draws a player, with their card. */
export function Booster({
	className,
	player,
}: {
	className?: string;
	player: ServerBoostPlayer;
}) {
	const name = boosterName(player);
	if (!player.steamId) {
		return <span className={cn("truncate text-sm", className)}>{name}</span>;
	}
	return (
		<span className={cn("flex min-w-0 items-center gap-1.5", className)}>
			<PlayerLink
				className="flex min-h-8 min-w-0 items-center gap-2 text-sm hover:underline"
				steamId={player.steamId}
				tapOpensCard
			>
				<AuthorAvatar author={player} size="sm" />
				<PlayerName
					birthday={player.birthday}
					className="truncate"
					flair={player.flair}
					nameColor={player.nameColor}
					steamId={player.steamId}
					tags={player.tags}
				>
					{name}
				</PlayerName>
			</PlayerLink>
			<PlayerRole marks="icon" steamId={player.steamId} />
		</span>
	);
}
