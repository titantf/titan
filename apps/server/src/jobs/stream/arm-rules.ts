// Every record whose due time a queued job carries: one rule per collection
// (jobs/stream/arming.ts applies them). The due time must match the job's
// own "is it due" query; DUE_MARGIN_MS (1 s) is added to every row, so a
// strict `$lt` cut-off is passed too. A record that closed (drawn, joined,
// paid, deleted) cancels its row.
import {
	CasinoTableRoundModel,
	CoinflipModel,
	CommunityChallengeWeekModel,
	ContractRunModel,
	EventModel,
	ExchangeOrderModel,
	GameDuelModel,
	GameJackpotRoundModel,
	GameTowerRunModel,
	GiveawayModel,
	JackpotModel,
	KeyPaymentOrderModel,
	MarketAuctionModel,
	type mongoose,
	RenewalStopModel,
	RoleGrantModel,
	TRADE_OFFER_TTL_MS,
	TradeOfferModel,
	UpdateEntryModel,
	VoteBetPoolModel,
	VoteQuizModel,
} from "@hype/db";
import { CASINO_ESCROW_TIMEOUT_SECONDS } from "@hype/game-contract";
import { COINFLIP_EXPIRY_MS } from "../../services/coinflip/coinflips";
import { JACKPOT_LONE_REFUND_MS } from "../../services/coinflip/jackpot";
import { UNPAID_ORDER_MAX_AGE_MS } from "../../services/commerce/exchange-tf2";
import { EVENT_LEADS, LIVE_CATCHUP_MS } from "../../services/events/reports";
import { casinoExpire } from "../../services/game/casino/jobs";
import { contractsOverdueJob } from "../../services/game/challenges-contracts/jobs";
import {
	contractSweepAt,
	contractTimeLimits,
	OPEN_CONTRACT_STATUSES,
} from "../../services/game/challenges-contracts/overdue";
import { EVENT_REMINDER_LEAD_MS } from "../../services/push/alerts";
import { NEWS_CATCHUP_MS, untoldNews } from "../../services/servers/news-chat";
import { ORDER_GRACE_MS } from "../../services/tradebot/config";
import {
	DISCORD_CATCHUP_MS,
	unpostedUpdates,
} from "../../services/updates/discord";
import { drawBingoJob } from "../bingo-draw";
import { playBlackjackJob } from "../blackjack-play";
import { endCrashJob } from "../crash-end";
import { job as drawGiveaways } from "../draw-giveaways";
import { job as drawJackpot } from "../draw-jackpot";
import { job as eventReport } from "../event-report";
import { job as eventReportHourly } from "../event-report-hourly";
import { closeAuctionsJob } from "../market-auctions";
import { communityChallengeRefresh } from "../pkg-challenges";
import { expireCoinflips } from "../pkg-coinflip";
import { expireCheckouts, stopBannedRenewals } from "../pkg-commerce";
import { expireRoleGrants } from "../pkg-core";
import { eventReportFiveMinutes, eventReportHalfHour } from "../pkg-events";
import { expireTradeOffersJob } from "../pkg-market";
import { pushEventReminders } from "../pkg-push";
import { newsGameChat } from "../pkg-servers";
import { expireKeyOrders } from "../pkg-tradebot";
import { playPokerJob } from "../poker-play";
import { spinRouletteJob } from "../roulette-spin";
import { settleVoteBetsJob } from "../vote-bets";
import { payVoteQuizzesJob } from "../vote-quizzes";
import { type ArmDoc, type ArmRule, dateOf, dueEach, plus } from "./arming";

const collectionOf = (model: { collection: { collectionName: string } }) =>
	model.collection.collectionName;

/** Giveaways: drawn at endsAt (`drawExpiredGiveaways`: endsAt <= now, active). */
const giveaways: ArmRule = {
	collection: collectionOf(GiveawayModel),
	due: dueEach((doc) => [doc.status === "active" ? dateOf(doc.endsAt) : null]),
	fields: ["endsAt", "status"],
	jobs: [drawGiveaways],
	open: () => ({ status: "active" }),
	projection: { endsAt: 1, status: 1 },
};

/** Auctions: closed at endsAt; a late bid moves endsAt and re-arms the row. */
const auctions: ArmRule = {
	collection: collectionOf(MarketAuctionModel),
	due: dueEach((doc) => [doc.status === "active" ? dateOf(doc.endsAt) : null]),
	fields: ["endsAt", "status"],
	jobs: [closeAuctionsJob],
	open: () => ({ status: "active" }),
	projection: { endsAt: 1, status: 1 },
};

