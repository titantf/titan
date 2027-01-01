// Tells staff that a player asked for a map (legacy maps.php): a card in the
// staff tickets channel on Discord (../support/discord.ts). Used when the
// servers settings name no map request webhook of their own. It links to the
// request's conversation; the player's reason and link stay on the site. Only
// the webhook's own post (`mapRequestMessage`) has them.
import type { MapRequestType } from "@hype/contracts/staff-maps-commands";
import { MAP_REQUEST_THREADS_PATH } from "@hype/contracts/support-sections";

import { discordText } from "../discord-feeds/text";
import {
	alertStaff,
	DISCORD_COLORS,
	type StaffAlert,
} from "../support/discord";
import type { DiscordMessage } from "./discord";

interface MapRequest {
	mapName: string;
	/** Of its conversation. */
	number: number;
	type: MapRequestType;
}

interface MapRequestPost extends MapRequest {
	link: string;
	reason: string;
}

export const mapRequestAlert = ({
	mapName,
	number,
	type,
}: MapRequest): StaffAlert => ({
	color: DISCORD_COLORS.created,
	path: `${MAP_REQUEST_THREADS_PATH}/${number}`,
	title: `New map request: ${mapName} (${type})`,
});

/**
 * The post for the map request webhook of the servers settings. Link and reason
 * are cut apart, so a long link does not hide why the player asks.
 */
export function mapRequestMessage(
	{ link, mapName, number, reason, type }: MapRequestPost,
	siteUrl: string
): DiscordMessage {
	const why = discordText(reason, 250);
	return {
		allowed_mentions: { parse: [] },
		embeds: [
			{
				color: DISCORD_COLORS.created,
				description: link ? `${discordText(link, 1000)}\n\n${why}` : why,
				title: discordText(`New Map Request: ${mapName} (${type})`, 256),
				url: `${siteUrl}${MAP_REQUEST_THREADS_PATH}/${number}`,
			},
		],
	};
}

/** Never throws; the request is on the staff list either way. */
export function alertMapRequest(request: MapRequest): void {
	alertStaff(mapRequestAlert(request));
}
