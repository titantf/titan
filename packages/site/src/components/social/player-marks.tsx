import type { PlayerMarkFields } from "@hype/contracts/player-marks";

import { GuildTag } from "@/components/guilds/guild-tag";
import { ContributorBadge } from "./contributor-badge";

/**
 * The marks beside a player's name (#766): the Contributor mark and the guild
 * tag with the guild's emblem, from the shared player reference (the server
 * sends the guild only while guilds are on). The guild tag opens the guild in
 * the same tab unless `link` is false (inside another link); on phones it
 * keeps only its emblem so the name row stays on one line, and with `icon` at
 * every width. Renders nothing for a player with neither.
 */
export function PlayerMarks({
	guildClassName,
	icon = false,
	link = true,
	player,
}: {
	/** For the guild tag, e.g. to hide it where the row shows it elsewhere. */
	guildClassName?: string;
	icon?: boolean;
	link?: boolean;
	player: PlayerMarkFields;
}) {
	if (!(player.contributor || player.guild)) {
		return null;
	}
	return (
		<>
			<ContributorBadge contributor={player.contributor} />
			<GuildTag
				className={guildClassName}
				compact={icon ? "always" : true}
				guild={player.guild}
				link={link}
			/>
		</>
	);
}
