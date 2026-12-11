// Work package: workshop
//
// Community workshop (player submissions: items, weapons, maps, missions) and
// community votes (polls with optional payouts and voting tickets).
//
// Legacy tables: vote, vote_option, vote_result, vote_comment, workshop,
// workshop_changelog, workshop_comment, workshop_filter, workshop_image,
// workshop_rating, workshop_stat. Legacy unix timestamps become `Date`,
// legacy Steam3 `steamid` columns become `userId` refs (+ denormalized
// SteamID64 `steamId` where it helps display/lookup), legacy dollar DECIMALs
// become integer cents.
import type { InferSchemaType } from "mongoose";
import { Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";
import { indexSubmissionSocial, submissionSocial } from "./workshop-social";

const { ObjectId } = Schema.Types;

/** Shared moderation state (legacy `result`: '' | pending | accepted | closed | closed_mod). */
export const REVIEW_RESULTS = [
	"pending",
	"accepted",
	"closed",
	"closed_mod",
] as const;
export type ReviewResult = (typeof REVIEW_RESULTS)[number];

/** Legacy store item id of the "Voting Ticket" (StoreItem.legacyId). */
export const VOTING_TICKET_LEGACY_ITEM_ID = 3698;

/* -------------------------------------------------------------------------- */
/* vote → Vote                                                                 */
/* -------------------------------------------------------------------------- */
const voteSchema = new Schema(
	{
		...legacyField, // id
		allowMultiple: { default: false, type: Boolean }, // allow_multiple
		allowVotingTickets: { default: false, type: Boolean }, // allow_voting_tickets
		banner: { default: "", type: String }, // banner ('' = random default)
		createdAt: { default: Date.now, type: Date }, // created
		deleted: { default: false, type: Boolean }, // deleted (soft delete)
		description: { default: "", type: String }, // description (markdown)
		/** null = no end (legacy end = 0). */
		endsAt: { default: null, type: Date }, // end
		/** Integer cents (legacy max_reward dollars × 100). 0 = no payout. */
		maxReward: { default: 0, min: 0, type: Number }, // max_reward
		/** Integer cents (legacy min_reward dollars × 100). */
		minReward: { default: 0, min: 0, type: Number }, // min_reward
		official: { default: false, type: Boolean }, // official (Featured)
		parentId: { default: null, ref: "Vote", type: ObjectId }, // parent_id (0 → null)
		remarks: { default: "", type: String }, // remarks (close/delete reason)
		/** Recurrence interval as stored by legacy ('0' = not repeating). */
		repeatInterval: { default: "0", type: String }, // repeat_interval
		/** Client idempotency key for creation (new; double-submit returns the same vote). */
		requestId: { type: String },
		result: { default: "pending", enum: REVIEW_RESULTS, type: String }, // result ('' → pending)
		steamId: { index: true, type: String }, // steamid (creator, denormalized SteamID64)
		tags: { default: [], type: [String] }, // tags (', '-joined → array)
		title: { required: true, trim: true, type: String }, // title
		updatedAt: { type: Date },
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → creator
		views: { default: 0, type: Number }, // views
	},
	{ collection: "votes", timestamps: true }
);
voteSchema.plugin(legacyPlugin);
// Voting Board: `-views -_id` over `deleted ∈ [false, null]` (or all, staff).
voteSchema.index({ deleted: 1, views: -1, _id: -1 });
voteSchema.index(
	{ tags: "text", title: "text" },
	{ default_language: "none", name: "vote_search", weights: { title: 3 } }
);
voteSchema.index({ userId: 1, createdAt: -1 });
voteSchema.index({ parentId: 1 });
voteSchema.index(
	{ userId: 1, requestId: 1 },
	{ partialFilterExpression: { requestId: { $gt: "" } }, unique: true }
);

export const VoteModel = defineModel("Vote", voteSchema);
export type Vote = InferSchemaType<typeof voteSchema>;

/* -------------------------------------------------------------------------- */
/* vote_option → VoteOption                                                    */
/* -------------------------------------------------------------------------- */
const voteOptionSchema = new Schema(
	{
		...legacyField, // id
		/** Submission order (legacy ordered by id on the list page). */
		position: { default: 0, type: Number }, // derived from id order
		text: { required: true, type: String }, // text
		voteId: { ref: "Vote", required: true, type: ObjectId }, // vote_id
	},
	{ collection: "vote_options", versionKey: false }
);
voteOptionSchema.plugin(legacyPlugin);
voteOptionSchema.index({ voteId: 1, position: 1 });

export const VoteOptionModel = defineModel("VoteOption", voteOptionSchema);
export type VoteOption = InferSchemaType<typeof voteOptionSchema>;

/* -------------------------------------------------------------------------- */
/* vote_result → VoteResult (one row per selected option)                      */
/* -------------------------------------------------------------------------- */
const voteResultSchema = new Schema(
	{
		...legacyField, // id
		/**
		 * Position of this row within the user's normal (non-ticket) rows for the
		 * vote (0, 1, …). The unique partial index on (voteId, userId, ballotIndex)
		 * makes "one normal submission per user" race-free: a second submission
		 * collides on ballotIndex 0. Migration assigns it sequentially by legacy id.
		 * Ticket rows leave it null.
		 */
		ballotIndex: { default: null, type: Number }, // derived
		createdAt: { default: Date.now, type: Date }, // date
		optionId: { ref: "VoteOption", required: true, type: ObjectId }, // response
		/** Integer cents credited for the submission (same on every row of it; 0 for tickets). */
		reward: { default: 0, type: Number }, // reward
		steamId: { type: String }, // steamid (denormalized SteamID64)
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → voter
		voteId: { ref: "Vote", required: true, type: ObjectId }, // vote_id
		votingTicket: { default: false, type: Boolean }, // voting_ticket
	},
	{ collection: "vote_results", versionKey: false }
);
voteResultSchema.plugin(legacyPlugin);
voteResultSchema.index({ voteId: 1, userId: 1 });
voteResultSchema.index({ voteId: 1, optionId: 1 });
voteResultSchema.index(
	{ voteId: 1, userId: 1, ballotIndex: 1 },
	{
		partialFilterExpression: {
			ballotIndex: { $type: "number" },
			votingTicket: false,
		},
		unique: true,
	}
);

export const VoteResultModel = defineModel("VoteResult", voteResultSchema);
export type VoteResult = InferSchemaType<typeof voteResultSchema>;

/* -------------------------------------------------------------------------- */
/* vote_comment → VoteComment                                                  */
/* -------------------------------------------------------------------------- */
const voteCommentSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		message: { required: true, type: String }, // message (markdown)
		steamId: { type: String }, // steamid (denormalized)
		userId: { ref: "User", required: true, type: ObjectId }, // steamid
		voteId: { ref: "Vote", required: true, type: ObjectId }, // vote_id
	},
	{ collection: "vote_comments", versionKey: false }
);
voteCommentSchema.plugin(legacyPlugin);
voteCommentSchema.index({ voteId: 1, createdAt: 1 });

