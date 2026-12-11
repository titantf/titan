// "Overview" tab of the statistics dashboard (load_statistics.php): totals
// across every package, read from the owning packages' typed models.
import type { Metric, StatisticsData } from "@hype/contracts/stats";
import {
	CasinoCounterModel,
	CommentModel,
	CouponClaimModel,
	DonationModel,
	EmoteModel,
	ExchangeOrderModel,
	ForumCommentModel,
	ForumThreadModel,
	HelpArticleModel,
	InventoryItemModel,
	NotificationModel,
	PostModel,
	ProfileModel,
	ServerPlaytimeModel,
	StaffApplicationModel,
	StoreItemModel,
	SummerChallengeModel,
	SupportReportModel,
} from "@hype/db";

import {
	COMMENT_LIKES,
	FORUM_COMMENT_LIKES,
	POST_LIKES,
	POST_SUBSCRIPTIONS,
	THREAD_REACTIONS,
	THREAD_SUBSCRIPTIONS,
} from "./activity-leaderboard";
import { countryCode } from "./countries";
import { calculateLevel } from "./formulas";
import { countLinkedTotal, NOT_DELETED, sumWhere } from "./sources";
import { playerWindows } from "./statistics-players";
import { SECONDS_TO_HOURS } from "./statistics-series";

type Overview = StatisticsData["overview"];

/** Legacy `casino_counters` key of the break-the-safe attempt counter (safe.ts bumps it). */
export const BTS_TRIED_KEY = "bts_tried";
/** Legacy donation currency: the "Donations received" tile is in SG$. */
export const DONATIONS_CURRENCY = "SGD";
/** Legacy: refined cashed out = SUM(Withdraw Gems amount in scrap) / 9. */
const SCRAP_PER_REFINED = 9;
/** Legacy estimate of real money from Buy Gems orders: amount / 900 × 0.83. */
const GEMS_PER_DOLLAR = 900;
const GEMS_PAYOUT_RATE = 0.83;

const round2 = (n: number) => Math.round(n * 100) / 100;

async function generalTotals(): Promise<Record<string, Metric>> {
	const [[totals], countryValues, itemsAvailable, inventory, hours] =
		await Promise.all([
			ProfileModel.aggregate<Record<string, number>>([
				{
					$group: {
						_id: null,
						assists: { $sum: "$stats.assists" },
						credits: { $sum: "$credits" },
						deaths: { $sum: "$stats.deaths" },
						gems: { $sum: "$gems" },
						kills: { $sum: "$stats.kills" },
						players: { $sum: 1 },
						questsCompleted: { $sum: "$stats.questsCompleted" },
						robotAssists: { $sum: "$stats.robotAssists" },
						robotDeaths: { $sum: "$stats.robotDeaths" },
						robotKills: { $sum: "$stats.robotKills" },
						roundsWon: { $sum: "$stats.roundsWon" },
						xp: { $sum: "$score" },
					},
				},
			]),
			ProfileModel.distinct("country"),
			StoreItemModel.countDocuments({ quality: { $ne: "Titanium" } }).exec(),
			sumWhere(InventoryItemModel, "$quantity"),
			ServerPlaytimeModel.aggregate<Record<string, number>>([
				{
					$group: {
						_id: null,
						blu: { $sum: "$blu" },
						red: { $sum: "$red" },
						spec: { $sum: "$spectator" },
						total: { $sum: "$total" },
					},
				},
			]),
		]);
	const countries = new Set(
		countryValues.map((c) => countryCode(String(c))).filter(Boolean)
	);
	const xp = totals?.xp ?? 0;
	const playtime = hours[0] ?? {};
	const hoursOf = (k: string) => round2((playtime[k] ?? 0) / SECONDS_TO_HOURS);
	const total = (k: string) => totals?.[k] ?? 0;
	return {
		assists: total("assists"),
		communityLevel: calculateLevel(xp),
		countries: countries.size,
		credits: total("credits"),
		deaths: total("deaths"),
		gems: total("gems"),
		hoursBlu: hoursOf("blu"),
		hoursPlayed: hoursOf("total"),
		hoursRed: hoursOf("red"),
		hoursSpec: hoursOf("spec"),
		itemsAvailable,
		itemsInCirculation: inventory,
		kills: total("kills"),
		players: total("players"),
		questsCompleted: total("questsCompleted"),
		robotAssists: total("robotAssists"),
		robotDeaths: total("robotDeaths"),
		robotKills: total("robotKills"),
		roundsWon: total("roundsWon"),
		xp,
	};
}

/** Σ donation amounts per currency, major units (amountCents / 100). */
async function donationsByCurrency(): Promise<Map<string, number>> {
	const rows = await DonationModel.aggregate<{ _id: string; cents: number }>([
		{
			$group: {
				_id: { $toUpper: { $ifNull: ["$currency", DONATIONS_CURRENCY] } },
				cents: { $sum: "$amountCents" },
			},
		},
	]);
	return new Map(rows.map((r) => [r._id, r.cents / 100]));
}

