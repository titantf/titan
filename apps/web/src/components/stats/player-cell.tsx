import type { PlayerRef } from "@hype/contracts/stats";
import type { ReactNode } from "react";

import { PlayerName } from "@/components/flair/player-name";
import { GuildTag } from "@/components/guilds/guild-tag";
import { WornTitle } from "@/components/name-tags/worn-title";
import { PlayerLevel, PlayerRole } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { RowBadges } from "@/components/player/row-badges";
import { ContributorBadge } from "@/components/social/contributor-badge";
import { PlayerLink } from "@/components/social/profile-hover";

/** Marks the viewer's own row in a list. */
export function YouPill() {
	return (
		<span className="shrink-0 rounded-full bg-brand px-1.5 py-0.5 font-bold text-[10px] text-brand-foreground uppercase leading-none">
			You
		</span>
	);
}

/**
 * Avatar, guild tag, coloured name (adjusted for contrast) and the badges,
 * linking to the profile. `showLevel` is off in a table with a level column of
 * its own.
 *
 * The name comes first (#766, #1669): the badges after it stand in what it
 * leaves (`RowBadges`). The worn title is left out first, then the level, the
 * Contributor mark and the role's symbol (#1502). On a phone the guild tag
 * keeps only its emblem.
 *
 * `picture` stands in the place of the avatar (the drawn head of a wanted
 * player, #52). `beside` always shows, right after the name: `RowBadges` keeps
 * the room of a badge it leaves out, so what stands after the cell drifts away.
 */
export function PlayerCell({
	beside,
	picture,
	player,
	showLevel = true,
}: {
	beside?: ReactNode;
	picture?: ReactNode;
	player: PlayerRef;
	showLevel?: boolean;
}) {
	return (
		<span className="flex min-w-0 items-center gap-2">
			<PlayerLink
				className="flex min-w-0 items-center gap-2 hover:underline"
				steamId={player.steamId}
			>
				{picture ?? <PlayerPicture className="size-6" player={player} />}
				<GuildTag compact guild={player.guild} link={false} />
				<PlayerName
					birthday={player.birthday}
					className="min-w-0 truncate font-medium"
					flair={player.flair}
					nameColor={player.nameColor}
					steamId={player.steamId}
					tags={player.tags}
					title={null}
				>
					{player.name}
				</PlayerName>
			</PlayerLink>
			{beside}
			{/* Beside the link: a badge is a button, and a link cannot hold one. */}
			<RowBadges>
				<PlayerRole steamId={player.steamId} />
				<ContributorBadge contributor={player.contributor} />
				{showLevel ? (
					<PlayerLevel marks={false} steamId={player.steamId} symbol={false} />
				) : null}
				<WornTitle title={player.title} />
			</RowBadges>
		</span>
	);
}

/** Steam-linked name for MvM rows (players without a site profile). */
export function SteamName({
	name,
	steamId,
}: {
	name: string;
	steamId: string;
}) {
	return (
		<a
			className="truncate font-medium hover:underline"
			href={`https://steamcommunity.com/profiles/${encodeURIComponent(steamId)}`}
			rel="noopener noreferrer nofollow"
			target="_blank"
		>
			{name}
		</a>
	);
}