export const VoteCommentModel = defineModel("VoteComment", voteCommentSchema);
export type VoteComment = InferSchemaType<typeof voteCommentSchema>;

/* -------------------------------------------------------------------------- */
/* workshop → WorkshopSubmission                                               */
/* -------------------------------------------------------------------------- */
export const WORKSHOP_TYPES = [
	"Item",
	"Weapon",
	"Map",
	"Mission",
	"Other",
] as const;
export type WorkshopType = (typeof WORKSHOP_TYPES)[number];

export const WORKSHOP_RARITIES = [
	"Common",
	"Uncommon",
	"Rare",
	"Epic",
	"Legendary",
	"Mythic",
	"Sacred",
	"Exotic",
	"Corrupted",
	"Lost",
] as const;

export const WEAPON_SLOTS = ["Primary", "Secondary", "Melee", "PDA"] as const;

export const TF2_CLASSES = [
	"All-Class",
	"Scout",
	"Soldier",
	"Pyro",
	"Demoman",
	"Heavy",
	"Engineer",
	"Medic",
	"Sniper",
	"Spy",
] as const;

const workshopSchema = new Schema(
	{
		...legacyField, // id
		/** true = creator, false = reuploader / suggestion. */
		author: { default: false, type: Boolean }, // author
		createdAt: { default: Date.now, type: Date }, // created
		deleted: { default: false, type: Boolean }, // deleted
		description: { default: "", type: String }, // description (markdown)
		file: { default: "", type: String }, // file (download URL)
		itemDescription: { default: "", type: String }, // item_description
		/** Name Tag / Chat Dye: hex colour; Name Dye: "redHex,bluHex" (store item order; @hype/contracts/name-tags). */
		itemFunction: { default: "", type: String }, // item_function
		itemImage: { default: "", type: String }, // item_image
		itemName: { default: "", type: String }, // item_name (may contain #RRGGBB codes)
		/** Integer cents (legacy item_price DECIMAL(11,2) dollars × 100). */
		itemPrice: { default: 0, min: 0, type: Number }, // item_price
		itemRarity: { default: "", type: String }, // item_rarity
		itemType: { default: "", type: String }, // item_type (WorkshopFilter type=item)
		mapTypes: { default: [], type: [String] }, // map_types (', '-joined → array)
		missionTypes: { default: [], type: [String] }, // mission_types
		...submissionSocial, // ratingYes/ratingNo, vote sort keys, favouriteCount
		remarks: { default: "", type: String }, // remarks
		result: { default: "pending", enum: REVIEW_RESULTS, type: String }, // result
		source: { default: "", type: String }, // source (URL of the original)
		steamId: { index: true, type: String }, // steamid (denormalized)
		tags: { default: [], type: [String] }, // tags
		thumbnail: { default: "", type: String }, // thumbnail
		title: { required: true, trim: true, type: String }, // title
		type: { default: "Other", enum: WORKSHOP_TYPES, type: String }, // type
		updatedAt: { type: Date },
		userId: { ref: "User", required: true, type: ObjectId }, // steamid → submitter
		views: { default: 0, type: Number }, // views
		weaponClass: { default: [], type: [String] }, // weapon_class
		weaponDescription: { default: "", type: String }, // weapon_description
		weaponImage: { default: "", type: String }, // weapon_image
		weaponName: { default: "", type: String }, // weapon_name
		weaponRarity: { default: "", type: String }, // weapon_rarity
		weaponSlot: { default: "", type: String }, // weapon_slot
	},
	{ collection: "workshop_submissions", timestamps: true }
);
workshopSchema.plugin(legacyPlugin);
// List sorts (SORTS + an _id tie-breaker in the same direction). `deleted` is
// always an $in of point values (visible: [false, null]; staff: all), so each
// value's range is merged in sort order — no in-memory sort.
workshopSchema.index({ deleted: 1, createdAt: -1, _id: -1 });
workshopSchema.index({ deleted: 1, views: -1, _id: -1 });
workshopSchema.plugin(indexSubmissionSocial); // score, best, favourites
workshopSchema.index({ deleted: 1, title: 1, _id: 1 });
// Public search: phrase `$text` instead of an unanchored regex over 5 fields.
workshopSchema.index(
	{
		description: "text",
		itemDescription: "text",
		itemName: "text",
		tags: "text",
		title: "text",
	},
	{
		default_language: "none",
		name: "workshop_search",
		weights: { itemName: 2, tags: 3, title: 5 },
	}
);
workshopSchema.index({ type: 1, result: 1 });
workshopSchema.index({ userId: 1 });

