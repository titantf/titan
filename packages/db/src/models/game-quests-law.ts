// Game domain models: quests-law — owned by the quests-law game domain
// (docs/game/ARCHITECTURE.md §15.2). Wiring in ./index.ts is pre-done.
//
// The quest, campaign and battle-pass definitions stay in the progression
// package (`Quest`, `PlayerQuest`, `QuestReport`, `Campaign`,
// `BattlepassReward`, `BattlepassProgress`) and law modules in challenges
// (`LawModule`). These models only add what the game needs next to them:
//
// - GameQuestDef: the game side of a `Quest` (legacy `quest.law_module`,
//   `quest_type`, `quest_removed`): which law module code it tracks, its
//   gamemode category (replace "same/different gamemode") and whether it is
//   retired (active copies are replaced by the drop check).
// - GameQuestState: per-player quest timers (legacy `user.quest_lastdrop`,
//   `quest_lastreplace`, `quest_lastcompleted`, `quest_milestone`).
// - GameMissionDef: the team mission pool (legacy `mission` team-contract table,
//   NOT the stats `mission` MvM-completion table).
// - GameMissionRun: rewarded missions (one per `missionKey` and server).
// - GameMissionTally: per-player contribution to a mission run (audit only).
// - GameSideQuestRun: team contracts (one per `runKey` and server), running or
//   ended, with the contributors that were paid.
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId, Mixed } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* GameQuestDef — law module + gamemode of a Quest.                            */
/* -------------------------------------------------------------------------- */
const gameQuestDefSchema = new Schema(
	{
		/** Law module code (`kill`, `damage`, …), denormalised from `LawModule.code`. */
		code: { required: true, trim: true, type: String },
		lawModuleId: { ref: "LawModule", type: ObjectId }, // quest.law_module
		questId: { ref: "Quest", required: true, type: ObjectId, unique: true },
		/** Retired quests leave the pool; active copies are replaced by the drop check. */
		retired: { default: false, type: Boolean }, // quest.quest_removed
		/** Gamemode category (legacy `quest_type`), used by "replace with same/different gamemode". */
		type: { default: "", trim: true, type: String }, // quest.quest_type
	},
	{ collection: "game_quest_defs", timestamps: true }
);
gameQuestDefSchema.index({ retired: 1, type: 1 });

export const GameQuestDefModel = defineModel(
	"GameQuestDef",
	gameQuestDefSchema
);
export type GameQuestDef = InferSchemaType<typeof gameQuestDefSchema>;

/* -------------------------------------------------------------------------- */
/* GameQuestState — per-player quest timers.                                   */
/* -------------------------------------------------------------------------- */
const gameQuestStateSchema = new Schema(
	{
		/** Last quest drop (null: never; the next check drops). */
		lastDropAt: { default: null, type: Date }, // user.quest_lastdrop
		lastCompletedAt: { default: null, type: Date }, // user.quest_lastcompleted
		/** Last self-service replace (null: available; a Quest Alter resets it). */
		lastReplaceAt: { default: null, type: Date }, // user.quest_lastreplace
		/** Completions in the current milestone track. */
		milestone: { default: 0, min: 0, type: Number }, // user.quest_milestone
		steamId: { type: String },
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
	},
	{ collection: "game_quest_states", timestamps: true }
);
gameQuestStateSchema.index({ steamId: 1 });

export const GameQuestStateModel = defineModel(
	"GameQuestState",
	gameQuestStateSchema
);
export type GameQuestState = InferSchemaType<typeof gameQuestStateSchema>;

/* -------------------------------------------------------------------------- */
/* GameMissionDef — team mission pool (legacy `mission` team contracts).       */
/* -------------------------------------------------------------------------- */
const gameMissionDefSchema = new Schema(
	{
		...legacyField, // id
		/** Law module code, denormalised from `LawModule.code`. */
		code: { required: true, trim: true, type: String },
		enabled: { default: true, type: Boolean }, // enabled
		/** Normalised LawFilter (legacy `law_parameters`). */
		filter: { type: Mixed },
		/** Gamemode tags (legacy `gamemode`: "Co-Op", "PvP", "Boss", "Zombie", "All" or a server type). */
		gamemode: { default: "", trim: true, type: String }, // gamemode
		/** Stable key used by the plugin (`missions.complete.objectives`). */
		key: { required: true, trim: true, type: String, unique: true },
		lawModuleId: { ref: "LawModule", type: ObjectId }, // law_module
		/** Map substring ("" = any map). */
		map: { default: "", trim: true, type: String }, // map
		name: { required: true, trim: true, type: String }, // name
		points: { default: 1, min: 1, type: Number }, // points
		score: { default: 0, min: 0, type: Number }, // score
	},
	{ collection: "game_mission_defs", timestamps: true }
);
gameMissionDefSchema.plugin(legacyPlugin);
gameMissionDefSchema.index({ enabled: 1 });

export const GameMissionDefModel = defineModel(
	"GameMissionDef",
	gameMissionDefSchema
);
export type GameMissionDef = InferSchemaType<typeof gameMissionDefSchema>;

