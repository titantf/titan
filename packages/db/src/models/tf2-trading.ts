// Work package: tf2 (trading board, from party.tf's Outpost)
//
// Player-to-player TF2 trading posts: Outpost-style listings (haves from the
// poster's own backpack for wants) and backpack.tf-style classifieds (buy and
// sell orders priced in keys and metal), with comments, bookmarks, reports
// and moderation, and a short cache of Steam backpack reads. Prices are keys
// and metal only; nothing here touches credits, gems, wallets or titan's
// own inventory, market or trade offers. Collections carry a `tf2_` prefix.
// Shapes are typed by @hype/contracts/tf2-trading, so a field cannot drift
// from its zod schema without a type error here.

import type { Intent } from "@hype/contracts/tf2-trading/classified";
import { INTENTS } from "@hype/contracts/tf2-trading/classified";
import type { ItemSpec } from "@hype/contracts/tf2-trading/item-spec";
import {
	KILLSTREAK_TIERS,
	QUALITIES,
	TF2_CLASSES,
} from "@hype/contracts/tf2-trading/item-spec";
import type {
	DescribedItem,
	OwnedItem,
} from "@hype/contracts/tf2-trading/items";
import type { Want } from "@hype/contracts/tf2-trading/listing";
import { WANT_KINDS } from "@hype/contracts/tf2-trading/listing";
import type {
	ReportState,
	ReportTargetKind,
} from "@hype/contracts/tf2-trading/moderation";
import {
	REPORT_REASONS,
	REPORT_STATES,
	REPORT_TARGET_KINDS,
} from "@hype/contracts/tf2-trading/moderation";
import type { PostKind, PostStatus } from "@hype/contracts/tf2-trading/posts";
import { POST_KINDS, POST_STATUSES } from "@hype/contracts/tf2-trading/posts";
import type { Price } from "@hype/contracts/tf2-trading/price";
import type mongoose from "mongoose";
import type { Types } from "mongoose";
import { Schema } from "mongoose";

import { defineModel } from "../lib/model";

const { ObjectId } = Schema.Types;

/* -------------------------------------------------------------------------- */
/* Item sub-documents                                                          */
/* -------------------------------------------------------------------------- */

/** Attributes left out of a spec are left out of the document ("any"). */
const itemSpecSchema = new Schema<ItemSpec>(
	{
		australium: { type: Boolean },
		craftable: { type: Boolean },
		craftNumber: { type: Number },
		defindex: { required: true, type: Number },
		effect: { type: Number },
		elevatedStrange: { type: Boolean },
		festivized: { type: Boolean },
		killstreak: { enum: KILLSTREAK_TIERS, type: Number },
		paint: { type: Number },
		quality: { enum: QUALITIES, type: String },
	},
	{ _id: false }
);

const describedItemFields = {
	classes: [{ enum: TF2_CLASSES, type: String }],
	iconUrl: { required: true, type: String },
	name: { required: true, type: String },
	spec: { required: true, type: itemSpecSchema },
};

const describedItemSchema = new Schema<DescribedItem>(describedItemFields, {
	_id: false,
});

const ownedItemSchema = new Schema<OwnedItem>(
	{
		...describedItemFields,
		assetId: { required: true, type: String },
		tradable: { required: true, type: Boolean },
	},
	{ _id: false }
);

/** Keys and metal in scrap, both whole numbers (see contracts price.ts). */
const priceSchema = new Schema<Price>(
	{
		keys: { min: 0, required: true, type: Number, validate: Number.isInteger },
		scrap: { min: 0, required: true, type: Number, validate: Number.isInteger },
	},
	{ _id: false }
);

/** One sub-document for the three kinds of want; `kind` says which fields are set. */
const wantSchema = new Schema<Want>(
	{
		item: { type: describedItemSchema },
		kind: { enum: WANT_KINDS, required: true, type: String },
		price: { type: priceSchema },
		text: { type: String },
	},
	{ _id: false }
);

/* -------------------------------------------------------------------------- */
/* Posts: one collection, listings and classifieds as discriminators           */
/* -------------------------------------------------------------------------- */