export const WorkshopSubmissionModel = defineModel(
	"WorkshopSubmission",
	workshopSchema
);
export type WorkshopSubmission = InferSchemaType<typeof workshopSchema>;

/* -------------------------------------------------------------------------- */
/* workshop_changelog → WorkshopChangelog (no legacy PK)                       */
/* -------------------------------------------------------------------------- */
const workshopChangelogSchema = new Schema(
	{
		...legacyField, // (table has no id column — left unset)
		createdAt: { default: Date.now, type: Date }, // date
		description: { default: "", type: String }, // description
		steamId: { type: String }, // steamid
		title: { required: true, type: String }, // title
		userId: { ref: "User", required: true, type: ObjectId }, // steamid
		workshopId: {
			ref: "WorkshopSubmission",
			required: true,
			type: ObjectId,
		}, // workshop_id
	},
	{ collection: "workshop_changelogs", versionKey: false }
);
workshopChangelogSchema.plugin(legacyPlugin);
workshopChangelogSchema.index({ workshopId: 1, createdAt: 1 });

export const WorkshopChangelogModel = defineModel(
	"WorkshopChangelog",
	workshopChangelogSchema
);
export type WorkshopChangelog = InferSchemaType<typeof workshopChangelogSchema>;

/* -------------------------------------------------------------------------- */
/* workshop_comment → WorkshopComment                                          */
/* -------------------------------------------------------------------------- */
const workshopCommentSchema = new Schema(
	{
		...legacyField, // id
		createdAt: { default: Date.now, type: Date }, // date
		message: { required: true, type: String }, // message (markdown)
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId }, // steamid
		workshopId: {
			ref: "WorkshopSubmission",
			required: true,
			type: ObjectId,
		}, // workshop_id
	},
	{ collection: "workshop_comments", versionKey: false }
);
workshopCommentSchema.plugin(legacyPlugin);
workshopCommentSchema.index({ workshopId: 1, createdAt: 1 });

export const WorkshopCommentModel = defineModel(
	"WorkshopComment",
	workshopCommentSchema
);
export type WorkshopComment = InferSchemaType<typeof workshopCommentSchema>;

