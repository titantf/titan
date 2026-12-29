/**
 * The contracts hub (`GET /api/progression/hub` and its actions): jobs, side
 * contracts, class contracts and quests as one list of contracts. Times are
 * ISO strings from the server clock, money is integer cents. Clocks and
 * estimates: `./contract-time`. The zod schemas are the wire contract (the
 * API documents and tests its answers with them); the types are inferred.
 */
import { z } from "zod";

import { EntryFeeSchema } from "./contract-entry-fee";
import { LockNeedSchema } from "./contract-lock";
import {
	CLASS_TIERS,
	CONTRACT_CATEGORIES,
	QUEST_REPORT_MAX,
	QUEST_REPORT_REASONS,
} from "./contract-time";
import { HubViewResultSchema } from "./contracts-hub-view-schema";
import { DAILY_RARITIES } from "./daily-contract-rules";

export type {
	ClassTier,
	ContractCategory,
	QuestReportReason,
} from "./contract-time";

/* ------------------------------ Titan Law rule ------------------------------ */

export type TfClassName =
	| "scout"
	| "soldier"
	| "pyro"
	| "demoman"
	| "heavy"
	| "engineer"
	| "medic"
	| "sniper"
	| "spy";
export interface Compare {
	op: "eq" | "gte" | "lte";
	value: number;
}

interface IdSet {
	any?: number[];
	none?: number[];
}

interface NameSet {
	any?: string[];
	none?: string[];
}

export interface LawPlayerFilter {
	classes?: TfClassName[];
	conditions?: { all?: number[]; none?: number[] };
	state?: "alive" | "dead";
	teams?: ("red" | "blue" | "spectator")[];
	weaponClasses?: NameSet;
	weapons?: IdSet;
}

export interface LawTargetFilter extends LawPlayerFilter {
	distance?: Compare;
	/** A giant robot (miniboss flag or giant size), not by name (#812). */
	giant?: boolean;
	kind?: "robot" | "human";
	/** The target's model file, whole path or a part of it (#358). */
	model?: {
		caseSensitive: boolean;
		match: "exact" | "contains";
		value: string;
	};
	/** The target's size: 1 is a player (#358). */
	modelScale?: Compare;
	name?: { caseSensitive: boolean; match: "exact" | "contains"; value: string };
	sameTeam?: boolean;
	self?: boolean;
}

export interface LawMapRule {
	match: "exact" | "contains";
	pattern: string;
	wave?: number;
}

/**
 * The parameters of a rule: the normalised `LawFilter` of
 * `@hype/game-contract` (packages/game-contract/src/law.ts), as the game
 * snapshot sends it for quests and contract tasks. The server validates it
 * with that package's schema before it reaches the hub.
 */
export interface LawFilter {
	counts?: Partial<
		Record<
			| "blue"
			| "blueAlive"
			| "enemyTeam"
			| "enemyTeamAlive"
			| "red"
			| "redAlive"
			| "team"
			| "teamAlive"
			| "total"
			| "totalAlive",
			Compare
		>
	>;
	/** Critical hits only: the hit of a damage or kill event was critical. */
	crit?: true;
	damageTypes?: IdSet;
	gamemodes?: NameSet;
	killTypes?: IdSet;
	maps?: { any?: LawMapRule[]; none?: LawMapRule[] };
	/** complete_mission: won within this many seconds of wave 1 starting. */
	maxDuration?: number;
	/** Exactly `alive` players alive: everyone, your team or the other team. */
	placement?: { alive: number; scope: "all" | "my" | "other" };
	self?: LawPlayerFilter;
	startTimer?: { count: number; seconds: number };
	streak?: { kind: "onelife" | "oneround"; max: number };
	target?: LawTargetFilter;
	timer?: { count: number; seconds: number };
}

const lawFilterSchema = z.custom<LawFilter>(
	(value) => typeof value === "object" && value !== null
);

/** One Titan Law rule: a module and its parameters. */
export const LawRuleSchema = z.object({
	filter: lawFilterSchema.nullable(),
	/** Module code from the public list (`include/titan/law.inc`), e.g. `kill`. */
	module: z.string(),
	/** amount: adds a size (damage, healing). count: adds 1 per event. */
	moduleClass: z.enum(["amount", "count"]),
	/** What the module counts, from the public module list. */
	moduleDescription: z.string(),
});
export type LawRule = z.infer<typeof LawRuleSchema>;

/* -------------------------------- contracts --------------------------------- */

export const ContractCategorySchema = z.enum(CONTRACT_CATEGORIES);
export const ClassTierSchema = z.enum(CLASS_TIERS);

