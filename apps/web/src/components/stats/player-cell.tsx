import type { PlayerRef } from "@hype/contracts/stats";
import { cn } from "@hype/ui/lib/utils";
import { PlayerName } from "@/components/flair/player-name";
import { GuildTag } from "@/components/guilds/guild-tag";
import { WornTitle } from "@/components/name-tags/worn-title";
import { PlayerLevel, PlayerRole } from "@/components/player/player-level";
import { PlayerPicture } from "@/components/player/player-picture";
import { ContributorBadge } from "@/components/social/contributor-badge";
import { PlayerLink } from "@/components/social/profile-hover";

/**
 * Avatar, coloured name (adjusted for contrast) and level, linking to the
 * profile, with the role's symbol (#1502). `showLevel` is off in a table with a
 * level column of its own.
 *
 * `nameFirst` is for a board row where the name wins on a phone (#766): the
 * guild tag keeps only its emblem, the worn title is hidden, the name keeps up to about 12 letters before it is cut, and the
 * level gives way, the number first, then the badge. The name, the emblem
 * and the Contributor mark always stay. Wider screens are unchanged.
 */
export function PlayerCell({
	nameFirst = false,
	player,
	showLevel = true,
}: {
	nameFirst?: boolean;
	player: PlayerRef;
	showLevel?: boolean;
}) {
	return (
		<PlayerLink
			className="flex min-w-0 items-center gap-2 hover:underline"
			steamId={player.steamId}
		>
			<PlayerPicture className="size-6" player={player} />
			<GuildTag compact={nameFirst} guild={player.guild} link={false} />
			<PlayerName
				birthday={player.birthday}
				className={cn(
					"truncate font-medium",
					nameFirst && "max-sm:max-w-[12ch] max-sm:shrink-0"
				)}
				flair={player.flair}
				nameColor={player.nameColor}
				steamId={player.steamId}
				tags={player.tags}
				title={nameFirst ? null : player.title}
			>
				{player.name}
			</PlayerName>
			{nameFirst ? (
				<WornTitle className="max-sm:hidden" title={player.title} />
			) : null}
			<ContributorBadge contributor={player.contributor} />
			{showLevel ? (
				<PlayerLevel drop={nameFirst} marks={false} steamId={player.steamId} />
			) : (
				<PlayerRole steamId={player.steamId} />
			)}
		</PlayerLink>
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
