// Domain contract: challenges-contracts — owned by the challenges-contracts domain (ARCHITECTURE.md §15.2).
//
// Challenges, weekly community challenges, quick challenges and contracts
// (legacy "jobs", ConTracker) — §6, §12, §13, §16 rows 120–147, 225–226, 239–253:
// - counters `challenge:<userChallengeId>`, `community:<weekId>`,
//   `contract:<runId>:<taskId>` (progress; completion and rewards server-side);
// - `challenges.pin`, `challenges.quick.win` (server pays $10–30 through the
//   kernel), `contracts.accept` / `contracts.abandon` / `contracts.turnIn`
//   (immediate; fees and rewards computed server-side);
// - sections `challenges`, `contracts` (private), `community` (public) and the
//   server section `community` (current week);
// - reads `GET /challenges/catalog`, `GET /contracts/offers`,
//   `GET /contracts/offers/:contractId`.
// After changing this file run `bun run game:gen-sp` and `bun run --cwd packages/game-contract docs:gen`.
import { z } from "zod";

import { ObjectIdString, UnixSeconds } from "../common";
import { LAW_AMOUNT_CODES, LawFilterSchema } from "../law";
import {
	defineCounterPrefix,
	defineEvent,
	defineSection,
	defineServerSection,
} from "../registry";

/** Domain key. */
export const challengesContractsDomain = "challenges-contracts" as const;

/* -------------------------------- constants -------------------------------- */

/** Active challenges shown/progressed per player (legacy MAX_CHALLENGES). */
export const MAX_GAME_CHALLENGES = 60;
/** Tasks per contract (legacy MAX_JOB_TASKS). */
export const MAX_CONTRACT_TASKS = 10;

/**
 * Contract fees and penalties (legacy `titan/contract/variable.sp`), in dollars
 * scaled by `1 + 0.1 × level`:
 * - abandon: 0.001 $ per second left before the deadline; 150 $ once overdue;
 * - overdue: an unfinished (`active`) run still open 2 days after its
 *   deadline is marked `overdue` by the `game-contracts-overdue` job and
 *   charged 15 $. A finished (`complete`) run is never charged, claimed or not.
 * Side contracts (`category: "side"`) have no fees: dropping is free and an
 * unfinished run `expired`s at its deadline at no cost.
 */
export const CONTRACT_FEES = {
	abandonOverdueDollars: 150,
	abandonRatePerSecond: 0.001,
	chargeScalePerLevel: 0.1,
	overdueDollars: 15,
	overdueGraceSeconds: 172_800,
} as const;

/**
 * Contract categories: `job` (the restocking board), `side` (short, no fees,
 * a daily cap per player), `class` (ranked S to 100Y, gated by player level).
 * One open contract at a time across all categories.
 */
export const CONTRACT_CATEGORIES = ["job", "side", "class"] as const;
export const ContractCategorySchema = z.enum(CONTRACT_CATEGORIES);
export type ContractCategory = z.infer<typeof ContractCategorySchema>;

/** Class contract ranks, lowest first (S, SS, SSS, Grand Quest, 10 Year, 100 Year). */
export const CLASS_CONTRACT_TIERS = [
	"s",
	"ss",
	"sss",
	"grand",
	"year10",
	"year100",
] as const;
export const ClassContractTierSchema = z.enum(CLASS_CONTRACT_TIERS);

/** Side contracts a player may start per UTC day when staff set no cap. */
export const DEFAULT_SIDE_CONTRACTS_PER_DAY = 6;

/** Whether a category pays drop and late fees. */
export const contractHasFees = (category: ContractCategory): boolean =>
	category !== "side";

/** Default contract time limit when a contract has no `GameContractMeta` (3 days). */
export const DEFAULT_CONTRACT_TIME_LIMIT_SECONDS = 259_200;

/** Fee multiplier of a contract level. */
export const contractLevelScale = (level: number): number =>
	1 + CONTRACT_FEES.chargeScalePerLevel * level;

/** Abandon fee in cents (`secondsLeft` may be negative once overdue). */
export function contractAbandonFeeCents(
	secondsLeft: number,
	level: number
): number {
	const dollars =
		secondsLeft < 0
			? CONTRACT_FEES.abandonOverdueDollars * contractLevelScale(level)
			: secondsLeft *
				CONTRACT_FEES.abandonRatePerSecond *
				contractLevelScale(level);
	return Math.max(0, Math.round(dollars * 100));
}

/** Overdue fee in cents. */
export const contractOverdueFeeCents = (level: number): number =>
	Math.round(CONTRACT_FEES.overdueDollars * contractLevelScale(level) * 100);

