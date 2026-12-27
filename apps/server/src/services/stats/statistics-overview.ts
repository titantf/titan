// "Overview" tab of the statistics dashboard (load_statistics.php): totals
// across every package, read from the owning packages' typed models.
import type { Metric, StatisticsData } from "@hype/contracts/stats";
import {
	CasinoCounterModel,
	CouponClaimModel,
	DonationModel,
	EMOTE_APPROVED,
	EmoteModel,
	ExchangeOrderModel,
	ForumCommentModel,
	ForumThreadModel,
	InventoryItemModel,
	NotificationModel,
	PostModel,
	ProfileModel,
	ReplyModel,
	ServerPlaytimeModel,
	StaffApplicationModel,
	StoreItemModel,
	SummerChallengeModel,
	SupportReportModel,
} from "@hype/db";

import { inTurn } from "../../lib/in-turn";
import { communityLevel } from "../core/level";
import {
	COMMENT_LIKES,
	FORUM_COMMENT_LIKES,
	POST_LIKES,
	POST_SUBSCRIPTIONS,
	THREAD_REACTIONS,
	THREAD_SUBSCRIPTIONS,
} from "./activity-leaderboard";
import { contractRunsTotal, contractsCompleted } from "./contracts-done";
import { countryCode } from "./countries";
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

/** Σ over every profile: one read of the whole collection. */
function profileTotals() {
	return ProfileModel.aggregate<Record<string, number>>([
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
	]);
}

/** Σ seconds played, per team, over every server and player. */
function playtimeTotals() {
	return ServerPlaytimeModel.aggregate<Record<string, number>>([
		{
			$group: {
				_id: null,
				blu: { $sum: "$blu" },
				red: { $sum: "$red" },
				spec: { $sum: "$spectator" },
				total: { $sum: "$total" },
			},
		},
	]);
}

async function generalTotals(): Promise<Record<string, Metric>> {
	const [[totals], countryValues, itemsAvailable, inventory, hours, runs] =
		await inTurn([
			profileTotals,
			() => ProfileModel.distinct("country"),
			() => StoreItemModel.countDocuments({ quality: { $ne: "Titanium" } }),
			() => sumWhere(InventoryItemModel, "$quantity"),
			playtimeTotals,
			contractRunsTotal,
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
		communityLevel: communityLevel(xp),
		// Quests are retired (#1331): one count with the finished contract runs.
		contractsCompleted: contractsCompleted(runs, total("questsCompleted")),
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
	Pick<Overview, "donations" | "others"> & { emotes: number }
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
	] = await inTurn([
		// Legacy "Installed Content Pack" = COUNT(user WHERE mute = 0).
		() => ProfileModel.countDocuments({ "gameSettings.mute": { $ne: true } }),
		() => NotificationModel.estimatedDocumentCount(),
		() => ExchangeOrderModel.countDocuments({}),
		// Legacy: SUM(amount) WHERE status = 1 (delivered) AND type = 'Withdraw Gems'.
		() =>
			sumWhere(ExchangeOrderModel, "$amount", {
				status: "delivered",
				type: "Withdraw Gems",
			}),
		donationsByCurrency,
		() =>
			sumWhere(ExchangeOrderModel, "$amount", {
				status: "delivered",
				type: "Buy Gems",
			}),
		() => CouponClaimModel.countDocuments({}),
		() => SupportReportModel.countDocuments({}),
		() => StaffApplicationModel.countDocuments({}),
		() => EmoteModel.countDocuments(EMOTE_APPROVED),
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
	] = await inTurn([
		() => PostModel.countDocuments(NOT_DELETED),
		() => ReplyModel.countDocuments(NOT_DELETED),
		() => countLinkedTotal(POST_LIKES),
		() => countLinkedTotal(COMMENT_LIKES),
		() => countLinkedTotal(POST_SUBSCRIPTIONS),
		() => ForumThreadModel.countDocuments(NOT_DELETED),
		() => ForumCommentModel.countDocuments(NOT_DELETED),
		() => countLinkedTotal(THREAD_REACTIONS),
		() => countLinkedTotal(FORUM_COMMENT_LIKES),
		() => countLinkedTotal(THREAD_SUBSCRIPTIONS),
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
	const [general, windows, other, eventTotals, social] = await inTurn([
		generalTotals,
		playerWindows,
		others,
		events,
		community,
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
			loggedIn: windows.loggedIn,
		},
	};
}