async function others(): Promise<
	Pick<Overview, "donations" | "others"> & {
		helpArticles: number;
		emotes: number;
	}
> {
	const [
		contentPack,
		notifications,
		gemsExchangeOrders,
		scrap,
		donations,
		gemOrders,
		couponsClaimed,
		reports,
		applications,
		emotes,
		helpArticles,
	] = await Promise.all([
		// Legacy "Installed Content Pack" = COUNT(user WHERE mute = 0).
		ProfileModel.countDocuments({ "gameSettings.mute": { $ne: true } }).exec(),
		NotificationModel.estimatedDocumentCount().exec(),
		ExchangeOrderModel.countDocuments({}).exec(),
		// Legacy: SUM(amount) WHERE status = 1 (delivered) AND type = 'Withdraw Gems'.
		sumWhere(ExchangeOrderModel, "$amount", {
			status: "delivered",
			type: "Withdraw Gems",
		}),
		donationsByCurrency(),
		sumWhere(ExchangeOrderModel, "$amount", {
			status: "delivered",
			type: "Buy Gems",
		}),
		CouponClaimModel.countDocuments({}).exec(),
		SupportReportModel.countDocuments({}).exec(),
		StaffApplicationModel.countDocuments({}).exec(),
		EmoteModel.countDocuments({}).exec(),
		HelpArticleModel.countDocuments({ status: "published" }).exec(),
	]);
	const donationsReceived = round2(
		(donations.get(DONATIONS_CURRENCY) ?? 0) +
			(gemOrders / GEMS_PER_DOLLAR) * GEMS_PAYOUT_RATE
	);
	return {
		donations: {
			currency: DONATIONS_CURRENCY,
			otherCurrencies: [...donations.entries()]
				.filter(([currency]) => currency !== DONATIONS_CURRENCY)
				.map(([currency, amount]) => ({
					amount: round2(amount),
					amountCents: Math.round(amount * 100),
					currency,
				}))
				.sort((a, b) => a.currency.localeCompare(b.currency)),
		},
		emotes,
		helpArticles,
		others: {
			applications,
			contentPack,
			couponsClaimed,
			donationsReceived,
			gemsExchangeOrders,
			notifications,
			refinedCashedOut: round2(scrap / SCRAP_PER_REFINED),
			reports,
		},
	};
}

async function events(): Promise<Overview["events"]> {
	const [[sums], summer, bts] = await Promise.all([
		ProfileModel.aggregate<Record<string, number>>([
			{
				$group: {
					_id: null,
					killingCamp: { $sum: "$stats.battlepassKillingCamp" },
					summerWar: { $sum: "$stats.coinSummerWar2017" },
					tourOfDestruction: { $sum: "$stats.battlepassTourOfDestruction" },
				},
			},
		]),
		SummerChallengeModel.findOne({}).lean(),
		CasinoCounterModel.findOne({ key: BTS_TRIED_KEY }).lean(),
	]);
	return {
		breakTheSafeAttempts: bts?.value ?? 0,
		killingCampLevel: sums?.killingCamp ?? 0,
		summerChallenge2017Damage: summer?.total ?? 0,
		summerWar2017Points: sums?.summerWar ?? 0,
		tourOfDestructionLevel: sums?.tourOfDestruction ?? 0,
	};
}

async function community(): Promise<Pick<Overview, "activity" | "forums">> {
	const [
		posts,
		comments,
		postLiked,
		commentLiked,
		postSubscribed,
		threads,
		forumComments,
		threadReactions,
		forumCommentLikes,
		threadSubscribed,
	] = await Promise.all([
		PostModel.countDocuments(NOT_DELETED).exec(),
		CommentModel.countDocuments(NOT_DELETED).exec(),
		countLinkedTotal(POST_LIKES),
		countLinkedTotal(COMMENT_LIKES),
		countLinkedTotal(POST_SUBSCRIPTIONS),
		ForumThreadModel.countDocuments(NOT_DELETED).exec(),
		ForumCommentModel.countDocuments(NOT_DELETED).exec(),
		countLinkedTotal(THREAD_REACTIONS),
		countLinkedTotal(FORUM_COMMENT_LIKES),
		countLinkedTotal(THREAD_SUBSCRIPTIONS),
	]);
	return {
		activity: {
			comments,
			likes: postLiked + commentLiked,
			posts,
			subscribed: postSubscribed,
		},
		forums: {
			comments: forumComments,
			reactions: threadReactions + forumCommentLikes,
			subscribed: threadSubscribed,
			threads,
		},
	};
}

export async function overview(): Promise<Overview> {
	const [general, windows, other, eventTotals, social] = await Promise.all([
		generalTotals(),
		playerWindows(),
		others(),
		events(),
		community(),
	]);
	return {
		...social,
		donations: other.donations,
		events: eventTotals,
		general,
		others: other.others,
		players: windows.players,
		website: {
			emotes: other.emotes,
			helpArticles: other.helpArticles,
			loggedIn: windows.loggedIn,
		},
	};
}
