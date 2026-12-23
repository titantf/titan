// Domain contract: quests-law — owned by the quests-law domain (ARCHITECTURE.md §15.2).
//
// Quests, the law (objective) engine catalogue, the battle pass and team
// missions (§6, §12, §13 "quests-law"):
// - events `quests.pin`, `quests.replace` (imm), `quests.report` and the
//   server-scoped `missions.complete` [value], `sidequests.start` and
//   `sidequests.complete` [value] (side quests: ./quests-law-sidequests.ts),
//   replaced by `teamcontracts.start` and `teamcontracts.complete` [value],
//   the one team contract system (./quests-law-team-contracts.ts);
// - counters `quest:<playerQuestId>` (progress, completion + rewards server-side;
//   `quest:drop` is the periodic drop-check tick) and `mission:<missionKey>:<team>`
//   (team mission tally, audit only);
// - snapshot sections `quests` (private) and `battlepass` (public), server
//   section `law` (module catalogue + mission pool revs);
// - read endpoints `GET /law/modules`, `GET /missions/pool`, `GET /battlepass/:campaign`.
//
// The quest drop check is server-side (no `quests.dropCheck` event): it runs in
// the `quest:` counter handler and on `session.start`, idempotent by
// `GameQuestState.lastDropAt`.
//
// After changing this file run `bun run game:gen-sp` and `bun run game:gen-docs`.
import { z } from "zod";

import { cleanString, ObjectIdString, SteamId64, UnixSeconds } from "../common";
import { LAW_AMOUNT_CODES, LawFilterSchema } from "../law";
import {
	defineCounterPrefix,
	defineEvent,
	defineSection,
	defineServerSection,
} from "../registry";

export * from "./quests-law-scale";
export * from "./quests-law-sidequests";
export * from "./quests-law-team-contracts";

/** Domain key. */
export const questsLawDomain = "quests-law" as const;

/* --------------------------------- tuning --------------------------------- */

/** Quest rules (legacy `titan/quest/*`). */
export const QUESTS = {
	/** Active quests per player (legacy MAX_QUESTS). */
	maxActive: 5,
	/** A new quest drops every 3 h (legacy `Timer_DropQuests`, 10 800 s). */
	dropIntervalSeconds: 10_800,
	/** One self-service replace every 6 h (legacy 21 600 s; a Quest Alter resets it). */
	replaceCooldownSeconds: 21_600,
	/** `Quest.reward` value of a HARD quest (legacy `quest_reward = 10`; the HARD label). */
	hardReward: 10,
	/**
	 * `Quest.reward` value of the NORMAL completion tier without a battle pass
	 * (legacy `StrEqual(reward, "5")`); every other value pays the HARD tier.
	 */
	normalReward: 5,
	/** Quests per milestone track (menu "O — O — O — O — O — O — [ ? ]"). */
	milestoneSize: 6,
	/** Completion rewards while the player progresses an active battle pass. */
	battlepass: { xp: 250 },
	/** Completion rewards without an active battle pass (normal / HARD). */
	normal: { gems: 100, xp: 2000 },
	hard: { gems: 200, xp: 4000 },
} as const;

/** Battle pass rules (legacy `titan/variable/player.sp:184-187`). */
export const BATTLEPASS = {
	/** Highest level when the campaign has no reward track. */
	defaultMaxLevel: 101,
	xpPerLevel: 100,
	/** Battle-pass XP per single grant (plausibility; quests grant 5/10). */
	maxGrant: 1000,
} as const;

/** Team missions ("Team Contracts", legacy `titan/mission/*`). */
export const MISSIONS = {
	/** Objectives per mission (legacy MAX_MISSIONS). */
	maxObjectives: 3,
	/** Seconds a mission runs before it expires (legacy MAX_MISSION_TIME). */
	maxSeconds: 1500,
	/** Connected humans needed for the periodic draw (legacy MINPLAYERS_MISSION). */
	minPlayers: 6,
	/** Minimum seconds between two rewarded missions on one server. */
	minIntervalSeconds: 1800,
	/** Goals (single points, scoring playing-to) scale with the humans: `MISSION_SCALE`. */
	/** Base XP per winner (boosted server-side) + one random item. */
	rewardXp: 3500,
} as const;

/** `quest:*` caps per minute of counter window (plus one minute of burst). */
export const QUEST_COUNTER_RATES = { amount: 50_000, count: 120 } as const;

export type LawModuleClass = "amount" | "count";

export const lawModuleClass = (code: string): LawModuleClass =>
	(LAW_AMOUNT_CODES as readonly string[]).includes(code) ? "amount" : "count";

/** Law module codes: lower-case words (`kill`, `collect_item`, …). */
export const LawCode = z
	.string()
	.min(1)
	.max(64)
	.regex(/^[a-z0-9_]+$/, "Invalid law code");