/**
 * job, side, class: contracts (one at a time). quest: a Titan Law quest (up
 * to 5). challenge: a challenge pack (its challenges are the tasks).
 */
export const ContractKindSchema = z.enum([
	...CONTRACT_CATEGORIES,
	"quest",
	"challenge",
]);
export type ContractKind = z.infer<typeof ContractKindSchema>;

/**
 * offered: on the board, not held by this player. locked: the player may not
 * take it yet (level, daily cap). complete: every task done, not claimed
 * (never charged). rewarded: claimed (quests: paid out). overdue: the grace
 * time ran out and the late fee was charged. expired: a side contract whose
 * timer ran out (no cost). abandoned: dropped.
 */
export const ContractStatusSchema = z.enum([
	"offered",
	"locked",
	"active",
	"complete",
	"rewarded",
	"abandoned",
	"overdue",
	"expired",
]);
export type ContractStatus = z.infer<typeof ContractStatusSchema>;

export const HubTaskSchema = z.object({
	/**
	 * Cents a bonus task pays on top of the reward when it is done before the
	 * contract is claimed (#1795). Absent on every other task.
	 */
	bonusCents: z.number().int().min(1).optional(),
	/** Tasks mode: points to reach. Score mode: CP per counted hit. */
	goal: z.number().int().min(0),
	id: z.string(),
	/** Staff wording. Null: the hub writes the sentence from the rule. */
	label: z.string().nullable(),
	progress: z.number().int().min(0),
	rule: LawRuleSchema,
});
export type HubTask = z.infer<typeof HubTaskSchema>;

export const RewardKindSchema = z.enum([
	"credits",
	"xp",
	"gems",
	"battlepassXp",
	"luckycoins",
	"item",
	/** Months of Titan Plus (31 days each). */
	"plus",
]);
export type RewardKind = z.infer<typeof RewardKindSchema>;

export const HubRewardSchema = z.object({
	/** credits: cents. Everything else: how many. */
	amount: z.number().int().min(0),
	/** Set when `kind` is "item". */
	item: z
		.object({
			/** The item itself, for its preview card. */
			id: z.string().optional(),
			image: z.string(),
			name: z.string(),
			quality: z.string(),
		})
		.optional(),
	kind: RewardKindSchema,
});
export type HubReward = z.infer<typeof HubRewardSchema>;

const iso = z.string();

/** One challenge of a pack, in the order the pack lists them. */
export const HubPackStepSchema = z.object({
	/** Staff text under the name (map, mission). Empty when there is none. */
	detail: z.string(),
	/**
	 * Null only for a locked step with no opening date: it stays hidden. A
	 * step with an opening date shows its name, task and reward before it
	 * opens.
	 */
	name: z.string().nullable(),
	/**
	 * What a locked step will ask, so it can be previewed before it opens.
	 * Null for an open step (its task says it) and a hidden one.
	 */
	preview: z
		.object({ goal: z.number().int().min(0), rule: LawRuleSchema })
		.nullable(),
	/** What this step pays on its own when it is done. */
	rewards: z.array(HubRewardSchema),
	/** The task with this step's progress. Null while the step is locked. */
	taskId: z.string().nullable(),
	/** When a locked step opens. */
	unlockAt: iso.nullable(),
});
export type HubPackStep = z.infer<typeof HubPackStepSchema>;

/** What a challenge pack adds to its card: art, steps and the pack rules. */
export const HubPackSchema = z.object({
	/** Packs to finish first. `done`: finished by this player. */
	after: z.array(z.object({ done: z.boolean(), name: z.string() })),
	/** The pack bonus: paid once `target` steps are done. Null: no bonus. */
	bonus: z
		.object({
			completed: z.number().int().min(0),
			/** What the bonus pays, apart from the steps' own rewards. */
			rewards: z.array(HubRewardSchema),
			target: z.number().int().min(0),
		})
		.nullable(),
	/** An event pack: unlocked with a code, or by joining the event's server. */
	event: z.boolean(),
	/** The event it is the campaign of (#1495): a link to its page. */
	eventId: z.string().nullable().optional(),
	/** The group the pack is listed in on /challenges, or its event. */
	group: z.string(),
	/** The pack art (its own or its group's): an https URL or a site path. */
	image: z.string().nullable(),
	/**
	 * The steps read as a sequence (numbered: "Wave 1", "Act II") or open on
	 * later dates. False: a set to finish in any order (`./step-order`).
	 */
	ordered: z.boolean(),
	steps: z.array(HubPackStepSchema),
});
export type HubPack = z.infer<typeof HubPackSchema>;

