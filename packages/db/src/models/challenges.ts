// Work package: challenges
//
// Challenges, sets (packs), categories, rewards, prerequisites, per-user
// challenge progress, weekly community challenges and Titan LAW modules.
//
// Legacy unix-ts INT columns become `Date`. Legacy "offset" columns
// (`set_unlock`, `set_expires`, `challenge_unlock`) are converted to absolute
// dates by the importer:
//   unlockAt  = set_date + set_unlock
//   expiresAt = set_expires > 0 ? set_date + set_unlock + set_expires : null
//   challenge.unlockAt = challenge_date + challenge_unlock
import { CHALLENGE_COMPLETIONS } from "@hype/contracts/challenges";
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import { challengeObjectiveSchema } from "./challenge-objectives";

const { ObjectId, Mixed } = Schema.Types;

/** Legacy `challenge_inventory.challenge_status` 0 / 1 / 2. */
export const USER_CHALLENGE_STATUSES = [
	"active",
	"completed",
	"disabled",
] as const;
export type UserChallengeStatus = (typeof USER_CHALLENGE_STATUSES)[number];

/** Max active challenges (not sets) per user (legacy: 60). */
export const MAX_ACTIVE_CHALLENGES = 60;
/** Counter turns red from this many active challenges (legacy: 55). */
export const ACTIVE_CHALLENGES_WARNING = 55;
/** Legacy category id reserved for staff-hosted community events. */
export const COMMUNITY_EVENT_CATEGORY_LEGACY_ID = 11;
/** Legacy store item awarded to community-challenge participants (Legendary chest). */
export const COMMUNITY_CHALLENGE_REWARD_ITEM_LEGACY_ID = 2518;

/* -------------------------------------------------------------------------- */
/* challenge_category → ChallengeCategory                                      */
/* -------------------------------------------------------------------------- */
const challengeCategorySchema = new Schema(
	{
		...legacyField, // category_id
		/** '' = random background, 'animated_rainbow' = gradient, else image URL. */
		banner: { default: "", type: String }, // category_banner
		description: { default: "", type: String }, // category_description (\n escaped → real newlines)
		enabled: { default: true, type: Boolean }, // category_enabled
		name: { required: true, trim: true, type: String }, // category_name
	},
	{ collection: "challenge_categories", timestamps: true }
);
challengeCategorySchema.plugin(legacyPlugin);
challengeCategorySchema.index({ enabled: 1 });

export const ChallengeCategoryModel = defineModel(
	"ChallengeCategory",
	challengeCategorySchema
);
export type ChallengeCategory = InferSchemaType<typeof challengeCategorySchema>;

