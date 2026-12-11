// Game catalogue backfill (docs/game/ARCHITECTURE.md §11.3, §17). Run once
// after the legacy MySQL → MongoDB migration (packages/migrate), and again
// whenever a corrected dump is re-imported; every step is idempotent.
//
//   DATABASE_URL=mongodb://… bun run --cwd apps/server game:backfill [--dry-run]
//
// Steps (per domain, under services/game/<domain>/import.ts):
//   quests-law            Quest legacyExtra → GameQuestDef + Quest.filter;
//                         team-mission rows the `mission` name clash sent to
//                         mvm_mission_completions → GameMissionDef
//   challenges-contracts  job / job_task / challenge_community legacyExtra →
//                         Contract text, GameContractMeta, ContractTask law data,
//                         GameCommunityLaw; Challenge.filter
// `welcome`, `file`, `job_reward`, `bounty` and `law_spawn` need no backfill:
// their `*LegacyTableMap` entries in @hype/db route them to the game models.
import { mongoose } from "@hype/db";

import { importContractDefs } from "../src/services/game/challenges-contracts/import";
import {
	importMissionDefs,
	importQuestDefs,
	MISPLACED_TEAM_MISSION_FILTER,
} from "../src/services/game/quests-law/import";

const url = process.env.DATABASE_URL;
if (!url) {
	console.error("game-backfill: DATABASE_URL is not set");
	process.exit(2);
}
const dryRun = process.argv.includes("--dry-run");

await mongoose.connect(url, { autoIndex: false });
try {
	if (dryRun) {
		const quests = await mongoose.connection
			.collection("quests")
			.countDocuments({ legacyExtra: { $type: "object" } });
		const contracts = await mongoose.connection
			.collection("contracts")
			.countDocuments({ legacyExtra: { $type: "object" } });
		const missions = await mongoose.connection
			.collection("mvm_mission_completions")
			.countDocuments(MISPLACED_TEAM_MISSION_FILTER);
		console.log(
			JSON.stringify({
				dryRun: true,
				legacyContracts: contracts,
				legacyQuests: quests,
				legacyTeamMissions: missions,
			})
		);
	} else {
		const quests = await importQuestDefs();
		const missions = await importMissionDefs();
		const contracts = await importContractDefs();
		console.log(JSON.stringify({ contracts, missions, quests }, null, 2));
	}
} finally {
	await mongoose.disconnect();
}