export const HubContractSchema = z.object({
	author: z.string(),
	/** The campaign pack a Market contract stands for (#1627). */
	campaign: z
		.object({
			image: z.string().nullable(),
			name: z.string(),
			setId: z.string(),
		})
		.optional(),
	claimedAt: iso.nullable(),
	completedAt: iso.nullable(),
	/** Null: no time limit (most quests). */
	deadline: iso.nullable(),
	description: z.string(),
	/** Credits taken when dropped now, in cents. Null: cannot be dropped here. */
	dropFeeCents: z.number().int().min(0).nullable(),
	/** Board contracts with a drop fee: its cents at the start (it falls as the timer runs down) and after the time limit. */
	dropFees: z
		.object({
			overdueCents: z.number().int().min(0),
			startCents: z.number().int().min(0),
		})
		.optional(),
	/** Taken once with the take (#214): the price on the board, what was paid on a run. */
	entryFee: EntryFeeSchema.optional(),
	/**
	 * After the deadline an unfinished run stays open until here, then the late
	 * fee is charged and the run ends. Null: no late fee.
	 */
	graceEndsAt: iso.nullable(),
	/**
	 * The contract's id, on a guild contract (#1655): one the viewer's guild
	 * picked this week (on offer or a run of it), or a run of one only guilds
	 * can pick. The Contracts page shows those on its Guild tab only.
	 */
	guildContractId: z.string().optional(),
	wantId: z.string().optional(), // for "I want to play this"; none when only guilds take it
	/** Quests: the HARD tier (bigger reward). */
	hard: z.boolean(),
	/** Run id (held), contract id (offered, locked) or player quest id. */
	id: z.string(),
	kind: ContractKindSchema,
	lastProgressAt: iso.nullable(),
	lateFeeCents: z.number().int().min(0),
	/** A Workshop contract: a run finished after `deadline` pays nothing. */
	lateUnpaid: z.boolean().optional(),
	/** Difficulty 1 to 5 (the stars in game). 0: none. */
	level: z.number().int().min(0),
	/** Why the player cannot take it, and each requirement with its count. Only for `locked`. */
	lockedReason: z.string().nullable(),
	lockNeeds: z.array(LockNeedSchema).optional(),
	/** tasks: every task has its own goal. score: tasks add CP to one goal. */
	mode: z.enum(["tasks", "score"]),
	/** Empty for quests: the objective is the title. */
	name: z.string(),
	/** `offered` and `locked`: when the earliest copy leaves the board. */
	offerEndsAt: iso.nullable(),
	/** Challenge packs only. */
	pack: HubPackSchema.optional(),
	pinned: z.boolean(),
	/** Seconds on Titan servers since `startedAt`, AFK included. Null: not tracked (quests, old runs); the estimate then uses the wall clock. */
	playedSeconds: z.number().int().min(0).nullable(),
	/** Quests: locked because the viewer has no Titan+ (#370). */
	plusOnly: z.boolean().optional(),
	/** Quests: its rarity (#193), in place of `hard`. Absent: none. */
	rarity: z.enum(DAILY_RARITIES).optional(),
	/** Quests: has the viewer filed a report on it. */
	reportedByMe: z.boolean(),
	/** Quests: reports from all players. */
	reports: z.number().int().min(0),
	rewards: z.array(HubRewardSchema),
	score: z.number().int().min(0),
	scoreGoal: z.number().int().min(0),
	sponsor: z.object({ href: z.string(), name: z.string() }).optional(),
	startedAt: iso.nullable(),
	status: ContractStatusSchema,
	tasks: z.array(HubTaskSchema),
	/** A team contract (#1251) the viewer helped win: shown with a Team badge, `rewards` is the XP it paid them. Absent on every other card. */
	team: z.boolean().optional(),
	/** Class contracts only. */
	tier: ClassTierSchema.nullable(),
	/** `offered` and `locked`: the time a player gets once it starts. */
	timeLimitSeconds: z.number().int().min(0).nullable(),
});
export type HubContract = z.infer<typeof HubContractSchema>;

/**
 * A contract a server, a team or a party fills together (#196). `progress` is
 * the group's, `mine` the viewer's part; who adds `minPart` is paid, once a day.
 * `endsAt` null: in no party. `place`: the server of `progress`, if any.
 */