/* -------------------------------------------------------------------------- */
/* challenge_set → ChallengeSet                                                */
/* -------------------------------------------------------------------------- */
const challengeSetSchema = new Schema(
	{
		...legacyField, // set_id
		/** null = system/root (legacy author '0'). */
		authorId: { default: null, ref: "User", type: ObjectId }, // author (steam3 → User)
		authorSteamId: { default: null, type: String }, // author (denormalized SteamID64)
		/**
		 * Staff made the pack shorter (#5271): players who had done enough by `at`
		 * are owed the bonus, which took `need` steps until then. Cleared when they
		 * are paid (services/challenges/bonus-recheck.ts).
		 */
		bonusRecheck: {
			default: null,
			type: new Schema(
				{
					at: { required: true, type: Date },
					need: { required: true, type: Number },
				},
				{ _id: false }
			),
		},
		categoryId: {
			ref: "ChallengeCategory",
			required: true,
			type: ObjectId,
		}, // set_category
		/** Event code ('' = public). Stored without spaces. */
		code: { default: "", trim: true, type: String }, // set_code
		description: { default: "", type: String }, // set_description
		enabled: { default: false, type: Boolean }, // set_enabled
		/**
		 * The event this pack is the campaign of (#1495): the series root. Its
		 * dates follow the event, it counts on `serverId` only, and players get
		 * it by joining that server (services/events/campaign.ts). null: any
		 * other pack.
		 */
		eventId: { default: null, ref: "Event", type: ObjectId },
		/** null = never expires. */
		expiresAt: { default: null, type: Date }, // set_date + set_unlock + set_expires
		/** When a pack with a `gemPrice` becomes free. null: never. */
		freeAt: { default: null, type: Date },
		/**
		 * Staff lowered the amount of a step then (#6286): players who have that
		 * much already are owed the step. Cleared when it is finished for them
		 * (services/challenges/full-steps.ts).
		 */
		fullRecheck: { default: null, type: Date },
		/**
		 * Gems to unlock the pack before `freeAt` (#190, #751): it starts for the
		 * players who paid only. 0: free for everyone.
		 */
		gemPrice: { default: 0, min: 0, type: Number },
		/** Its own picture (https). "": the banner of its category. */
		image: { default: "", type: String },
		name: { required: true, trim: true, type: String }, // set_name
		/**
		 * For new players only (#2089): it starts with a Steam account's first
		 * join (services/challenges/first-steps.ts) and nobody else gets it.
		 */
		newPlayersOnly: { default: false, type: Boolean },
		/**
		 * Switched off by the server because its MvM mission is out of play
		 * (services/challenges/mvm-packs.ts): it comes back with the mission.
		 * null: a set that is off was switched off by staff.
		 */
		parkedAt: { default: null, type: Date },
		/**
		 * Months of Titan Plus (31 days each) paid with the set bonus, on top
		 * of its item rewards. 0: none.
		 */
		plusMonths: { default: 0, min: 0, type: Number },
		publishedAt: { default: Date.now, type: Date }, // set_date
		/** How many players the held items pay (#1496). 0: no limit. */
		rewardPlayers: { default: 0, min: 0, type: Number },
		/** 0 = all challenges, -1 = no set reward, N = any N (1 hides the bonus row, legacy quirk). */
		rewardRequirement: { default: 0, type: Number }, // set_reward_requirements
		/**
		 * The host whose own items an event campaign gives away (#1496): they
		 * are held until a player earns them. null: staff rewards, or none.
		 */
		rewardsFrom: { default: null, ref: "User", type: ObjectId },
		/** When the items nobody earned went back to `rewardsFrom`. */
		rewardsReturnedAt: { default: null, type: Date },
		/**
		 * A seasonal pack the server keeps in place (e.g. "smissmas-2026"):
		 * services/challenges/season-pack.ts. Unset: a set staff made.
		 */
		seasonKey: { type: String },
		/** The one server it counts on. null: every server. */
		serverId: { default: null, ref: "GameServer", type: ObjectId },
		/**
		 * The tournament this set is a round of (#108): its dates are those of
		 * the round, and only the players in the round get it
		 * (services/tournaments). null: any other set.
		 */
		tournamentId: { default: null, ref: "Tournament", type: ObjectId },
		unlockAt: { default: Date.now, type: Date }, // set_date + set_unlock
		/** 0 = unlimited. */
		uses: { default: 0, min: 0, type: Number }, // set_uses
		usesRemaining: { default: 0, min: 0, type: Number }, // set_uses_remaining
	},
	{ collection: "challenge_sets", timestamps: true }
);
challengeSetSchema.plugin(legacyPlugin);
challengeSetSchema.index({ categoryId: 1, enabled: 1, unlockAt: 1 });
challengeSetSchema.index({ enabled: 1, unlockAt: 1 });
challengeSetSchema.index({ authorId: 1 });
challengeSetSchema.index({ eventId: 1 });
challengeSetSchema.index(
	{ code: 1 },
	{
		partialFilterExpression: { code: { $gt: "" } },
		unique: true,
	}
);
challengeSetSchema.index(
	{ seasonKey: 1 },
	{
		partialFilterExpression: { seasonKey: { $gt: "" } },
		unique: true,
	}
);

export const ChallengeSetModel = defineModel(
	"ChallengeSet",
	challengeSetSchema
);
export type ChallengeSet = InferSchemaType<typeof challengeSetSchema>;

