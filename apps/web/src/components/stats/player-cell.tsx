import type { PlayerRef } from "@hype/contracts/stats";
import { Avatar, AvatarImage } from "@hype/ui/components/avatar";
import type { Route } from "next";
import Link from "next/link";
import { ClassAvatarFallback } from "@/components/core/class-avatar";
import { PlayerAvatar } from "@/components/flair/player-avatar";
import { PlayerName } from "@/components/flair/player-name";
import { GuildTag } from "@/components/guilds/guild-tag";
import { SantaHat } from "@/components/seasonal/santa-hat";
import { smallAvatar } from "@/lib/avatar";

/** Avatar + coloured name linking to the profile (name colour adjusted for contrast). */
export function PlayerCell({ player }: { player: PlayerRef }) {
	return (
		<Link
			className="flex min-w-0 items-center gap-2 hover:underline"
			href={`/u/${player.steamId}` as Route}
			prefetch={false}
		>
			<PlayerAvatar flair={player.flair} steamId={player.steamId}>
				<Avatar className="size-6">
					{player.avatar ? (
						<AvatarImage alt="" src={smallAvatar(player.avatar)} />
					) : null}
					<ClassAvatarFallback seed={player.name} />
					<SantaHat />
				</Avatar>
			</PlayerAvatar>
			<GuildTag guild={player.guild} link={false} />
			<PlayerName
				birthday={player.birthday}
				className="truncate font-medium"
				flair={player.flair}
				nameColor={player.nameColor}
				steamId={player.steamId}
				tags={player.tags}
			>
				{player.name}
			</PlayerName>
		</Link>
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
