// Work package: titles (`@hype/contracts/titles-catalog`).
//
// A title is held by one player for a period, then moves on. Daily titles are
// held for one UTC day, the region owner titles for one UTC week.
import { type InferSchemaType, type Model, Schema } from "mongoose";

import { defineModel } from "../lib/model";
import { UserChallengeModel } from "./challenges";
import { CoinflipModel } from "./coinflip";
import { PaymentOrderModel, ShopPurchaseModel } from "./commerce";
import { ForumCommentLikeModel } from "./forum";
import { XpDayModel } from "./game-economy";
import { GamePlaytimeDayModel } from "./game-players-chat";
import { MarketListingModel } from "./market";
import { ContractRunModel } from "./progression";
import { PostLikeModel } from "./social";
import { SupplyOrderModel } from "./supply";

const { ObjectId } = Schema.Types;

export const TITLE_PERIODS = ["day", "week"] as const;

/**
 * DailyTitle: one title for one period. Unique on (day, titleId), so a title
 * has one row per period and the award job can run twice without a second
 * winner. `day` is the first UTC day of the period it is HELD: the day itself
 * for daily titles, the Monday for the weekly region owner titles.
 *
 * A row without `userId` is a period in which the title rests (nobody reached
 * the minimum): it is stored so that a later run does not award it after all.
 * A revoked row keeps its player for the record and counts as resting.
 */
const dailyTitleSchema = new Schema(
	{
		awardedAt: { required: true, type: Date },
		/** Benefit while held: XP boost in percent (region owner), 0 = none. */
		boostPct: { default: 0, min: 0, type: Number },
		/** First UTC day of the period it is held, "YYYY-MM-DD". */
		day: { required: true, type: String },
		/** The moment it moves on (exclusive). */
		endsAt: { required: true, type: Date },
		period: { enum: TITLE_PERIODS, required: true, type: String },
		revokedAt: { type: Date },
		revokedById: { ref: "User", type: ObjectId },
		revokedReason: { type: String },
		/** Start of the period it is held. */
		startsAt: { required: true, type: Date },
		steamId: { type: String },
		titleId: { required: true, type: String },
		userId: { ref: "User", type: ObjectId },
		/** The winning number (seconds for time titles). */
		value: { default: 0, min: 0, type: Number },
	},
	{ collection: "daily_titles", versionKey: false }
);
// One row per title and period; also "the rows of this day / this week".
dailyTitleSchema.index({ day: 1, titleId: 1 }, { unique: true });
// A profile's titles: held now and the history line.
dailyTitleSchema.index({ userId: 1, day: -1 });

export const DailyTitleModel = defineModel("DailyTitle", dailyTitleSchema);
export type DailyTitle = InferSchemaType<typeof dailyTitleSchema>;

/* -------------------------------------------------------------------------- */
/* Indexes the title races read on other packages' collections.               */
/* Every race is one aggregation over one UTC day (or week) of a collection,  */
/* so each needs an index that starts with that time. They are declared here, */
/* next to the only reader, instead of in nine model files (several of which  */
/* are on the long-file list and must not grow).                              */
/* -------------------------------------------------------------------------- */
type IndexKeys = Record<string, 1 | -1>;

function raceIndex(
	// biome-ignore lint/suspicious/noExplicitAny: any model's schema takes an index
	model: Model<any>,
	keys: IndexKeys,
	options: Record<string, unknown> = {}
): void {
	const wanted = JSON.stringify(keys);
	// `defineModel` reuses a compiled model on hot reload: declare once.
	const declared = model.schema
		.indexes()
		.some(([existing]) => JSON.stringify(existing) === wanted);
	if (!declared) {
		model.schema.index(keys, options);
	}
}

// Gift Giver: gifts (purchases with a recipient) of one day.
raceIndex(
	ShopPurchaseModel,
	{ createdAt: 1 },
	{ partialFilterExpression: { recipientId: { $exists: true } } }
);
// Gift Giver: gift cards bought through Polar, fulfilled in one day (#1106).
// Item gifts are read off the drops feed, whose window index has createdAt.
raceIndex(PaymentOrderModel, { slug: 1, fulfilledAt: 1 });
// Gift Giver: supply orders that arrived in one day.
raceIndex(SupplyOrderModel, { deliveredAt: 1 });
// Fast Learner and the region owners: the XP rows of one day or one week.
raceIndex(XpDayModel, { date: 1 });
// Clock Puncher: the playtime rows of one day.
raceIndex(GamePlaytimeDayModel, { day: 1 });
// Contract Killer / Task Master: completions of one day.
raceIndex(ContractRunModel, { completedAt: 1 });
raceIndex(UserChallengeModel, { completedAt: 1 });
// Arms Dealer: listings sold in one day.
raceIndex(MarketListingModel, { status: 1, closedAt: 1 });
// Coin Shark: coinflips that ended in one day.
raceIndex(CoinflipModel, { ended: 1, endedAt: 1 });
// Crowd Pleaser / Helping Hand: likes given in one day.
raceIndex(PostLikeModel, { createdAt: 1 });
raceIndex(ForumCommentLikeModel, { createdAt: 1 });