/* -------------------------------------------------------------------------- */
/* workshop_filter → WorkshopFilter (lookup for sidebar + submission selects)  */
/* -------------------------------------------------------------------------- */
export const WORKSHOP_FILTER_TYPES = ["item", "map", "mission"] as const;
export type WorkshopFilterType = (typeof WORKSHOP_FILTER_TYPES)[number];

const workshopFilterSchema = new Schema(
	{
		...legacyField, // id
		name: { required: true, trim: true, type: String }, // name
		type: { enum: WORKSHOP_FILTER_TYPES, required: true, type: String }, // type
	},
	{ collection: "workshop_filters", versionKey: false }
);
workshopFilterSchema.plugin(legacyPlugin);
workshopFilterSchema.index({ type: 1, name: 1 }, { unique: true });

export const WorkshopFilterModel = defineModel(
	"WorkshopFilter",
	workshopFilterSchema
);
export type WorkshopFilter = InferSchemaType<typeof workshopFilterSchema>;

/* -------------------------------------------------------------------------- */
/* workshop_image → WorkshopImage                                              */
/* -------------------------------------------------------------------------- */
const workshopImageSchema = new Schema(
	{
		...legacyField, // id
		description: { default: "", type: String }, // description
		position: { default: 0, type: Number }, // derived from id order
		title: { default: "", type: String }, // title
		/** Legacy wrote `url` but read `image`; both map here (url ?? image). */
		url: { required: true, type: String }, // url / image
		workshopId: {
			ref: "WorkshopSubmission",
			required: true,
			type: ObjectId,
		}, // workshop_id
	},
	{ collection: "workshop_images", versionKey: false }
);
workshopImageSchema.plugin(legacyPlugin);
workshopImageSchema.index({ workshopId: 1, position: 1 });

export const WorkshopImageModel = defineModel(
	"WorkshopImage",
	workshopImageSchema
);
export type WorkshopImage = InferSchemaType<typeof workshopImageSchema>;

/* -------------------------------------------------------------------------- */
/* workshop_rating → WorkshopRating (unique per user + submission)             */
/* -------------------------------------------------------------------------- */
const workshopRatingSchema = new Schema(
	{
		...legacyField, // (no id column — left unset)
		createdAt: { default: Date.now, type: Date }, // date
		/** true = Yes, false = Nope. */
		response: { required: true, type: Boolean }, // response (1/0)
		steamId: { type: String }, // steamid
		userId: { ref: "User", required: true, type: ObjectId }, // steamid
		workshopId: {
			ref: "WorkshopSubmission",
			required: true,
			type: ObjectId,
		}, // workshop_id
	},
	{ collection: "workshop_ratings", versionKey: false }
);
workshopRatingSchema.plugin(legacyPlugin);
workshopRatingSchema.index({ workshopId: 1, userId: 1 }, { unique: true });

export const WorkshopRatingModel = defineModel(
	"WorkshopRating",
	workshopRatingSchema
);
export type WorkshopRating = InferSchemaType<typeof workshopRatingSchema>;

/* -------------------------------------------------------------------------- */
/* workshop_stat → WorkshopStat (weapon attribute lines)                       */
/* -------------------------------------------------------------------------- */
const workshopStatSchema = new Schema(
	{
		...legacyField, // (no id column — left unset)
		description: { default: "", type: String }, // description e.g. '+50% Damage'
		position: { default: 0, type: Number }, // derived from insertion order
		type: { default: "", type: String }, // type e.g. 'Color: red|blue'
		workshopId: {
			ref: "WorkshopSubmission",
			required: true,
			type: ObjectId,
		}, // workshop_id
	},
	{ collection: "workshop_stats", versionKey: false }
);
workshopStatSchema.plugin(legacyPlugin);
workshopStatSchema.index({ workshopId: 1, position: 1 });

export const WorkshopStatModel = defineModel(
	"WorkshopStat",
	workshopStatSchema
);
export type WorkshopStat = InferSchemaType<typeof workshopStatSchema>;

