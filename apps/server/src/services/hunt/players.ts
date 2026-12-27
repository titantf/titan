// The players of a hunt as every list of the site draws them (#2407): picture,
// name, flair, tags and marks, read once for all of them.
import type { PlayerRef } from "@hype/contracts/stats";

import { withContributorMarks } from "../core/player-marks";
import { withGuildTags } from "../guilds/tags";
import { addNameTags, playerRef, profilesByUserIds } from "../stats/player-ref";
import type { Id } from "./hunts";

/** A player of a hunt, with the name that was kept then. */
interface Known {
	name?: string | null;
	steamId?: string | null;
	userId: Id;
}

/** The look of each player by user id. Without a profile: the name kept then. */
export async function huntPeople(
	known: readonly Known[]
): Promise<Map<string, PlayerRef>> {
	const ids = [...new Set(known.map(({ userId }) => String(userId)))];
	if (ids.length === 0) {
		return new Map();
	}
	const cards = (await profilesByUserIds(ids)).map((profile) => ({
		player: playerRef(profile),
		profile,
	}));
	await Promise.all([
		addNameTags(cards),
		withGuildTags(cards),
		withContributorMarks(cards),
	]);
	const people = new Map<string, PlayerRef>(
		cards.map(({ player, profile }) => [String(profile.userId), player])
	);
	for (const { name, steamId, userId } of known) {
		const key = String(userId);
		if (steamId && !people.has(key)) {
			people.set(key, {
				avatar: "",
				flair: null,
				name: name || steamId,
				nameColor: "",
				steamId,
			});
		}
	}
	return people;
}