/* -------------------------------- counters -------------------------------- */

/** Counter key that triggers the periodic drop check (no progress). */
export const QUEST_DROP_KEY = "quest:drop";

export const questCounterPrefix = defineCounterPrefix({
	description:
		"Quest progress (`quest:<playerQuestId>`, the PlayerQuest id from the `quests` section). Progress `+= delta`, capped at the goal and by the module class (§9.3: amount modules 50 000/min, count modules 120/min, clamped per key). Reaching the goal completes the quest once: `stats.questsCompleted += 1`, rewards through the kernel (250 XP + battle-pass XP while an active campaign is below its max level, else 2 000/4 000 XP + 100/200 gems), notice `quests.completed`. Keys of quests that are not the player's active quests are ignored. `quest:drop` (delta ignored) is the 5-minute drop-check tick; every `quest:` batch also runs the drop check (one quest every 3 h while < 5 are active; retired quests are replaced).",
	domain: "quests-law",
	examples: ["quest:6717a1b2c3d4e5f601234567", "quest:drop"],
	ownedId: true,
	prefix: "quest",
});

export const missionCounterPrefix = defineCounterPrefix({
	cap: { burst: 50_000, perDay: 50_000_000, perMinute: 50_000 },
	description:
		"Team mission contribution (`mission:<missionKey>:<red|blue>`): points this player added to its team's tally of the running mission. Audit only (summed per player in `GameMissionTally`); the rewards come from `missions.complete`.",
	domain: "quests-law",
	examples: ["mission:m-1761140000:red", "mission:m-1761140000:blue"],
	prefix: "mission",
});

/* --------------------------------- events --------------------------------- */

export const questsPin = defineEvent({
	class: "progress",
	description:
		"Pin or unpin one of the player's active quests (shown first on the HUD). Rejected `NOT_FOUND` when the quest is not one of the player's active quests.",
	domain: "quests-law",
	emitters: ["titan-quests"],
	limits: { perPlayerPerMinute: 30 },
	payload: z.object({ pinned: z.boolean(), playerQuestId: ObjectIdString }),
	result: z.object({ pinned: z.boolean(), playerQuestId: ObjectIdString }),
	type: "quests.pin",
});

export const QuestReplaceMode = z.enum(["same", "different"]);

export const QuestSummarySchema = z.object({
	description: z.string(),
	goal: z.number().int(),
	hard: z.boolean(),
	id: ObjectIdString,
	questId: ObjectIdString,
});
export type QuestSummary = z.infer<typeof QuestSummarySchema>;

export const questsReplace = defineEvent({
	class: "progress",
	description:
		"Replace one active quest with a random quest of the same or of a different gamemode (`Quest` type of `GameQuestDef`), at most once per 6 h (`COOLDOWN`; a Quest Alter consumable resets the cooldown). Picks among enabled quests the player does not hold; `NO_QUEST_AVAILABLE` when none fits (nothing is removed then).",
	domain: "quests-law",
	emitters: ["titan-quests"],
	immediate: true,
	limits: { perPlayerPerMinute: 10 },
	payload: z.object({ mode: QuestReplaceMode, playerQuestId: ObjectIdString }),
	result: z.object({
		quest: QuestSummarySchema,
		replacedId: ObjectIdString,
		replaceAvailableAt: UnixSeconds,
	}),
	type: "quests.replace",
});

export const questsReport = defineEvent({
	class: "progress",
	description:
		"Report a quest that is too hard, too easy or broken (`!rq <message>`). Stored as a `QuestReport` (text cleaned server-side) for the website's reported-quests view.",
	domain: "quests-law",
	emitters: ["titan-quests"],
	limits: { perPlayerPerMinute: 3 },
	payload: z.object({
		message: cleanString(256).refine((s) => s.length > 0, "Empty message"),
		questId: ObjectIdString,
	}),
	result: z.object({ reportId: ObjectIdString }),
	type: "quests.report",
});

export const MissionTeam = z.enum(["red", "blue"]);

/** Humans a mission can report (TF2 MAXPLAYERS). */
const MISSION_MAX_HUMANS = 101;