export interface Tf2PostDoc {
	_id: Types.ObjectId;
	bumpedAt: Date;
	closedAt: Date | null;
	/** Visible comments (not hidden, not deleted), kept by the comment services. */
	commentCount: number;
	createdAt: Date;
	hidden: boolean;
	hiddenAt: Date | null;
	hiddenBy: Types.ObjectId | null;
	hiddenReason: string | null;
	kind: PostKind;
	note: string;
	ownerId: Types.ObjectId;
	/** From the signed-in user's linked Steam account, never from the client. */
	ownerSteamId: string;
	status: PostStatus;
	updatedAt: Date;
}

export interface Tf2ListingDoc extends Tf2PostDoc {
	haves: OwnedItem[];
	kind: "listing";
	tradeOfferUrl: string;
	wants: Want[];
}

export interface Tf2ClassifiedDoc extends Tf2PostDoc {
	/** The owned asset of a sell order; null for buy orders. */
	assetId: string | null;
	intent: Intent;
	item: DescribedItem;
	kind: "classified";
	price: Price;
	tradeOfferUrl: string | null;
}

const postSchema = new Schema<Tf2PostDoc>(
	{
		bumpedAt: { required: true, type: Date },
		closedAt: { default: null, type: Date },
		commentCount: { default: 0, min: 0, type: Number },
		hidden: { default: false, required: true, type: Boolean },
		hiddenAt: { default: null, type: Date },
		hiddenBy: { default: null, ref: "User", type: ObjectId },
		hiddenReason: { default: null, type: String },
		kind: { enum: POST_KINDS, required: true, type: String },
		note: { default: "", type: String },
		ownerId: { ref: "User", required: true, type: ObjectId },
		ownerSteamId: { required: true, type: String },
		status: {
			default: "open",
			enum: POST_STATUSES,
			required: true,
			type: String,
		},
	},
	{ collection: "tf2_trade_posts", discriminatorKey: "kind", timestamps: true }
);
// Every index sits on the base schema (one collection), ordered equality
// fields first, then the sort, ending in _id so each cursor page reads its
// rows from the index. Key order matters, so they are built as lists.
const indexOf = (...fields: [string, 1 | -1][]) => Object.fromEntries(fields);
// The board: newest bump first among live, visible posts of one kind.
postSchema.index(
	indexOf(
		["kind", 1],
		["hidden", 1],
		["status", 1],
		["bumpedAt", -1],
		["_id", -1]
	)
);
// The same board read newest written first (sort=newest).
postSchema.index(
	indexOf(
		["kind", 1],
		["hidden", 1],
		["status", 1],
		["createdAt", -1],
		["_id", -1]
	)
);
// A trader's own posts, the live-post caps, the trader page counts and the
// browse lists filtered by owner.
postSchema.index(
	indexOf(
		["ownerId", 1],
		["kind", 1],
		["status", 1],
		["bumpedAt", -1],
		["_id", -1]
	)
);
// The trader page: a trader is known by their latest visible post.
postSchema.index(
	indexOf(["ownerSteamId", 1], ["hidden", 1], ["bumpedAt", -1], ["_id", -1])
);
// Listings offering or wanting one item, newest bump first.
postSchema.index(
	indexOf(
		["haves.spec.defindex", 1],
		["status", 1],
		["bumpedAt", -1],
		["_id", -1]
	)
);
postSchema.index(
	indexOf(
		["wants.item.spec.defindex", 1],
		["status", 1],
		["bumpedAt", -1],
		["_id", -1]
	)
);
// The item searches read newest written first (sort=newest).
for (const item of [
	"haves.spec.defindex",
	"wants.item.spec.defindex",
	"item.spec.defindex",
]) {
	postSchema.index(
		indexOf([item, 1], ["status", 1], ["createdAt", -1], ["_id", -1])
	);
}
// An asset is in at most one live listing of its owner.
postSchema.index(indexOf(["haves.assetId", 1], ["status", 1]));
// Orders for one item, newest bump first (classifieds browse by item).
postSchema.index(
	indexOf(
		["item.spec.defindex", 1],
		["status", 1],
		["bumpedAt", -1],
		["_id", -1]
	)
);
// The order book and matching: asks cheapest first, bids dearest first, the
// oldest order first at one price.
postSchema.index(
	indexOf(
		["item.spec.defindex", 1],
		["intent", 1],
		["status", 1],
		["price.keys", 1],
		["price.scrap", 1],
		["bumpedAt", 1],
		["_id", 1]
	)
);
postSchema.index(
	indexOf(
		["item.spec.defindex", 1],
		["intent", 1],
		["status", 1],
		["price.keys", -1],
		["price.scrap", -1],
		["bumpedAt", 1],
		["_id", 1]
	)
);
// An asset has at most one live sell order.
postSchema.index(indexOf(["assetId", 1], ["status", 1]), {
	partialFilterExpression: { assetId: { $gt: "" } },
});