/** The games of the casino tables, in the order of their jobs. */
const TABLE_GAMES = [
	"roulette",
	"blackjack",
	"poker",
	"bingo",
	"crash",
] as const;

/**
 * Casino tables: closesAt is set by the first bet of a round, in poker by the
 * second player. A roulette round is spun then. A round of cards is dealt then,
 * and gets the end of the next turn as its new closesAt, so its row is armed
 * again. A bingo draw always has one: the last call, the start, then the end.
 * A crash round ends then: its closesAt is just after the crash.
 */
const casinoTables: ArmRule = {
	collection: collectionOf(CasinoTableRoundModel),
	due: dueEach((doc) => {
		const at = doc.status === "open" ? dateOf(doc.closesAt) : null;
		return TABLE_GAMES.map((game) => (doc.game === game ? at : null));
	}),
	fields: ["closesAt", "status"],
	jobs: [
		spinRouletteJob,
		playBlackjackJob,
		playPokerJob,
		drawBingoJob,
		endCrashJob,
	],
	open: () => ({ closesAt: { $type: "date" }, status: "open" }),
	projection: { closesAt: 1, game: 1, status: 1 },
};

/**
 * Super Jackpot rounds: drawn at drawAt (set by the 2nd deposit); a lone
 * participant is refunded JACKPOT_LONE_REFUND_MS after the deposit
 * (`drawDueRounds`, `refundStaleRounds`; a refund unsets both fields).
 */
const jackpots: ArmRule = {
	collection: collectionOf(JackpotModel),
	due: dueEach((doc) => {
		if (doc.ended === true) {
			return [null];
		}
		const drawAt = dateOf(doc.drawAt);
		return [drawAt ?? plus(dateOf(doc.lastDepositAt), JACKPOT_LONE_REFUND_MS)];
	}),
	fields: ["drawAt", "ended", "lastDepositAt"],
	jobs: [drawJackpot],
	open: () => ({ ended: false }),
	projection: { drawAt: 1, ended: 1, lastDepositAt: 1 },
};

/**
 * Events: the "live now" post at startAt (`reportLiveNow`, catch-up window
 * LIVE_CATCHUP_MS), the RSVP reminder EVENT_REMINDER_LEAD_MS before it
 * (`runEventReminders`) and the "starting soon" posts at each of EVENT_LEADS
 * (`reportStartingSoon`); a lead already passed is not armed. Re-armed when
 * an edit moves the start, cancelled when the event is deleted or back in
 * review.
 */
const events: ArmRule = {
	collection: collectionOf(EventModel),
	due: dueEach((doc, now) => {
		const startAt = dateOf(doc.startAt);
		if (!startAt || doc.deleted === true || doc.pending === true) {
			return [null, null, ...EVENT_LEADS.map(() => null)];
		}
		const start = startAt.getTime();
		return [
			start > now.getTime() - LIVE_CATCHUP_MS ? startAt : null,
			start > now.getTime() ? new Date(start - EVENT_REMINDER_LEAD_MS) : null,
			...EVENT_LEADS.map(({ maxMs, minMs }) =>
				start - minMs > now.getTime() ? new Date(start - maxMs) : null
			),
		];
	}),
	fields: ["deleted", "endAt", "pending", "startAt"],
	// The last three in the order of EVENT_LEADS.
	jobs: [
		eventReport,
		pushEventReminders,
		eventReportHourly,
		eventReportHalfHour,
		eventReportFiveMinutes,
	],
	open: (now) => ({
		deleted: false,
		pending: false,
		startAt: { $gt: new Date(now.getTime() - LIVE_CATCHUP_MS) },
	}),
	projection: { deleted: 1, pending: 1, startAt: 1 },
};

/** Community challenge weeks: the next week starts when this one expires. */
const communityWeeks: ArmRule = {
	collection: collectionOf(CommunityChallengeWeekModel),
	due: dueEach((doc) => [dateOf(doc.expiresAt)]),
	fields: ["expiresAt"],
	jobs: [communityChallengeRefresh],
	open: (now) => ({ expiresAt: { $gt: now } }),
	projection: { expiresAt: 1 },
};

