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
import { LawFilterSchema } from "../law";
import {
	defineCounterPrefix,
	defineEvent,
	defineSection,
	defineServerSection,
} from "../registry";
import { ChallengeFirstStepShape } from "./challenge-first-steps";
import { ChallengeObjectivesShape } from "./challenge-objectives";
import { ChallengeRewardLimitShape } from "./challenge-reward-limit";
import { CommunityServerSectionSchema } from "./challenges-contracts-community";

/** Domain key. */
export const challengesContractsDomain = "challenges-contracts" as const;

/* -------------------------------- constants -------------------------------- */

/**
 * Active challenges sent to the game per player: 77 can count on one Attack on
 * Teufort map (#1626). titan-challenges holds CHALLENGES_MAX, never fewer.
 */
export const MAX_GAME_CHALLENGES = 96;
/** Tasks per contract (legacy MAX_JOB_TASKS). */
export const MAX_CONTRACT_TASKS = 10;
/**
 * Contracts sent to the game per player (#1858), so also the most places staff
 * can give. titan-contracts holds CONTRACT_HELD_MAX, never fewer.
 */
export const MAX_HELD_CONTRACTS = 8;
/** Contract places of every player, and with Titan+, when staff set none. */
export const DEFAULT_CONTRACT_PLACES = 3;
export const DEFAULT_CONTRACT_PLACES_PLUS = 5;

/**
 * A contract's accept voice line (#328, `Contract.acceptSound`): a stock TF2
 * or Titan content sound, as a path under `sound/` ("vo/announcer_success.mp3").
 * titan-contracts precaches it (custom files also go in the download table)
 * and plays it instead of the generic accept sound.
 */
export const ContractAcceptSoundSchema = z
	.string()
	.trim()
	.toLowerCase()
	.max(120)
	.regex(
		/^(?!.*\.\.)[a-z0-9_][a-z0-9_./-]*\.(wav|mp3)$/,
		"Use a sound path under sound/, like vo/announcer_success.mp3"
	);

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
 * A player can hold several at once, of any mix.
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

// Progress plausibility caps of `challenge:*` / `community:*` / `contract:*`
// (§9.3 item 5); they live in law/progress-caps.ts.
export {
	LAW_MAGNITUDE_MODULES,
	LAW_PROGRESS_CAPS,
	LAW_PROGRESS_RATE_CAPS,
	type ProgressCap,
	progressCap,
	progressCapPerMinute,
	SCORE_HIT_CAPS,
	scoreHitCap,
	scoreHitsPerMinute,
} from "../law/progress-caps";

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
			.regex(/^[A-Za-z0-9_.:-]{1,64}$/, "Invalid challenge key"),
		/** Quick challenge type (1–12, legacy `g_iQuickChallenge_CurrentType`), audit only. */
		kind: z.number().int().min(0).max(32).default(0),
	}),
	result: z.object({ cents: z.number().int().min(0) }),
	type: "challenges.quick.win",
});

/** An entry fee (#214): `amount` is cents for credits, a count for gems. */
export const ContractEntryFeeSchema = z.object({
	amount: z.number().int().min(1).max(100_000_000),
	currency: z.enum(["credits", "gems"]),
});

