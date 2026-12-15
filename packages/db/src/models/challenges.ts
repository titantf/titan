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
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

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
		categoryId: {
			ref: "ChallengeCategory",
			required: true,
			type: ObjectId,
		}, // set_category
		/** Event code ('' = public). Stored without spaces. */
		code: { default: "", trim: true, type: String }, // set_code
		description: { default: "", type: String }, // set_description
		enabled: { default: false, type: Boolean }, // set_enabled
		/** null = never expires. */
		expiresAt: { default: null, type: Date }, // set_date + set_unlock + set_expires
		name: { required: true, trim: true, type: String }, // set_name
		/**
		 * Months of Titan Plus (31 days each) paid with the set bonus, on top
		 * of its item rewards. 0: none.
		 */
		plusMonths: { default: 0, min: 0, type: Number },
		publishedAt: { default: Date.now, type: Date }, // set_date
		/** 0 = all challenges, -1 = no set reward, N = any N (1 hides the bonus row, legacy quirk). */
		rewardRequirement: { default: 0, type: Number }, // set_reward_requirements
		/**
		 * A seasonal pack the server keeps in place (e.g. "smissmas-2026"):
		 * services/challenges/season-pack.ts. Unset: a set staff made.
		 */
		seasonKey: { type: String },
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
		description: { default: "", type: String }, // challenge_description (\n escaped → real newlines)
		/** Game API: normalised LawFilter (@hype/game-contract), backfilled from parameters/map. */
		filter: { type: Mixed },
		lawModuleId: { ref: "LawModule", type: ObjectId }, // law_module
		/** Map filter for the LAW module (e.g. mvm_decoy). */
		map: { default: "", type: String }, // challenge_module_map
		name: { required: true, trim: true, type: String }, // challenge_name
		/** CSV module parameters (e.g. 'scout,soldier,red!SELF,alive'). */
		parameters: { default: "", type: String }, // challenge_module_parameters
		/** Target progress (required count). Always > 0 for new challenges. */
		points: { default: 1, min: 0, type: Number }, // challenge_points
		publishedAt: { default: Date.now, type: Date }, // challenge_date
		setId: { ref: "ChallengeSet", required: true, type: ObjectId }, // challenge_set
		unlockAt: { default: Date.now, type: Date }, // challenge_date + challenge_unlock
	},
	{ collection: "challenges", timestamps: true }
);
challengeSchema.plugin(legacyPlugin);
challengeSchema.index({ setId: 1, name: 1 });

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
		pinned: { default: false, type: Boolean }, // challenge_pinned
		progress: { default: 0, min: 0, type: Number }, // challenge_progress
		receivedAt: { default: Date.now, type: Date }, // challenge_received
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

/* -------------------------------------------------------------------------- */
/* challenge_community → CommunityChallenge (pool of weekly definitions)       */
/* -------------------------------------------------------------------------- */
const communityChallengeSchema = new Schema(
	{
		...legacyField, // challenge_id
		disabled: { default: false, type: Boolean }, // challenge_disabled
		name: { required: true, trim: true, type: String }, // challenge_name
		points: { min: 1, required: true, type: Number }, // challenge_points (goal)
		pointsCache: { default: 0, type: Number }, // challenge_points_cache
	},
	{ collection: "community_challenges", timestamps: true }
);
communityChallengeSchema.plugin(legacyPlugin);
communityChallengeSchema.index({ disabled: 1 });

export const CommunityChallengeModel = defineModel(
	"CommunityChallenge",
	communityChallengeSchema
);
export type CommunityChallenge = InferSchemaType<
	typeof communityChallengeSchema
>;

/* -------------------------------------------------------------------------- */
/* challenge_community_inventory → CommunityChallengeWeek                       */
/* -------------------------------------------------------------------------- */
export const COMMUNITY_WEEK_STATUSES = ["active", "completed"] as const;

const communityChallengeWeekSchema = new Schema(
	{
		...legacyField, // id (= week + 1)
		challengeId: {
			ref: "CommunityChallenge",
			required: true,
			type: ObjectId,
		}, // challenge_id
		completedAt: { default: null, type: Date }, // challenge_completed
		expiresAt: { required: true, type: Date }, // challenge_expire (next Wednesday 00:00)
		/** Goal snapshot taken when the week started. */
		goal: { min: 1, required: true, type: Number }, // challenge_points_cache
		progress: { default: 0, min: 0, type: Number }, // challenge_progress (written by game servers)
		startedAt: { default: Date.now, type: Date }, // challenge_started
		status: {
			default: "active",
			enum: COMMUNITY_WEEK_STATUSES,
			type: String,
		}, // challenge_status 0/1
		/** Display week number (legacy id − 1). Unique → the refresh job is idempotent. */
		week: { required: true, type: Number, unique: true },
	},
	{ collection: "community_challenge_weeks", timestamps: true }
);
communityChallengeWeekSchema.plugin(legacyPlugin);
communityChallengeWeekSchema.index({ expiresAt: -1 });
communityChallengeWeekSchema.index({ status: 1, expiresAt: -1 });

export const CommunityChallengeWeekModel = defineModel(
	"CommunityChallengeWeek",
	communityChallengeWeekSchema
);
export type CommunityChallengeWeek = InferSchemaType<
	typeof communityChallengeWeekSchema
>;

/* -------------------------------------------------------------------------- */
/* challenge_community_progress → CommunityChallengeContribution               */
/* -------------------------------------------------------------------------- */
const communityChallengeContributionSchema = new Schema(
	{
		...legacyField, // (no legacy PK)
		/** Points contributed (legacy `points`, added by the game per participant). */
		points: { default: 0, min: 0, type: Number },
		/** Set when the week's completion reward was delivered to this participant. */
		rewardedAt: { default: null, type: Date },
		steamId: { required: true, type: String }, // steamid (Steam3 → SteamID64)
		userId: { ref: "User", type: ObjectId },
		weekId: {
			ref: "CommunityChallengeWeek",
			required: true,
			type: ObjectId,
		}, // challenge_uid
	},
	{ collection: "community_challenge_contributions", timestamps: true }
);
communityChallengeContributionSchema.plugin(legacyPlugin);
communityChallengeContributionSchema.index(
	{ weekId: 1, steamId: 1 },
	{ unique: true }
);
communityChallengeContributionSchema.index({ weekId: 1, points: -1, _id: 1 });

export const CommunityChallengeContributionModel = defineModel(
	"CommunityChallengeContribution",
	communityChallengeContributionSchema
);
export type CommunityChallengeContribution = InferSchemaType<
	typeof communityChallengeContributionSchema
>;

export { challengesLegacyTableMap } from "./challenges-legacy-map";
