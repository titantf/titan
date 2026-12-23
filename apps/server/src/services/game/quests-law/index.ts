// Game domain: quests-law — owned by the quests-law domain (docs/game/ARCHITECTURE.md §15.2).
//
// Registers (called once by ../index.ts, after the foundation):
// - events `quests.pin`, `quests.replace` (imm), `quests.report` and the
//   server-scoped `teamcontracts.start` and `teamcontracts.complete` [value]
//   (Team Contracts, #1251, ./team-contract-runs.ts), plus the events they
//   replace, kept until every server has the new plugin: `missions.complete`,
//   `sidequests.start` and `sidequests.complete` [value];
// - counter prefixes `quest` (progress, completion, rewards, drop check) and
//   `mission` (team mission contributions, audit);
// - the reward kernel's `battlepassXp` handler (level-up loop + level items);
// - the quest drop check on `session.start` (chained after the foundation's
//   handler, same transaction);
// - snapshot sections `quests` (private) and `battlepass` (public) with rev
//   watches on the website-side collections, and the server section `law`.
//
// Exported for other domains (§15.2): `alterQuest(ctx, userId)` (store's
// Quest Alter consumable resets the replace cooldown).
import {
	BattlepassSectionSchema,
	LawServerSectionSchema,
	missionsComplete,
	QuestsSectionSchema,
	questsPin,
	questsReplace,
	questsReport,
	sidequestsComplete,
	sidequestsStart,
	teamcontractsComplete,
	teamcontractsStart,
} from "@hype/game-contract";

import {
	registerCounterPrefix,
	registerEvent,
	registerRevWatch,
	registerServerSection,
	registerSnapshotSection,
} from "../core/registry";
import { registerRewardHandler } from "../core/rewards";
import { grantBattlepassXp, loadBattlepassSection } from "./battlepass";
import { loadLawServerSection } from "./catalog";
import { applyMissionCounters, completeMission } from "./missions";
import {
	applyQuestCounters,
	loadQuestsSection,
	pinQuest,
	replaceQuest,
	reportQuest,
} from "./quests";
import { chainSessionStartDropCheck } from "./session-hook";
import { completeSideQuest, startSideQuest } from "./sidequests";
import { completeTeamContract, startTeamContract } from "./team-contract-runs";

export { alterQuest } from "./quests";

const idKey = (doc: Record<string, unknown>) => {
	const userId = doc.userId ? String(doc.userId) : undefined;
	const steamId = typeof doc.steamId === "string" ? doc.steamId : undefined;
	return userId || steamId ? { steamId, userId } : null;
};

let registered = false;

/** Register the quests-law domain's handlers. */
export function register(): void {
	if (registered) {
		return;
	}
	registered = true;

	registerEvent(questsPin, (ctx, payload) => pinQuest(ctx, payload));
	registerEvent(questsReplace, (ctx, payload) => replaceQuest(ctx, payload));
	registerEvent(questsReport, (ctx, payload) => reportQuest(ctx, payload));
	registerEvent(missionsComplete, (ctx, payload) =>
		completeMission(ctx, payload)
	);
	registerEvent(sidequestsStart, (ctx, payload) =>
		startSideQuest(ctx, payload)
	);
	registerEvent(sidequestsComplete, (ctx, payload) =>
		completeSideQuest(ctx, payload)
	);
	registerEvent(teamcontractsStart, (ctx, payload) =>
		startTeamContract(ctx, payload)
	);
	registerEvent(teamcontractsComplete, (ctx, payload) =>
		completeTeamContract(ctx, payload)
	);

	registerCounterPrefix("quest", applyQuestCounters);
	registerCounterPrefix("mission", (ctx, entries) =>
		applyMissionCounters(ctx, entries)
	);

	registerRewardHandler("battlepassXp", grantBattlepassXp);
	chainSessionStartDropCheck();

	registerSnapshotSection("quests", {
		load: ({ profile, steamId, userId }) => {
			if (!userId) {
				return Promise.resolve(null);
			}
			return loadQuestsSection(
				{ steamId, userId },
				(profile?.stats ?? null) as { questsCompleted?: number } | null
			);
		},
		schema: QuestsSectionSchema,
	});
	registerSnapshotSection("battlepass", {
		load: ({ userId }) => loadBattlepassSection(userId),
		schema: BattlepassSectionSchema,
	});
	registerServerSection("law", {
		load: () => loadLawServerSection(),
		schema: LawServerSectionSchema,
	});

	// Website-side changes (quest pages, campaigns, battle pass) reach the game.
	registerRevWatch({
		collection: "quest_inventory",
		keyOf: idKey,
		sections: ["quests"],
	});
	registerRevWatch({
		collection: "game_quest_states",
		keyOf: idKey,
		sections: ["quests"],
	});
	registerRevWatch({
		collection: "battlepass_progress",
		keyOf: idKey,
		sections: ["battlepass"],
	});
	registerRevWatch({
		collection: "profiles",
		fields: ["stats"],
		keyOf: idKey,
		sections: ["quests"],
	});
}