/** Key payment orders: a pending order expires ORDER_GRACE_MS after expiresAt. */
const keyOrders: ArmRule = {
	collection: collectionOf(KeyPaymentOrderModel),
	due: dueEach((doc) => [
		doc.status === "pending"
			? plus(dateOf(doc.expiresAt), ORDER_GRACE_MS)
			: null,
	]),
	fields: ["expiresAt", "status"],
	jobs: [expireKeyOrders],
	open: () => ({ status: "pending" }),
	projection: { expiresAt: 1, status: 1 },
};

/** Game casino escrow: refunded CASINO_ESCROW_TIMEOUT_SECONDS after its last event while open. */
const casinoEscrow = (
	model: { collection: { collectionName: string } },
	openStatus: string
): ArmRule => ({
	collection: collectionOf(model),
	due: dueEach((doc) => [
		doc.status === openStatus
			? plus(dateOf(doc.lastEventAt), CASINO_ESCROW_TIMEOUT_SECONDS * 1000)
			: null,
	]),
	fields: ["lastEventAt", "status"],
	jobs: [casinoExpire],
	open: () => ({ status: openStatus }),
	projection: { lastEventAt: 1, status: 1 },
});

/** Contract runs: a side run ends at its deadline, any other one after its days of grace. */
const contractRuns: ArmRule = {
	collection: collectionOf(ContractRunModel),
	due: async (docs) => {
		const limits = await contractTimeLimits(
			docs.flatMap((d) =>
				d.contractId ? [d.contractId as mongoose.Types.ObjectId] : []
			)
		);
		return docs.map((doc) => {
			const limit = limits.get(String(doc.contractId));
			const run = {
				acceptedAt: dateOf(doc.acceptedAt),
				category: doc.category,
				status: doc.status,
			};
			return [limit === undefined ? null : contractSweepAt(run, limit)];
		});
	},
	fields: ["acceptedAt", "contractId", "status"],
	jobs: [contractsOverdueJob],
	open: () => ({ status: { $in: [...OPEN_CONTRACT_STATUSES] } }),
	projection: { acceptedAt: 1, category: 1, contractId: 1, status: 1 },
};

/** Trade offers: a pending offer expires at expiresAt (imported rows: createdAt + 14 days). */
const tradeOffers: ArmRule = {
	collection: collectionOf(TradeOfferModel),
	due: dueEach((doc) => [
		doc.status === "pending"
			? (dateOf(doc.expiresAt) ??
				plus(dateOf(doc.createdAt), TRADE_OFFER_TTL_MS))
			: null,
	]),
	fields: ["expiresAt", "status"],
	jobs: [expireTradeOffersJob],
	open: () => ({ status: "pending" }),
	projection: { createdAt: 1, expiresAt: 1, status: 1 },
};

/** Coinflips: an open flip nobody joined is cancelled COINFLIP_EXPIRY_MS after creation. */
const coinflips: ArmRule = {
	collection: collectionOf(CoinflipModel),
	due: dueEach((doc) => [
		doc.ended === false && !doc.participantId
			? plus(dateOf(doc.createdAt), COINFLIP_EXPIRY_MS)
			: null,
	]),
	fields: ["ended", "participantId"],
	jobs: [expireCoinflips],
	open: () => ({ ended: false, participantId: null }),
	projection: { createdAt: 1, ended: 1, participantId: 1 },
};

/** TF2 exchange orders: an unpaid card checkout is dropped UNPAID_ORDER_MAX_AGE_MS after `date`. */
const exchangeOrders: ArmRule = {
	collection: collectionOf(ExchangeOrderModel),
	due: dueEach((doc) => [
		doc.status === "awaiting_payment"
			? plus(dateOf(doc.date), UNPAID_ORDER_MAX_AGE_MS)
			: null,
	]),
	fields: ["date", "status"],
	jobs: [expireCheckouts],
	open: () => ({ status: "awaiting_payment" }),
	projection: { date: 1, status: 1 },
};

/** Role grants (staff, Titan+): synced when the grant expires. */
const roleGrants: ArmRule = {
	collection: collectionOf(RoleGrantModel),
	due: dueEach((doc) => [dateOf(doc.expiresAt)]),
	fields: ["expiresAt"],
	jobs: [expireRoleGrants],
	open: (now) => ({ expiresAt: { $gt: now } }),
	projection: { expiresAt: 1 },
};