/* -------------------------------------------------------------------------- */
/* challenge → Challenge                                                       */
/* -------------------------------------------------------------------------- */
const challengeSchema = new Schema(
	{
		...legacyField, // challenge_id
		authorId: { default: null, ref: "User", type: ObjectId }, // author (steam3 / '0')
		authorSteamId: { default: null, type: String }, // author (denormalized)
		/** With `objectives`: do them all, or any one. Unset: all. */
		completion: { enum: CHALLENGE_COMPLETIONS, type: String },
		description: { default: "", type: String }, // challenge_description (\n escaped → real newlines)
		/** Game API: normalised LawFilter (@hype/game-contract), backfilled from parameters/map. */
		filter: { type: Mixed },
		lawModuleId: { ref: "LawModule", type: ObjectId }, // law_module
		/** Map filter for the LAW module (e.g. mvm_decoy). */
		map: { default: "", type: String }, // challenge_module_map
		name: { required: true, trim: true, type: String }, // challenge_name
		/**
		 * Two or more things to do (#248), instead of `lawModuleId` and its
		 * rules. `points` is then how many of them finish the challenge.
		 */
		objectives: { default: undefined, type: [challengeObjectiveSchema] },
		/**
		 * Counts from this many hours after the player got the pack (#2089):
		 * "play again tomorrow". Unset or 0: at once.
		 */
		opensAfterHours: { min: 0, type: Number },
		/** CSV module parameters (e.g. 'scout,soldier,red!SELF,alive'). */
		parameters: { default: "", type: String }, // challenge_module_parameters
		/** Target progress (required count). Always > 0 for new challenges. */
		points: { default: 1, min: 0, type: Number }, // challenge_points
		/** Its place in the pack, from 0. Unset: by name (packs of before). */
		position: { type: Number },
		publishedAt: { default: Date.now, type: Date }, // challenge_date
		setId: { ref: "ChallengeSet", required: true, type: ObjectId }, // challenge_set
		/**
		 * The MvM mission goal this step is, as `mvm.challenge.complete` names it
		 * (e.g. "ma/ep1/finish"): services/challenges/mvm-packs.ts. Or a step the
		 * server adds to a pack of the old site (e.g. "aot/medic/heal"):
		 * services/challenges/aot-packs.ts. Unset: any other challenge.
		 */
		stepKey: { type: String },
		/** What the contract designer made it from, to edit it again (#1495). */
		task: { type: Mixed },
		unlockAt: { default: Date.now, type: Date }, // challenge_date + challenge_unlock
	},
	{ collection: "challenges", timestamps: true }
);
challengeSchema.plugin(legacyPlugin);
challengeSchema.index({ setId: 1, name: 1 });
challengeSchema.index(
	{ stepKey: 1 },
	{
		partialFilterExpression: { stepKey: { $gt: "" } },
		unique: true,
	}
);

export const ChallengeModel = defineModel("Challenge", challengeSchema);
export type Challenge = InferSchemaType<typeof challengeSchema>;

/* -------------------------------------------------------------------------- */
/* challenge_requirement → ChallengeRequirement (set prerequisites)            */
/* -------------------------------------------------------------------------- */
const challengeRequirementSchema = new Schema(
	{
		...legacyField, // (no legacy PK; composite)
		requiredSetId: { ref: "ChallengeSet", required: true, type: ObjectId }, // set_requirement_id
		setId: { ref: "ChallengeSet", required: true, type: ObjectId }, // set_id (locked set)
	},
	{ collection: "challenge_requirements", timestamps: true }
);
challengeRequirementSchema.plugin(legacyPlugin);
challengeRequirementSchema.index(
	{ setId: 1, requiredSetId: 1 },
	{ unique: true }
);

export const ChallengeRequirementModel = defineModel(
	"ChallengeRequirement",
	challengeRequirementSchema
);
export type ChallengeRequirement = InferSchemaType<
	typeof challengeRequirementSchema
>;

/* -------------------------------------------------------------------------- */
/* challenge_reward / challenge_set_reward                                     */
/* -------------------------------------------------------------------------- */
const challengeRewardSchema = new Schema(
	{
		...legacyField, // (no legacy PK; composite)
		challengeId: { ref: "Challenge", required: true, type: ObjectId }, // challenge_id
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		quantity: { default: 1, min: 1, type: Number }, // quantity
	},
	{ collection: "challenge_rewards", timestamps: true }
);
challengeRewardSchema.plugin(legacyPlugin);
challengeRewardSchema.index({ challengeId: 1 });

export const ChallengeRewardModel = defineModel(
	"ChallengeReward",
	challengeRewardSchema
);
export type ChallengeReward = InferSchemaType<typeof challengeRewardSchema>;

const challengeSetRewardSchema = new Schema(
	{
		...legacyField, // (no legacy PK; composite)
		itemId: { ref: "StoreItem", required: true, type: ObjectId }, // item_id
		quantity: { default: 1, min: 1, type: Number }, // quantity
		setId: { ref: "ChallengeSet", required: true, type: ObjectId }, // set_id
	},
	{ collection: "challenge_set_rewards", timestamps: true }
);
challengeSetRewardSchema.plugin(legacyPlugin);
challengeSetRewardSchema.index({ setId: 1 });

export const ChallengeSetRewardModel = defineModel(
	"ChallengeSetReward",
	challengeSetRewardSchema
);
export type ChallengeSetReward = InferSchemaType<
	typeof challengeSetRewardSchema
>;