/* -------------------------------------------------------------------------- */
/* Legacy table map (consumed by the migration tooling).                       */
/* -------------------------------------------------------------------------- */
export const workshopLegacyTableMap = {
	vote: {
		collection: "votes",
		fields: {
			allow_multiple: "allowMultiple",
			allow_voting_tickets: "allowVotingTickets",
			banner: "banner",
			created: "createdAt", // unix ts → Date
			deleted: "deleted",
			description: "description",
			end: "endsAt", // unix ts; 0 → null (no end)
			id: "legacyId",
			max_reward: "maxReward", // dollars → cents
			min_reward: "minReward", // dollars → cents
			official: "official",
			parent_id: "parentId", // 0 → null
			remarks: "remarks",
			repeat_interval: "repeatInterval", // stored as string
			result: "result", // '' → 'pending'
			steamid: "userId", // Steam3 → User; also fills steamId (SteamID64)
			tags: "tags", // ', '-split
			title: "title",
			views: "views",
		},
		model: "Vote",
		refs: { parent_id: "Vote", steamid: "User" },
	},
	vote_comment: {
		collection: "vote_comments",
		fields: {
			date: "createdAt",
			id: "legacyId",
			message: "message",
			steamid: "userId",
			vote_id: "voteId",
		},
		model: "VoteComment",
		refs: { steamid: "User", vote_id: "Vote" },
	},
	vote_option: {
		collection: "vote_options",
		fields: {
			id: "legacyId", // also determines `position` (id ASC within vote)
			text: "text",
			vote_id: "voteId",
		},
		model: "VoteOption",
		refs: { vote_id: "Vote" },
	},
	vote_result: {
		collection: "vote_results",
		fields: {
			date: "createdAt",
			id: "legacyId",
			response: "optionId",
			reward: "reward", // dollars → cents
			steamid: "userId",
			vote_id: "voteId",
			// Non-ticket rows also get ballotIndex 0..n per (vote, user) by id ASC.
			voting_ticket: "votingTicket",
		},
		model: "VoteResult",
		refs: { response: "VoteOption", steamid: "User", vote_id: "Vote" },
	},
	workshop: {
		collection: "workshop_submissions",
		fields: {
			author: "author",
			created: "createdAt",
			deleted: "deleted",
			description: "description",
			file: "file",
			id: "legacyId",
			item_description: "itemDescription",
			item_function: "itemFunction",
			item_image: "itemImage",
			item_name: "itemName",
			item_price: "itemPrice", // dollars → cents
			item_rarity: "itemRarity",
			item_type: "itemType",
			map_types: "mapTypes", // ', '-split
			mission_types: "missionTypes", // ', '-split
			remarks: "remarks",
			result: "result", // '' → 'pending'
			source: "source",
			steamid: "userId",
			tags: "tags", // ', '-split
			thumbnail: "thumbnail",
			title: "title",
			type: "type", // normalised to Item|Weapon|Map|Mission|Other
			views: "views",
			weapon_class: "weaponClass", // ', '-split
			weapon_description: "weaponDescription",
			weapon_image: "weaponImage",
			weapon_name: "weaponName",
			weapon_rarity: "weaponRarity",
			weapon_slot: "weaponSlot",
		},
		model: "WorkshopSubmission",
		refs: { steamid: "User" },
	},
	workshop_changelog: {
		collection: "workshop_changelogs",
		fields: {
			date: "createdAt",
			description: "description",
			steamid: "userId",
			title: "title",
			workshop_id: "workshopId",
		},
		model: "WorkshopChangelog",
		refs: { steamid: "User", workshop_id: "WorkshopSubmission" },
	},
	workshop_comment: {
		collection: "workshop_comments",
		fields: {
			date: "createdAt",
			id: "legacyId",
			message: "message",
			steamid: "userId",
			workshop_id: "workshopId",
		},
		model: "WorkshopComment",
		refs: { steamid: "User", workshop_id: "WorkshopSubmission" },
	},
	workshop_filter: {
		collection: "workshop_filters",
		fields: { id: "legacyId", name: "name", type: "type" },
		model: "WorkshopFilter",
		refs: {},
	},
	workshop_image: {
		collection: "workshop_images",
		fields: {
			description: "description",
			id: "legacyId",
			// Dropped as a separate field: legacy read/write mismatch — migrate as url ?? image.
			image: null,
			title: "title",
			url: "url",
			workshop_id: "workshopId",
		},
		model: "WorkshopImage",
		refs: { workshop_id: "WorkshopSubmission" },
	},
	workshop_rating: {
		collection: "workshop_ratings",
		fields: {
			date: "createdAt",
			// 1/0 → boolean; recompute WorkshopSubmission.ratingYes/ratingNo after import.
			response: "response",
			steamid: "userId",
			workshop_id: "workshopId",
		},
		model: "WorkshopRating",
		refs: { steamid: "User", workshop_id: "WorkshopSubmission" },
	},
	workshop_stat: {
		collection: "workshop_stats",
		fields: {
			description: "description",
			type: "type",
			workshop_id: "workshopId",
		},
		model: "WorkshopStat",
		refs: { workshop_id: "WorkshopSubmission" },
	},
} as const;