/**
 * Renewal stops (a ban ends card subscriptions): a pending stop runs at
 * nextAttemptAt, the first attempt right after the ban and every retry
 * after its back-off (`runRenewalStops` takes pending rows with
 * nextAttemptAt <= now).
 */
const renewalStops: ArmRule = {
	collection: collectionOf(RenewalStopModel),
	due: dueEach((doc) => [
		doc.status === "pending" ? dateOf(doc.nextAttemptAt) : null,
	]),
	fields: ["nextAttemptAt", "status"],
	jobs: [stopBannedRenewals],
	open: () => ({ status: "pending" }),
	projection: { nextAttemptAt: 1, status: 1 },
};

/** An update still to be told in the game chat (`tellNews`), once. */
function chatDue(doc: ArmDoc, now: Date): Date | null {
	const game = (doc.game ?? {}) as Record<string, unknown>;
	const startsAt = dateOf(game.startsAt);
	const since = now.getTime() - NEWS_CATCHUP_MS;
	// One that began to show longer ago is old, unless it was written since.
	const isNew = [startsAt, dateOf(doc.createdAt)].some(
		(date) => date !== null && date.getTime() > since
	);
	const ended = (dateOf(game.endsAt)?.getTime() ?? 0) <= now.getTime();
	return isNew && !ended && !game.toldAt ? startsAt : null;
}

/** An update Discord still has to get (`postUpdates`), once. */
function discordDue(doc: ArmDoc, now: Date): Date | null {
	const shows = (doc.shows ?? {}) as Record<string, unknown>;
	const date = dateOf(doc.date);
	const since = now.getTime() - DISCORD_CATCHUP_MS;
	const isNew = [date, dateOf(doc.updatedAt)].some(
		(at) => at !== null && at.getTime() > since
	);
	return shows.discord === true && !doc.discordAt && isNew ? date : null;
}

/**
 * Updates: one job tells the game chat and Discord, so its row is due at the
 * first of the two. Re-armed when an edit moves a time or when one of them is
 * done; cancelled when nothing is left, or the update is hidden or deleted.
 */
const updates: ArmRule = {
	collection: collectionOf(UpdateEntryModel),
	due: dueEach((doc, now) => {
		if (doc.hidden === true) {
			return [null];
		}
		const times = [chatDue(doc, now), discordDue(doc, now)].flatMap((at) =>
			at ? [at.getTime()] : []
		);
		return [times.length > 0 ? new Date(Math.min(...times)) : null];
	}),
	fields: ["date", "discordAt", "game", "hidden", "shows"],
	jobs: [newsGameChat],
	open: (now) => ({ $or: [untoldNews(now), unpostedUpdates(now)] }),
	projection: {
		createdAt: 1,
		date: 1,
		discordAt: 1,
		game: 1,
		hidden: 1,
		shows: 1,
		updatedAt: 1,
	},
};

/** Bets on a vote end with it (#397); a pool ended early cancels its row. */
const voteBets: ArmRule = {
	collection: collectionOf(VoteBetPoolModel),
	due: dueEach((doc) => [doc.status === "open" ? dateOf(doc.endsAt) : null]),
	fields: ["endsAt", "status"],
	jobs: [settleVoteBetsJob],
	open: () => ({ status: "open" }),
	projection: { endsAt: 1, status: 1 },
};

/** The quiz of a vote ends with it (#394), and is due until all is paid. */
const voteQuizzes: ArmRule = {
	collection: collectionOf(VoteQuizModel),
	due: dueEach((doc) => [
		doc.status === "open" || doc.status === "paying"
			? dateOf(doc.endsAt)
			: null,
	]),
	fields: ["endsAt", "status"],
	jobs: [payVoteQuizzesJob],
	open: () => ({ status: { $in: ["open", "paying"] } }),
	projection: { endsAt: 1, status: 1 },
};

export const armRules: readonly ArmRule[] = [
	giveaways,
	auctions,
	jackpots,
	casinoTables,
	events,
	communityWeeks,
	keyOrders,
	casinoEscrow(GameJackpotRoundModel, "open"),
	casinoEscrow(GameTowerRunModel, "active"),
	casinoEscrow(GameDuelModel, "open"),
	contractRuns,
	tradeOffers,
	coinflips,
	exchangeOrders,
	roleGrants,
	renewalStops,
	updates,
	voteBets,
	voteQuizzes,
];