export const Tf2TradePostModel = defineModel<Schema<Tf2PostDoc>>(
	"Tf2TradePost",
	postSchema
);

const listingSchema = new Schema<Tf2ListingDoc>({
	haves: { required: true, type: [ownedItemSchema] },
	tradeOfferUrl: { required: true, type: String },
	wants: { required: true, type: [wantSchema] },
});

const classifiedSchema = new Schema<Tf2ClassifiedDoc>({
	assetId: { default: null, type: String },
	intent: { enum: INTENTS, required: true, type: String },
	item: { required: true, type: describedItemSchema },
	price: { required: true, type: priceSchema },
	tradeOfferUrl: { default: null, type: String },
});

/** A discriminator compiled once, as defineModel does for models (HMR-safe). */
function defineKind<T extends Tf2PostDoc>(
	name: string,
	schema: Schema<T>,
	value: T["kind"]
): mongoose.Model<T> {
	const known = mongoose.models[name] as mongoose.Model<T> | undefined;
	return (
		known ??
		(
			Tf2TradePostModel as unknown as mongoose.Model<Tf2PostDoc>
		).discriminator<T>(name, schema, value)
	);
}

/** Outpost-style listings: haves from the owner's backpack for wants. */
export const Tf2ListingModel = defineKind<Tf2ListingDoc>(
	"Tf2Listing",
	listingSchema,
	"listing"
);

/** backpack.tf-style buy and sell orders at a price in keys and metal. */
export const Tf2ClassifiedModel = defineKind<Tf2ClassifiedDoc>(
	"Tf2Classified",
	classifiedSchema,
	"classified"
);

/* -------------------------------------------------------------------------- */
/* Comments under a post                                                       */
/* -------------------------------------------------------------------------- */

export interface Tf2CommentDoc {
	_id: Types.ObjectId;
	authorId: Types.ObjectId;
	authorSteamId: string;
	/** Plain text, held to the offer rule when written. */
	body: string;
	createdAt: Date;
	deleted: boolean;
	deletedAt: Date | null;
	/** The author, or the moderator who removed it. */
	deletedBy: Types.ObjectId | null;
	deletedReason: string | null;
	editedAt: Date | null;
	hidden: boolean;
	hiddenAt: Date | null;
	hiddenBy: Types.ObjectId | null;
	hiddenReason: string | null;
	postId: Types.ObjectId;
	postKind: PostKind;
	updatedAt: Date;
}

const commentSchema = new Schema<Tf2CommentDoc>(
	{
		authorId: { ref: "User", required: true, type: ObjectId },
		authorSteamId: { required: true, type: String },
		body: { required: true, type: String },
		deleted: { default: false, required: true, type: Boolean },
		deletedAt: { default: null, type: Date },
		deletedBy: { default: null, ref: "User", type: ObjectId },
		deletedReason: { default: null, type: String },
		editedAt: { default: null, type: Date },
		hidden: { default: false, required: true, type: Boolean },
		hiddenAt: { default: null, type: Date },
		hiddenBy: { default: null, ref: "User", type: ObjectId },
		hiddenReason: { default: null, type: String },
		postId: { ref: "Tf2TradePost", required: true, type: ObjectId },
		postKind: { enum: POST_KINDS, required: true, type: String },
	},
	{ collection: "tf2_trade_comments", timestamps: true }
);
// A post's thread, oldest first; moderators read hidden ones too ($in on hidden).
commentSchema.index(
	indexOf(
		["postId", 1],
		["deleted", 1],
		["hidden", 1],
		["createdAt", 1],
		["_id", 1]
	)
);

export const Tf2TradeCommentModel = defineModel(
	"Tf2TradeComment",
	commentSchema
);