export const MissionCompletePayload = z
	.object({
		/**
		 * Final goals (`MISSION_SCALE`): single mode one per objective in the
		 * order of `objectives`, scoring mode one value, the playing-to score.
		 * Sent together with `peakHumans`; plugins from before goal scaling send
		 * neither (accepted with the fixed pool goals during the rollout).
		 */
		goals: z
			.array(z.number().int().min(1).max(1_000_000_000))
			.min(1)
			.max(MISSIONS.maxObjectives)
			.optional(),
		/** Plugin-generated id of this mission run (`m-<unix>-<rand>`), unique per server. */
		missionKey: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/, "Invalid key"),
		mode: z.enum(["single", "scoring"]),
		/** `GameMissionDef.key` of each objective (from `GET /missions/pool`). */
		objectives: z
			.array(z.string().regex(/^[A-Za-z0-9_-]{1,64}$/))
			.min(1)
			.max(MISSIONS.maxObjectives),
		/** Peak humans on RED/BLU during the run that the final `goals` are based on. */
		peakHumans: z.number().int().min(0).max(MISSION_MAX_HUMANS).optional(),
		/** Unix seconds the mission started (bounds the run to `maxSeconds`). */
		startedAt: UnixSeconds,
		team: MissionTeam,
		/** Humans of the winning team at completion (each must be present). */
		winners: z.array(SteamId64).min(1).max(64),
	})
	.refine((p) => (p.goals === undefined) === (p.peakHumans === undefined), {
		message: "goals and peakHumans go together",
		path: ["goals"],
	})
	.refine(
		(p) =>
			p.goals === undefined ||
			p.goals.length === (p.mode === "scoring" ? 1 : p.objectives.length),
		{
			message: "One goal per objective (single) or one playing-to (scoring)",
			path: ["goals"],
		}
	)
	.refine((p) => new Set(p.winners).size === p.winners.length, {
		message: "Duplicate winner",
		path: ["winners"],
	})
	.refine((p) => new Set(p.objectives).size === p.objectives.length, {
		message: "Duplicate objective",
		path: ["objectives"],
	});
export type MissionCompletePayload = z.infer<typeof MissionCompletePayload>;

export const MissionRewardSchema = z.object({
	itemId: ObjectIdString.nullable(),
	itemName: z.string(),
	itemQuality: z.string(),
	steamId: SteamId64,
	xp: z.number().int().min(0),
});

export const missionsComplete = defineEvent({
	class: "value",
	description:
		"A team mission (Team Contract) was won. Server-scoped. Each winner (present on this server) gets 3 500 base XP (boosted server-side) and one random item (fair RNG: 1 in 5 a priced item of a rolled rarity, else a consumable) through the reward kernel. At most one rewarded mission per server every 30 min (`TOO_SOON`), objectives must be enabled pool entries (`UNKNOWN_OBJECTIVE`), the run may not last longer than `MISSIONS.maxSeconds` (`EXPIRED`) and non-dev servers need `MISSIONS.minPlayers` open sessions (`NOT_ENOUGH_PLAYERS`). With `goals` and `peakHumans` (`MISSION_SCALE`), every goal must be at least the formula's goal for the larger of `peakHumans` and the server's own session peak during the run (sessions count `joinSeconds` after their start, up to `raiseIntervalSeconds` before completion) minus `sessionSlack` (`GOAL_TOO_LOW`); a payload without both is accepted with the fixed pool goals until every server runs the scaling plugin.",
	domain: "quests-law",
	emitters: ["titan-missions"],
	limits: { perServerPerMinute: 2 },
	payload: MissionCompletePayload,
	referencedPlayers: (p) => p.winners,
	result: z.object({
		rewards: z.array(MissionRewardSchema),
		runId: ObjectIdString,
	}),
	serverScoped: true,
	type: "missions.complete",
});

/* -------------------------------- sections -------------------------------- */

export const QuestRewardSchema = z.object({
	/** Battle-pass XP (0 without an active battle pass). */
	battlepassXp: z.number().int().min(0),
	gems: z.number().int().min(0),
	/** Base XP (boosted server-side). */
	xp: z.number().int().min(0),
});
export type QuestReward = z.infer<typeof QuestRewardSchema>;

export const QuestItemSchema = z.object({
	/** Law module code the quest tracks (`kill`, `damage`, …). */
	code: z.string(),
	description: z.string(),
	/** Normalised LawFilter, null when the quest has no filter. */
	filter: LawFilterSchema.nullable(),
	goal: z.number().int().min(1),
	hard: z.boolean(),
	/** PlayerQuest id (the `quest:<id>` counter key). */
	id: ObjectIdString,
	pinned: z.boolean(),
	progress: z.number().int().min(0),
	questId: ObjectIdString,
	receivedAt: UnixSeconds.nullable(),
	reward: QuestRewardSchema,
});
export type QuestItem = z.infer<typeof QuestItemSchema>;