/** Quick challenge prize, cents (legacy `GetRandomFloat(10.0, 30.0)` dollars). */
export const QUICK_CHALLENGE_PRIZE_CENTS = { max: 3000, min: 1000 } as const;
/** Quick challenge wins paid per server and rolling hour (plausibility). */
export const QUICK_CHALLENGE_MAX_PER_SERVER_HOUR = 12;

/**
 * Law modules whose `amount` is a magnitude get the high progress cap; every
 * other module counts events (§9.3 item 5). The same list as `quest:*`
 * (`LAW_AMOUNT_CODES`).
 */
export const LAW_MAGNITUDE_MODULES = LAW_AMOUNT_CODES;

/** Progress caps per minute of counter window (+ one minute of burst). */
export const LAW_PROGRESS_CAPS = { count: 120, magnitude: 50_000 } as const;

export const progressCapPerMinute = (module: string): number =>
	(LAW_MAGNITUDE_MODULES as readonly string[]).includes(module)
		? LAW_PROGRESS_CAPS.magnitude
		: LAW_PROGRESS_CAPS.count;

/**
 * Score contracts count qualifying HITS (legacy added the task CP on every
 * law event): magnitude modules fire once per damage/heal instance (a
 * flamethrower or minigun many times a second), count modules once per
 * occurrence. Hits per minute of counter window (+ one minute of burst).
 */
export const SCORE_HIT_CAPS = { count: 120, magnitude: 1200 } as const;

export const scoreHitsPerMinute = (module: string): number =>
	(LAW_MAGNITUDE_MODULES as readonly string[]).includes(module)
		? SCORE_HIT_CAPS.magnitude
		: SCORE_HIT_CAPS.count;

/* --------------------------------- rewards --------------------------------- */

/**
 * A reward as shown in game. Legacy "Display" items 2301/2302/2303/3226 are
 * typed kinds (credits $, XP, gems, battle-pass XP); everything else is an item.
 */
export const RewardViewSchema = z.object({
	itemId: z.string().nullable(),
	kind: z.enum([
		"credits",
		"xp",
		"gems",
		"battlepassXp",
		"luckycoins",
		"tokens",
		"item",
		"display",
	]),
	/** "25,000 Legendary Name Tags" (legacy reward label). */
	label: z.string(),
	name: z.string(),
	quality: z.string(),
	quantity: z.number().int().min(0),
});
export type RewardView = z.infer<typeof RewardViewSchema>;

/* --------------------------------- events ---------------------------------- */

export const challengesPin = defineEvent({
	class: "progress",
	description:
		"Pin or unpin one of the player's active challenges (pinned local challenges are listed on the HUD panel).",
	domain: "challenges-contracts",
	emitters: ["titan-challenges"],
	limits: { perPlayerPerMinute: 60 },
	payload: z.object({ pinned: z.boolean(), userChallengeId: ObjectIdString }),
	result: z.object({ pinned: z.boolean(), userChallengeId: ObjectIdString }),
	type: "challenges.pin",
});

export const challengesQuickWin = defineEvent({
	class: "value",
	description:
		"The player was first to complete a quick challenge round (`challengeKey` identifies the round on this server: one win per key). The server rolls the $10–30 prize and pays it through the reward kernel; at most `QUICK_CHALLENGE_MAX_PER_SERVER_HOUR` wins per server and hour.",
	domain: "challenges-contracts",
	emitters: ["titan-challenges"],
	limits: { perPlayerPerMinute: 2, perServerPerMinute: 2 },
	payload: z.object({
		challengeKey: z
			.string()
			.regex(/^[A-Za-z0-9_.:-]{1,64}$/u, "Invalid challenge key"),
		/** Quick challenge type (1–12, legacy `g_iQuickChallenge_CurrentType`), audit only. */
		kind: z.number().int().min(0).max(32).default(0),
	}),
	result: z.object({ cents: z.number().int().min(0) }),
	type: "challenges.quick.win",
});

export const ContractAcceptResult = z.object({
	author: z.string(),
	contractId: ObjectIdString,
	deadline: UnixSeconds,
	level: z.number().int(),
	name: z.string(),
	runId: ObjectIdString,
});

export const contractsAccept = defineEvent({
	class: "progress",
	description:
		"Accept an offered contract (first come, first served). One transaction: the offer is consumed (another live offer of `contractId` is taken when that one is gone), the run and its tasks are created. One open contract per player (`ALREADY_ACTIVE`); class contracts need the player level (`LEVEL_REQUIRED`) and, when ranked (S Class to 100 Year Quest), their rank's level and finished contracts of the rank below (`RANK_LOCKED`, message says which); side contracts count against the daily cap (`SIDE_LIMIT`). Player contracts (paid jobs, level 0, author = the player who posted it) also reject `OWN_CONTRACT`, `NOT_ELIGIBLE` (level 5 and a 7 day old account), `ALREADY_TAKEN` (one run per player per job) and `AUTHOR_PAYOUT_LIMIT` (3 payouts per author per 7 days).",
	domain: "challenges-contracts",
	emitters: ["titan-contracts"],
	immediate: true,
	limits: { perPlayerPerMinute: 10 },
	payload: z.object({
		contractId: ObjectIdString.optional(),
		offerId: ObjectIdString,
	}),
	result: ContractAcceptResult,
	type: "contracts.accept",
});