/* -------------------------------------------------------------------------- */
/* Reports and their resolution                                                */
/* -------------------------------------------------------------------------- */

export interface Tf2ReportDoc {
	_id: Types.ObjectId;
	createdAt: Date;
	details: string;
	/** The post the target is or sits under (the post itself for post reports). */
	postId: Types.ObjectId;
	reason: (typeof REPORT_REASONS)[number];
	reporterId: Types.ObjectId;
	resolvedAt: Date | null;
	resolvedBy: Types.ObjectId | null;
	state: ReportState;
	targetId: Types.ObjectId;
	targetKind: ReportTargetKind;
	updatedAt: Date;
}

const reportSchema = new Schema<Tf2ReportDoc>(
	{
		details: { default: "", type: String },
		postId: { ref: "Tf2TradePost", required: true, type: ObjectId },
		reason: { enum: REPORT_REASONS, required: true, type: String },
		reporterId: { ref: "User", required: true, type: ObjectId },
		resolvedAt: { default: null, type: Date },
		resolvedBy: { default: null, ref: "User", type: ObjectId },
		state: {
			default: "open",
			enum: REPORT_STATES,
			required: true,
			type: String,
		},
		targetId: { required: true, type: ObjectId },
		targetKind: { enum: REPORT_TARGET_KINDS, required: true, type: String },
	},
	{ collection: "tf2_trade_reports", timestamps: true }
);
// One report per reporter and target.
reportSchema.index(indexOf(["reporterId", 1], ["targetId", 1]), {
	unique: true,
});
// The moderation queue: newest first within a state.
reportSchema.index(indexOf(["state", 1], ["createdAt", -1], ["_id", -1]));
// Resolving the open reports of one target.
reportSchema.index(indexOf(["targetId", 1], ["state", 1]));

export const Tf2TradeReportModel = defineModel("Tf2TradeReport", reportSchema);

/* -------------------------------------------------------------------------- */
/* Bookmarks                                                                   */
/* -------------------------------------------------------------------------- */

export interface Tf2BookmarkDoc {
	_id: Types.ObjectId;
	createdAt: Date;
	kind: PostKind;
	postId: Types.ObjectId;
	userId: Types.ObjectId;
}

const bookmarkSchema = new Schema<Tf2BookmarkDoc>(
	{
		createdAt: { default: Date.now, type: Date },
		kind: { enum: POST_KINDS, required: true, type: String },
		postId: { ref: "Tf2TradePost", required: true, type: ObjectId },
		userId: { ref: "User", required: true, type: ObjectId },
	},
	{ collection: "tf2_trade_bookmarks", versionKey: false }
);
// One bookmark per user and post: setting it twice is a no-op.
bookmarkSchema.index(indexOf(["userId", 1], ["postId", 1]), { unique: true });
// A user's bookmarks, newest first, all kinds or one kind.
bookmarkSchema.index(indexOf(["userId", 1], ["createdAt", -1], ["_id", -1]));
bookmarkSchema.index(
	indexOf(["userId", 1], ["kind", 1], ["createdAt", -1], ["_id", -1])
);

export const Tf2TradeBookmarkModel = defineModel(
	"Tf2TradeBookmark",
	bookmarkSchema
);

/* -------------------------------------------------------------------------- */
/* Backpack cache                                                              */
/* -------------------------------------------------------------------------- */

/** A cached read of one Steam backpack. MongoDB drops it at expiresAt. */
export interface Tf2BackpackSnapshotDoc {
	_id: Types.ObjectId;
	expiresAt: Date;
	fetchedAt: Date;
	items: OwnedItem[];
	steamId: string;
	totalAssets: number;
}

const backpackSnapshotSchema = new Schema<Tf2BackpackSnapshotDoc>(
	{
		expiresAt: { required: true, type: Date },
		fetchedAt: { required: true, type: Date },
		items: { required: true, type: [ownedItemSchema] },
		steamId: { required: true, type: String, unique: true },
		totalAssets: { required: true, type: Number },
	},
	{ collection: "tf2_backpack_snapshots", versionKey: false }
);
backpackSnapshotSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Tf2BackpackSnapshotModel = defineModel(
	"Tf2BackpackSnapshot",
	backpackSnapshotSchema
);
