// Registers group contracts (titantf/titan#196) with the game API: the counter
// prefix `groupquest`, the two `groupQuests` sections, and what makes a player's
// section stale. Called once by ./index.ts.
import {
	GroupQuestsSectionSchema,
	GroupQuestsServerSectionSchema,
} from "@hype/game-contract";

import {
	registerCounterPrefix,
	registerRevWatch,
	registerServerSection,
	registerSnapshotSection,
} from "../core/registry";
import { applyGroupQuestCounters } from "./group-counters";
import {
	loadGroupQuestsSection,
	loadGroupQuestsServerSection,
} from "./group-section";

const steamKey = ({ steamId }: Record<string, unknown>) =>
	typeof steamId === "string" ? { steamId } : null;

export function registerGroupQuests(): void {
	registerCounterPrefix("groupquest", applyGroupQuestCounters);
	registerServerSection("groupQuests", {
		load: ({ server }) => loadGroupQuestsServerSection(server._id),
		schema: GroupQuestsServerSectionSchema,
	});
	registerSnapshotSection("groupQuests", {
		load: ({ server, steamId, userId }) =>
			userId
				? loadGroupQuestsSection({ steamId, userId }, server._id)
				: Promise.resolve(null),
		schema: GroupQuestsSectionSchema,
	});

	// A payout. The points themselves come from the game, which knows them.
	registerRevWatch({
		collection: "game_group_quest_parts",
		fields: ["settledAt"],
		keyOf: steamKey,
		sections: ["groupQuests"],
	});
	// Somebody leads a party now. Members read it when they open the menu.
	registerRevWatch({
		collection: "parties",
		fields: ["leaderSteamId"],
		keyOf: ({ leaderSteamId }) => steamKey({ steamId: leaderSteamId }),
		sections: ["groupQuests"],
	});
}