/* -------------------------------------------------------------------------- */
/* GameMissionRun — a rewarded team mission.                                   */
/* -------------------------------------------------------------------------- */
const gameMissionRunSchema = new Schema(
	{
		completedAt: { required: true, type: Date },
		/** GameEvent that rewarded it. */
		gameEventId: { ref: "GameEvent", required: true, type: ObjectId },
		missionKey: { required: true, type: String },
		mode: { enum: ["single", "scoring"], required: true, type: String },
		objectives: { default: [], type: [String] },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		startedAt: { required: true, type: Date },
		team: { enum: ["red", "blue"], required: true, type: String },
		winners: { default: [], type: [String] },
	},
	{ collection: "game_mission_runs", timestamps: true }
);
gameMissionRunSchema.index({ missionKey: 1, serverId: 1 }, { unique: true });
gameMissionRunSchema.index({ serverId: 1, completedAt: -1 });

export const GameMissionRunModel = defineModel(
	"GameMissionRun",
	gameMissionRunSchema
);
export type GameMissionRun = InferSchemaType<typeof gameMissionRunSchema>;

/* -------------------------------------------------------------------------- */
/* GameMissionTally — per-player contribution (`mission:*` counters).          */
/* -------------------------------------------------------------------------- */
const gameMissionTallySchema = new Schema(
	{
		missionKey: { required: true, type: String },
		points: { default: 0, min: 0, type: Number },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		steamId: { required: true, type: String },
		team: { enum: ["red", "blue"], required: true, type: String },
	},
	{ collection: "game_mission_tallies", timestamps: true }
);
gameMissionTallySchema.index(
	{ serverId: 1, missionKey: 1, steamId: 1, team: 1 },
	{ unique: true }
);
// Audit only: kept 30 days.
gameMissionTallySchema.index(
	{ updatedAt: 1 },
	{ expireAfterSeconds: 30 * 86_400 }
);

export const GameMissionTallyModel = defineModel(
	"GameMissionTally",
	gameMissionTallySchema
);
export type GameMissionTally = InferSchemaType<typeof gameMissionTallySchema>;

/* -------------------------------------------------------------------------- */
/* GameSideQuestRun: a team contract run, running until `endsAt` or ended.    */
/* The name is from when these were side quests (#865); since #1251 every     */
/* team contract is one of these rows.                                        */
/* -------------------------------------------------------------------------- */
const gameSideQuestRunSchema = new Schema(
	{
		/** Ended at (null while it runs). */
		completedAt: { default: null, type: Date },
		completeEventId: { ref: "GameEvent", type: ObjectId },
		/** Humans of the owner team that helped (SteamID64). */
		contributors: { default: [], type: [String] },
		/** When the quest's clock runs out. */
		endsAt: { required: true, type: Date },
		/** What the team has to do, as shown in game. */
		goal: { default: "", type: String },
		kind: {
			enum: [
				"escort",
				"protect",
				"defend",
				"destroy",
				"capture",
				"extract",
				"line",
				"crits",
				"noupgrades",
				"giant",
				"money",
				"buster",
				"medic",
				"nest",
				"hotzone",
				"crate",
				"wanted",
				"king",
				"wager",
				"pumpkin",
				"goldrush",
				"ducks",
				"heist",
				"cart",
				"defuse",
				"tank",
				"sniper",
				"supply",
				"laststand",
				"fort",
				// The old random events and quick challenges (#1588, #1370).
				"target",
				"quiz",
				"typeword",
				"math",
				"mathlong",
				"class",
				"taunt",
				"build",
				"killtype",
				"pack",
				"memory",
				"seen",
				"unseen",
				"sentence",
				"reverse",
				// A team contract with law objectives (#1251), not a side quest.
				"goal",
			],
			required: true,
			type: String,
		},
		/** How a won goal contract was scored (#1251). */
		mode: { enum: ["single", "scoring"], type: String },
		/** `GameMissionDef.key` of a won goal contract's objectives (#1251). */
		objectives: { default: undefined, type: [String] },
		outcome: { default: null, enum: ["won", "failed"], type: String },
		/** Contributors that got the XP (the hourly cap leaves some out). */
		paid: { default: [], type: [String] },
		runKey: { required: true, type: String },
		serverId: { ref: "GameServer", required: true, type: ObjectId },
		startedAt: { required: true, type: Date },
		startEventId: { ref: "GameEvent", type: ObjectId },
		/** "both" for a race (#941) until a team wins it. */
		team: { enum: ["red", "blue", "both"], required: true, type: String },
		/** Base XP per paid contributor. */
		xp: { default: 0, min: 0, type: Number },
	},
	{ collection: "game_side_quest_runs", timestamps: true }
);
gameSideQuestRunSchema.index({ runKey: 1, serverId: 1 }, { unique: true });
gameSideQuestRunSchema.index({ completedAt: 1, endsAt: -1 });
gameSideQuestRunSchema.index({ paid: 1, completedAt: -1 });
// The last won goal contract of a server (its 30 minute spacing).
gameSideQuestRunSchema.index({ serverId: 1, kind: 1, completedAt: -1 });

export const GameSideQuestRunModel = defineModel(
	"GameSideQuestRun",
	gameSideQuestRunSchema
);
export type GameSideQuestRun = InferSchemaType<typeof gameSideQuestRunSchema>;