export const contractsAbandon = defineEvent({
	class: "value",
	description:
		"Cancel the active contract. The server charges the abandon fee (`contractAbandonFeeCents`: time left × 0.001 $, or 150 $ once overdue, × (1 + 0.1 × level); side contracts are free); `INSUFFICIENT_FUNDS` when the player cannot pay.",
	domain: "challenges-contracts",
	emitters: ["titan-contracts"],
	immediate: true,
	limits: { perPlayerPerMinute: 10 },
	payload: z.object({ runId: ObjectIdString }),
	result: z.object({
		author: z.string(),
		chargedCents: z.number().int().min(0),
		level: z.number().int(),
		name: z.string(),
	}),
	type: "contracts.abandon",
});

export const contractsTurnIn = defineEvent({
	class: "value",
	description:
		"Turn in a completed contract: status `rewarded` and the contract's rewards (items, credits, XP, gems, battle-pass XP) granted through the reward kernel in the same transaction. A player contract pays its per-completion credits from the author's escrow instead (never the kernel; nothing when the run finished after its time limit) and sends no `contracts.completed` notice.",
	domain: "challenges-contracts",
	emitters: ["titan-contracts"],
	immediate: true,
	limits: { perPlayerPerMinute: 10 },
	payload: z.object({ runId: ObjectIdString }),
	result: z.object({
		name: z.string(),
		rewards: z.array(RewardViewSchema),
		skipped: z.array(z.string()),
	}),
	type: "contracts.turnIn",
});

/* -------------------------------- counters --------------------------------- */

export const challengeCounterPrefix = defineCounterPrefix({
	description:
		"`challenge:<userChallengeId>` — law points toward one of the player's active challenges. Capped at the goal; completion grants the challenge rewards and, when the set requirement is reached, the set bonus (notice `challenges.completed`). Rate-capped per law module class (120/min count modules, 50 000/min magnitude modules).",
	domain: "challenges-contracts",
	examples: ["challenge:65f1c0ffee0000000000abcd"],
	ownedId: true,
	prefix: "challenge",
});

export const communityCounterPrefix = defineCounterPrefix({
	description:
		"`community:<weekId>` — law points toward the current weekly community challenge: `$inc` of the week's progress and the player's contribution in one transaction. Reaching the goal completes the week (challenges `completeCommunityChallenge`, after commit).",
	domain: "challenges-contracts",
	examples: ["community:65f1c0ffee0000000000abcd"],
	prefix: "community",
});

export const contractCounterPrefix = defineCounterPrefix({
	description:
		"`contract:<runId>:<taskId>` — progress of one task of the player's active contract. Task contracts: law points, capped at the task goal. Score contracts: qualifying hits; each hit adds the task's CP to the run score (capped at the contract goal). Completion → status `complete` (notice `contracts.completed`); rewards on `contracts.turnIn`.",
	domain: "challenges-contracts",
	examples: ["contract:65f1c0ffee0000000000abcd:65f1c0ffee0000000000abce"],
	ownedId: true,
	prefix: "contract",
});

/* -------------------------------- sections --------------------------------- */

export const ChallengeItemSchema = z.object({
	categoryId: z.string(),
	challengeId: z.string(),
	/** Unix seconds when the set expires (0 = never). */
	expiresAt: z.number().int().min(0),
	filter: LawFilterSchema,
	goal: z.number().int().min(0),
	/** User challenge id (the `challenge:<id>` counter key). */
	id: z.string(),
	/** LAW module code the challenge tracks (`LAW_*`). */
	module: z.string(),
	name: z.string(),
	pinned: z.boolean(),
	progress: z.number().int().min(0),
	setId: z.string(),
	setName: z.string(),
});

export const ChallengesSectionSchema = z.object({
	items: z.array(ChallengeItemSchema).max(MAX_GAME_CHALLENGES),
});
export type ChallengesSection = z.infer<typeof ChallengesSectionSchema>;

export const challengesSection = defineSection({
	description:
		"Active challenges of the player (≤ 60, live sets only, ordered by name), with their law module and normalised filter.",
	domain: "challenges-contracts",
	name: "challenges",
	schema: ChallengesSectionSchema,
	visibility: "private",
});

