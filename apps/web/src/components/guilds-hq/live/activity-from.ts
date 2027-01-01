// The guild log's lines from GET /api/guilds/:tag/activity. The server
// records each one as it happens; a line whose player or contract is missing
// is left out, never filled in.
import type { GuildEvent } from "@hype/contracts/guild-social";
import { unlockAt } from "@hype/contracts/guilds-rules";

import type { ActivityEntry } from "../types";

/** Lines per page of the full log. */
export const GUILD_LOG_PAGE = 30;

function entryFrom(event: GuildEvent): ActivityEntry | null {
	const {
		at,
		by,
		contract,
		drop,
		giveaway,
		id,
		items,
		kind,
		level,
		medal,
		player,
	} = event;
	if (kind === "contract_done") {
		return contract && medal
			? { at, contract, id, kind: "medal", medal }
			: null;
	}
	if (kind === "level") {
		const unlock = level ? unlockAt(level) : null;
		return level && unlock
			? { at, id, kind, level, unlock: unlock.label }
			: null;
	}
	if (!player) {
		return null;
	}
	switch (kind) {
		case "joined":
			return { at, by, id, kind, player, via: event.via };
		case "kicked":
		case "promoted":
		case "demoted":
		case "post_removed":
			return { at, by, id, kind, player };
		case "picked":
			return contract ? { at, contract, id, kind, player } : null;
		case "giveaway":
		case "giveaway_won":
			return giveaway ? { at, giveaway, id, kind, player } : null;
		case "pool_added":
			return items?.length ? { at, id, items, kind, player } : null;
		case "drop":
			return drop
				? { at, how: drop.how, id, item: drop.item, kind, player }
				: null;
		default:
			return { at, id, kind, player };
	}
}

export const activityFrom = (events: readonly GuildEvent[]): ActivityEntry[] =>
	events.flatMap((event) => entryFrom(event) ?? []);