export const QuestsSectionSchema = z.object({
	/** Career completed quests (`Profile.stats.questsCompleted`). */
	completed: z.number().int().min(0),
	items: z.array(QuestItemSchema).max(QUESTS.maxActive),
	lastCompletedAt: UnixSeconds.nullable(),
	/** Completions in the current milestone track (0..milestoneSize-1). */
	milestone: z.number().int().min(0),
	/** When the next quest drops (null: at the next check). */
	nextDropAt: UnixSeconds.nullable(),
	/** When a self-service replace is available again (null: now). */
	replaceAvailableAt: UnixSeconds.nullable(),
});
export type QuestsSection = z.infer<typeof QuestsSectionSchema>;

export const questsSection = defineSection({
	description:
		"Active quests (≤ 5, oldest first) with goal, progress, pin, HARD flag, reward preview and the normalised law filter; drop/replace timers, last completion and milestone.",
	domain: "quests-law",
	name: "quests",
	schema: QuestsSectionSchema,
	visibility: "private",
});

export const BattlepassSectionSchema = z.object({
	campaign: z
		.object({ endsAt: UnixSeconds, name: z.string(), slug: z.string() })
		.nullable(),
	level: z.number().int().min(0),
	maxLevel: z.number().int().min(0),
	xp: z.number().int().min(0),
	xpPerLevel: z.number().int().min(1),
});
export type BattlepassSection = z.infer<typeof BattlepassSectionSchema>;

export const battlepassSection = defineSection({
	description:
		"Battle pass of the active campaign: level, XP inside the level, XP per level and max level (campaign null when none runs).",
	domain: "quests-law",
	name: "battlepass",
	schema: BattlepassSectionSchema,
	visibility: "public",
});

export const LawServerSectionSchema = z.object({
	/** Missions in the pool (enabled `GameMissionDef`). */
	missions: z.number().int().min(0),
	/** Rev of the mission pool (refetch `GET /missions/pool` when it changes). */
	missionsRev: z.string(),
	/** Law modules in the catalogue. */
	modules: z.number().int().min(0),
	/** Rev of the law module catalogue (refetch `GET /law/modules` when it changes). */
	rev: z.string(),
});
export type LawServerSection = z.infer<typeof LawServerSectionSchema>;

export const lawServerSection = defineServerSection({
	description:
		"Law module catalogue and mission pool revisions (plugins refetch `GET /law/modules` / `GET /missions/pool` when they change).",
	domain: "quests-law",
	name: "law",
	schema: LawServerSectionSchema,
});

/* ------------------------------ read endpoints ------------------------------ */

export const LawModuleSchema = z.object({
	class: z.enum(["amount", "count"]),
	code: z.string(),
	description: z.string(),
	id: ObjectIdString,
	special: z.string(),
});

export const LawModulesResponseSchema = z.object({
	items: z.array(LawModuleSchema),
	rev: z.string(),
});
export type LawModulesResponse = z.infer<typeof LawModulesResponseSchema>;

export const MissionPoolQuery = z.object({
	/** Gamemode categories of the server (`Co-Op`, `PvP`, `Boss`, `Zombie`), comma separated. */
	categories: z
		.string()
		.max(128)
		.regex(/^[A-Za-z0-9 ,_-]*$/)
		.default(""),
	/** Server type / hostname without region (legacy `g_sHostname_NoRegion`). */
	gamemode: z
		.string()
		.max(64)
		.regex(/^[A-Za-z0-9 _.-]*$/)
		.default(""),
	map: z
		.string()
		.max(128)
		.regex(/^[A-Za-z0-9_.-]*$/)
		.default(""),
	/** What the map is played for (`MAP_OBJECTIVES`), "" when not known: drops missions it can't have. */
	objective: z
		.string()
		.max(16)
		.regex(/^[a-z]*$/)
		.default(""),
});

export const MissionDefSchema = z.object({
	code: z.string(),
	filter: LawFilterSchema.nullable(),
	key: z.string(),
	name: z.string(),
	/** Points the team needs (single-objective mode). */
	points: z.number().int().min(1),
	/** Team score per completion (scoring mode; 0 = not usable for scoring). */
	score: z.number().int().min(0),
});
export type MissionDef = z.infer<typeof MissionDefSchema>;

export const MissionPoolResponseSchema = z.object({
	items: z.array(MissionDefSchema),
	rev: z.string(),
});
export type MissionPoolResponse = z.infer<typeof MissionPoolResponseSchema>;

export const BattlepassTrackSchema = z.object({
	campaign: z.object({
		endsAt: UnixSeconds,
		name: z.string(),
		slug: z.string(),
		startsAt: UnixSeconds,
	}),
	levels: z.array(
		z.object({
			items: z.array(
				z.object({ id: ObjectIdString, name: z.string(), quality: z.string() })
			),
			level: z.number().int().min(0),
		})
	),
	maxLevel: z.number().int().min(0),
	xpPerLevel: z.number().int().min(1),
});
export type BattlepassTrack = z.infer<typeof BattlepassTrackSchema>;