export const HubGroupSchema = z.object({
	description: z.string(),
	endsAt: iso.nullable(),
	goal: z.number().int().min(1),
	hard: z.boolean(),
	id: z.string(),
	mine: z.number().int().min(0),
	minPart: z.number().int().min(1),
	paid: z.boolean(),
	place: z.string().nullable(),
	progress: z.number().int().min(0),
	rewards: z.array(HubRewardSchema),
	rule: LawRuleSchema,
	scope: z.enum(["server", "team", "party"]),
	team: z.enum(["red", "blue"]).nullable(),
});
export type HubGroup = z.infer<typeof HubGroupSchema>;

export const ContractsHubSchema = z.object({
	contracts: z.array(HubContractSchema),
	groups: z.array(HubGroupSchema).optional(),
	jobs: z.object({
		/** When the board restocks next (the `restock-contracts` job). */
		nextRestockAt: iso,
	}),
	/** The server clock when this was built. Countdowns start from it. */
	now: iso,
	/**
	 * Contracts the viewer may run at once (#1858): Market, Side Hustle, Elite
	 * Class and guild picks share the places. A finished one takes none.
	 */
	places: z.object({
		max: z.number().int().min(1),
		/** What Titan+ gives. The same number: Titan+ adds none now. */
		plusMax: z.number().int().min(1),
	}),
	quests: z.object({
		/**
		 * Daily contract slots of the viewer: 5, or 8 with Titan+ (#1548). More can
		 * be held after Titan+ ends; nothing new drops until below it.
		 */
		max: z.number().int().min(0),
		/** Null: no drop is pending (all slots full, or the next check drops at once). */
		nextDropAt: iso.nullable(),
	}),
	side: z.object({
		/** Side contracts started today (UTC), and the daily cap. */
		perDay: z.number().int().min(0),
		today: z.number().int().min(0),
	}),
	/** Last time progress from the game reached the server for this player. */
	syncedAt: iso.nullable(),
	/**
	 * The filters and sort asked for (`?kind=job&sort=reward`, see
	 * ./contracts-hub-view.ts): matching ids in order and the chip counts.
	 * Every contract stays in `contracts`.
	 */
	view: HubViewResultSchema.optional(),
	/** Null when signed out. */
	viewer: z
		.object({
			/** Spendable credits in cents: can the viewer pay a drop fee. */
			credits: z.number().int(),
			name: z.string(),
			userId: z.string(),
		})
		.nullable(),
});
export type ContractsHub = z.infer<typeof ContractsHubSchema>;

/* --------------------------------- actions --------------------------------- */

/** `POST /api/progression/hub/quests/:id/report` (`:id` = player quest id). */
export const questReportBodySchema = z
	.object({
		message: z.string().trim().max(QUEST_REPORT_MAX).default(""),
		reason: z.enum(QUEST_REPORT_REASONS),
	})
	.refine((body) => body.reason !== "other" || body.message.length > 0, {
		message: "Say what is wrong with the daily contract.",
		path: ["message"],
	});
export type QuestReportBody = z.infer<typeof questReportBodySchema>;

/** `PUT /api/progression/hub/quests/:id/pin`. */
export const questPinBodySchema = z.object({ pinned: z.boolean() });

/**
 * `POST /api/progression/hub/contracts/:id/take` (`:id` is the contract id of
 * a board card): the run that started and the hub with it on the clock.
 */
export const HubTakeResultSchema = z.object({
	deadline: iso,
	hub: ContractsHubSchema,
	name: z.string(),
	runId: z.string(),
});
export type HubTakeResult = z.infer<typeof HubTakeResultSchema>;

/** `POST /api/progression/hub/contracts/:id/claim` */
export const HubClaimResultSchema = z.object({
	hub: ContractsHubSchema,
	name: z.string(),
	rewards: z.array(HubRewardSchema),
	/** Why a Workshop contract was closed without pay. Absent: it paid. */
	unpaid: z.string().optional(),
});
export type HubClaimResult = z.infer<typeof HubClaimResultSchema>;

/** `POST /api/progression/hub/contracts/:id/drop` */
export const HubDropResultSchema = z.object({
	chargedCents: z.number().int().min(0),
	hub: ContractsHubSchema,
	name: z.string(),
});
export type HubDropResult = z.infer<typeof HubDropResultSchema>;

/** Answer of the quest pin and report actions: the hub after the change. */
export const HubResultSchema = z.object({ hub: ContractsHubSchema });

/** A challenge pack started, resumed or dropped from the hub. */
export const HubPackResultSchema = z.object({
	hub: ContractsHubSchema,
	name: z.string(),
	status: z.enum(["accepted", "reenabled", "disabled"]),
});
export type HubPackResult = z.infer<typeof HubPackResultSchema>;
export type HubResult = z.infer<typeof HubResultSchema>;
