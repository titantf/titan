// Community votes (polls with optional payouts and voting tickets), split out of
// ./workshop. Legacy tables: vote, vote_option, vote_result, vote_comment; their
// column map is with the other workshop tables in ./workshop.
import { type InferSchemaType, Schema } from "mongoose";

import { legacyField, legacyPlugin } from "../lib/legacy";
import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/**
 * Shared moderation state (legacy `result`: '' | pending | accepted | closed |
 * closed_mod). `changes`: staff asked the maker of a mission for changes; votes
 * and other submissions never have it.
 */
export const REVIEW_RESULTS = [
	"pending",
	"accepted",
	"changes",
	"closed",
	"closed_mod",
] as const;
export type ReviewResult = (typeof REVIEW_RESULTS)[number];

/** What a community vote is about (#399). Votes from before the field have none stored. */
export const VOTE_CATEGORIES = ["bug", "suggestion", "none"] as const;
export type VoteCategory = (typeof VOTE_CATEGORIES)[number];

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
		category: { default: "none", enum: VOTE_CATEGORIES, type: String }, // new (#399)
		createdAt: { default: Date.now, type: Date }, // created
		deleted: { default: false, type: Boolean }, // deleted (soft delete)
		description: { default: "", type: String }, // description (markdown)
		/** The last edit of the vote itself: a view or a ballot moves `updatedAt` too. */
		editedAt: { type: Date },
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
// Staff queue (#393): votes nobody reviewed yet, oldest first.
voteSchema.index({ result: 1, createdAt: 1, _id: 1 });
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
		/**
		 * Integer cents for the correct answer of a quiz (#394): set once, when the
		 * vote is over; 0 = correct, but no reward for this voter.
		 */
		quizReward: { type: Number },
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
// The tallies count votes and tickets per option from the index alone: the
// Voting Board does so for every vote on it, on each visit.
voteResultSchema.index({ voteId: 1, optionId: 1, votingTicket: 1 });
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
