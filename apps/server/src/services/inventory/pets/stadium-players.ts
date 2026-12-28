// The players and guilds on the stadium pages (#3613).
import type { GuildLandOwner } from "@hype/contracts/farm-guild-land";
import type { PlayerRef } from "@hype/contracts/stats";
import { mongoose } from "@hype/db";

import { landOwners } from "../../farm/guild-land-state";
import {
	addNameTags,
	playerRef,
	profilesByUserIds,
} from "../../stats/player-ref";

/** The cards of these players, by user id. */
export async function cardsOf(
	userIds: readonly string[]
): Promise<Map<string, PlayerRef>> {
	const profiles = await profilesByUserIds([...new Set(userIds)]);
	const cards = profiles.map((profile) => ({
		player: playerRef(profile),
		profile,
	}));
	await addNameTags(cards);
	return new Map(
		cards.map(({ player, profile }) => [String(profile.userId), player])
	);
}

/** These guilds, by id; one that is gone is missing. */
export const guildsOf = (
	ids: readonly string[]
): Promise<Map<string, GuildLandOwner>> =>
	landOwners([...new Set(ids)].map((id) => new mongoose.Types.ObjectId(id)));