export const ContractTaskViewSchema = z.object({
	filter: LawFilterSchema,
	/** Task contracts: points to reach. Score contracts: CP per qualifying hit. */
	goal: z.number().int().min(0),
	id: z.string(),
	module: z.string(),
	name: z.string(),
	progress: z.number().int().min(0),
});

export const ContractActiveSchema = z.object({
	acceptedAt: UnixSeconds,
	author: z.string(),
	/** job, side or class (side: no fees, ends at the deadline at no cost). */
	category: ContractCategorySchema,
	contractId: z.string(),
	deadline: UnixSeconds,
	description: z.string(),
	/** Score contracts: CP to reach. Task contracts: sum of the task goals. */
	goal: z.number().int().min(0),
	kind: z.enum(["score", "tasks"]),
	level: z.number().int().min(0),
	name: z.string(),
	rewards: z.array(RewardViewSchema),
	runId: z.string(),
	score: z.number().int().min(0),
	status: z.enum(["active", "complete"]),
	tasks: z.array(ContractTaskViewSchema).max(MAX_CONTRACT_TASKS),
	/** Class contracts: the rank. */
	tier: ClassContractTierSchema.nullable(),
	timeLimit: z.number().int().min(0),
});

export const ContractsSectionSchema = z.object({
	active: ContractActiveSchema.nullable(),
});
export type ContractsSection = z.infer<typeof ContractsSectionSchema>;

export const contractsSection = defineSection({
	description:
		"The player's active contract (status `active` or `complete`, at most one) with its tasks, law filters and rewards; `null` when none.",
	domain: "challenges-contracts",
	name: "contracts",
	schema: ContractsSectionSchema,
	visibility: "private",
});

export const CommunitySectionSchema = z.object({
	contribution: z.number().int().min(0),
	weekId: z.string().nullable(),
});

export const communitySection = defineSection({
	description:
		"The player's contribution to the current weekly community challenge.",
	domain: "challenges-contracts",
	name: "community",
	schema: CommunitySectionSchema,
	visibility: "public",
});

export const CommunityServerSectionSchema = z.object({
	week: z
		.object({
			expiresAt: UnixSeconds,
			filter: LawFilterSchema,
			goal: z.number().int().min(1),
			id: z.string(),
			module: z.string(),
			name: z.string(),
			number: z.number().int(),
			progress: z.number().int().min(0),
		})
		.nullable(),
});
export type CommunityServerSection = z.infer<
	typeof CommunityServerSectionSchema
>;

export const communityServerSection = defineServerSection({
	description:
		"The current weekly community challenge (name, goal, progress at load time, law module and filter); `week: null` when none runs.",
	domain: "challenges-contracts",
	name: "community",
	schema: CommunityServerSectionSchema,
});

/* ---------------------------------- reads ---------------------------------- */

export const ChallengeCatalogSchema = z.object({
	categories: z.array(
		z.object({ description: z.string(), id: z.string(), name: z.string() })
	),
	sets: z.array(
		z.object({
			categoryId: z.string(),
			description: z.string(),
			id: z.string(),
			name: z.string(),
		})
	),
});
export type ChallengeCatalog = z.infer<typeof ChallengeCatalogSchema>;

export const ContractOfferSummarySchema = z.object({
	author: z.string(),
	/** Live offers of this contract. */
	available: z.number().int().min(1),
	category: ContractCategorySchema,
	contractId: z.string(),
	description: z.string(),
	/** Unix seconds the soonest offer expires. */
	expiresAt: UnixSeconds,
	goal: z.number().int().min(0),
	kind: z.enum(["score", "tasks"]),
	level: z.number().int().min(0),
	/** Player level needed to accept (0: none). */
	minLevel: z.number().int().min(0),
	name: z.string(),
	/** The offer to pass to `contracts.accept`. */
	offerId: z.string(),
	tier: ClassContractTierSchema.nullable(),
	timeLimit: z.number().int().min(0),
});

export const ContractOffersSchema = z.object({
	authors: z.array(
		z.object({ author: z.string(), count: z.number().int().min(1) })
	),
	offers: z.array(ContractOfferSummarySchema),
	total: z.number().int().min(0),
});
export type ContractOffers = z.infer<typeof ContractOffersSchema>;

export const ContractOfferDetailSchema = ContractOfferSummarySchema.extend({
	/**
	 * Class contracts: what any player needs to take it, from the staff-tuned
	 * rank ladder ("Level 50 and 3 finished SS Class contracts"); null for
	 * other kinds. `contracts.accept` answers `RANK_LOCKED` until it is met.
	 */
	rankRequirement: z.string().nullable(),
	rewards: z.array(RewardViewSchema),
	tasks: z.array(z.object({ goal: z.number().int(), name: z.string() })),
});
export type ContractOfferDetail = z.infer<typeof ContractOfferDetailSchema>;