export const ContractAcceptResult = z.object({
	/** The contract's accept voice line (#328); absent = the generic accept sound. */
	acceptSound: z.string().optional(),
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
		"Accept an offered contract (first come, first served). One transaction: the offer is consumed (another live offer of `contractId` is taken when that one is gone), the run and its tasks are created. A player runs as many as they have places, more with Titan+ (`ALREADY_ACTIVE` when all are taken; a finished one takes no place), and the same contract only once (`ALREADY_HELD`); class contracts need the player level (`LEVEL_REQUIRED`) and, when ranked (S Class to 100 Year Quest), their rank's level and finished contracts of the rank below (`RANK_LOCKED`, message says which); side contracts count against the daily cap (`SIDE_LIMIT`); a contract the player's guild picked can be taken 3 times per guild week (`GUILD_LIMIT`; a dropped or expired run is not counted). Player contracts (paid jobs, level 0, author = the player who posted it) also reject `OWN_CONTRACT`, `NOT_ELIGIBLE` (level 5 and a 7 day old account), `ALREADY_TAKEN` (one run per player per job) and `AUTHOR_PAYOUT_LIMIT` (3 payouts per author per 7 days). A contract with an entry fee takes it in the same transaction, once: `fee` is the price the player confirmed, so none sent is `FEE_UNCONFIRMED`, another one `FEE_CHANGED`, too low a balance `INSUFFICIENT_FUNDS`, and a server without the `value` capability `FEE_NOT_HERE`; nothing starts and nothing is charged then.",
	domain: "challenges-contracts",
	emitters: ["titan-contracts"],
	immediate: true,
	limits: { perPlayerPerMinute: 10 },
	payload: z.object({
		contractId: ObjectIdString.optional(),
		/** The entry fee the player confirmed; absent on a contract without one. */
		fee: ContractEntryFeeSchema.optional(),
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
		"`challenge:<userChallengeId>` — law points toward one of the player's active challenges; `challenge:<userChallengeId>:<n>` toward its objective at `objectives.<n>` when it has several. Capped at the goal; completion grants the challenge rewards and, when the set requirement is reached, the set bonus (notice `challenges.completed`). Rate-capped per law module class (120/min count modules, 50 000/min magnitude modules; play_time 1/min, distance and distance_air 120/min).",
	domain: "challenges-contracts",
	examples: [
		"challenge:65f1c0ffee0000000000abcd",
		"challenge:65f1c0ffee0000000000abcd:0",
	],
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
		"`contract:<runId>:<taskId>` — progress of one task of one of the player's active contracts. Task contracts: law points, capped at the task goal. Score contracts: qualifying hits; each hit adds the task's CP to the run score (capped at the contract goal). Completion → status `complete` (notice `contracts.completed`); rewards on `contracts.turnIn`.",
	domain: "challenges-contracts",
	examples: ["contract:65f1c0ffee0000000000abcd:65f1c0ffee0000000000abce"],
	ownedId: true,
	prefix: "contract",
});

/* -------------------------------- sections --------------------------------- */

export const ChallengeItemSchema = z.object({
	...ChallengeObjectivesShape,
	...ChallengeFirstStepShape,
	categoryId: z.string(),
	challengeId: z.string(),
	/** Unix seconds when the set expires (0 = never). */
	expiresAt: z.number().int().min(0),
	filter: LawFilterSchema,
	goal: z.number().int().min(0),
	/** User challenge id (the `challenge:<id>` counter key). */
	id: z.string(),
	/** Of one MvM mission, named by `setName`: a list row shows it (#3760). */
	mission: z.boolean().optional(),
	/** LAW module code it tracks (`LAW_*`); "" when it has `objectives`. */
	module: z.string(),
	name: z.string(),
	pinned: z.boolean(),
	progress: z.number().int().min(0),
	setId: z.string(),
	setName: z.string(),
});

export const ChallengesSectionSchema = z.object({
	...ChallengeRewardLimitShape,
	items: z.array(ChallengeItemSchema).max(MAX_GAME_CHALLENGES),
});
export type ChallengesSection = z.infer<typeof ChallengesSectionSchema>;

export const challengesSection = defineSection({
	description:
		"Active challenges of the player (≤ 96, live sets only, ordered by name), with their law module and normalised filter.",
	domain: "challenges-contracts",
	name: "challenges",
	schema: ChallengesSectionSchema,
	visibility: "private",
});

export const ContractTaskViewSchema = z.object({
	/** An optional step (#1003): the contract is done without it. */
	bonus: z.boolean().optional(),
	/** Credits this bonus pays (#1795): it still counts once the contract is done, until the turn-in or the deadline. */
	bonusCents: z.number().int().min(1).optional(),
	/** Left out while the task waits for the one before it: the plugin counts nothing. */
	filter: LawFilterSchema.optional(),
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
	/** One contract, for a plugin that reads only one: the newest active, else the newest finished. */
	active: ContractActiveSchema.nullable(),
	/** Every contract the player holds, oldest first (#1858). `active` is one of them. */
	list: z.array(ContractActiveSchema).max(MAX_HELD_CONTRACTS),
	/** How many the player may run at once. A finished one takes no place. */
	places: z.number().int().min(1).max(MAX_HELD_CONTRACTS),
});
export type ContractsSection = z.infer<typeof ContractsSectionSchema>;

export const contractsSection = defineSection({
	description:
		"The contracts the player holds (`list`: status `active` or `complete`, oldest first) with their tasks, law filters and rewards, and the places they have. `active` is one of them for a plugin that reads only one; `null` when none.",
	domain: "challenges-contracts",
	name: "contracts",
	schema: ContractsSectionSchema,
	visibility: "private",
});

export const CommunitySectionSchema = z.object({
	contribution: z.number().int().min(0),
	/** Their points of Overtime; only while the goal is in Overtime (#1970). */
	overtimePoints: z.number().int().min(0).optional(),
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
			/** When it opens (unix seconds); only for a season pack to come. */
			unlockAt: UnixSeconds.optional(),
		})
	),
});
export type ChallengeCatalog = z.infer<typeof ChallengeCatalogSchema>;

export const ContractOfferSummarySchema = z.object({
	/** Accept voice line (#328): the plugin precaches it before anyone accepts. */
	acceptSound: z.string().optional(),
	author: z.string(),
	/** Live offers of this contract. */
	available: z.number().int().min(1),
	category: ContractCategorySchema,
	contractId: z.string(),
	description: z.string(),
	entryFee: ContractEntryFeeSchema.optional(),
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