/* -------------------------------------------------------------------------- */
/* challenge_inventory → UserChallenge (per-user progress)                      */
/* -------------------------------------------------------------------------- */
const userChallengeSchema = new Schema(
	{
		...legacyField, // (no legacy PK; composite steamid+challenge_id)
		challengeId: { ref: "Challenge", required: true, type: ObjectId }, // challenge_id
		/** null = not recorded (legacy 0). */
		completedAt: { default: null, type: Date }, // challenge_completed
		/** Unlocked with gems (#1770): the pack pays no random item (challenges/fixed-rewards.ts). */
		fixedRewards: Boolean,
		/** Progress per objective (#248), by its place in `Challenge.objectives`. */
		objectiveProgress: { default: undefined, type: [Number] },
		pinned: { default: false, type: Boolean }, // challenge_pinned
		progress: { default: 0, min: 0, type: Number }, // challenge_progress
		receivedAt: { default: Date.now, type: Date }, // challenge_received
		/** Paid a reward: it counts toward the reward limit of this day and week (#219). */
		rewardedAt: Date,
		/** Finished over this reward limit (#219): it paid nothing, and never will. */
		rewardLimited: { enum: ["day", "week"], type: String },
		/** Denormalized `Challenge.setId` (legacy joined through challenge.challenge_set). */
		setId: { ref: "ChallengeSet", required: true, type: ObjectId },
		status: {
			default: "active",
			enum: USER_CHALLENGE_STATUSES,
			type: String,
		}, // challenge_status 0/1/2
		steamId: { required: true, type: String }, // steamid (Steam3 → SteamID64)
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "user_challenges", timestamps: true }
);
userChallengeSchema.plugin(legacyPlugin);
userChallengeSchema.index({ userId: 1, challengeId: 1 }, { unique: true });
userChallengeSchema.index({ userId: 1, setId: 1, status: 1 });
userChallengeSchema.index({ userId: 1, status: 1 });
/** Per-challenge leaderboard: legacy order (pinned asc, status desc, completed asc). */
userChallengeSchema.index({
	challengeId: 1,
	pinned: 1,
	status: -1,
	completedAt: 1,
});
userChallengeSchema.index({ setId: 1, userId: 1 });

export const UserChallengeModel = defineModel(
	"UserChallenge",
	userChallengeSchema
);
export type UserChallenge = InferSchemaType<typeof userChallengeSchema>;

/**
 * Per-user write fence (new, no legacy table). Accept / re-enable / redeem
 * bump `version` inside their transaction so two concurrent activations for
 * the same user write-conflict and are serialised — keeps the 60-challenge
 * cap exact under races.
 */
const challengeUserStateSchema = new Schema(
	{
		/**
		 * Sets whose bonus this user got: a set pays it once, even when a step
		 * on hold comes back and the set completes again (titantf/titan#1773).
		 */
		bonusSetIds: { default: [], type: [ObjectId] },
		/**
		 * Sets whose Titan Plus months this user got: a set pays its Plus once,
		 * even when staff add a challenge and the set completes again.
		 */
		plusSetIds: { default: [], type: [ObjectId] },
		userId: { ref: "User", required: true, type: ObjectId, unique: true },
		version: { default: 0, type: Number },
	},
	{ collection: "challenge_user_states", timestamps: true }
);

export const ChallengeUserStateModel = defineModel(
	"ChallengeUserState",
	challengeUserStateSchema
);
export type ChallengeUserState = InferSchemaType<
	typeof challengeUserStateSchema
>;

/* -------------------------------------------------------------------------- */
/* law_module → LawModule                                                      */
/* -------------------------------------------------------------------------- */
const lawModuleSchema = new Schema(
	{
		...legacyField, // module_id
		code: { required: true, trim: true, type: String }, // module_code
		description: { default: "", type: String }, // module_description
		special: { default: "", type: String }, // module_special
	},
	{ collection: "law_modules", timestamps: true }
);
lawModuleSchema.plugin(legacyPlugin);
lawModuleSchema.index({ code: 1 });

export const LawModuleModel = defineModel("LawModule", lawModuleSchema);
export type LawModule = InferSchemaType<typeof lawModuleSchema>;

export { challengesLegacyTableMap } from "./challenges-legacy-map";
export {
	COMMUNITY_WEEK_STATUSES,
	type CommunityChallenge,
	CommunityChallengeModel,
	type CommunityChallengeWeek,
	CommunityChallengeWeekModel,
} from "./community-challenges";
export {
	type CommunityChallengeContribution,
	CommunityChallengeContributionModel,
} from "./community-contributions";
export {
	type CommunityOvertimeRewardDoc,
	CommunityOvertimeRewardModel,
} from "./community-overtime-rewards";
export {
	COMMUNITY_REWARD_SKIPS,
	COMMUNITY_REWARD_STATUSES,
	type CommunityRewardDoc,
	CommunityRewardModel,
} from "./community-rewards";
