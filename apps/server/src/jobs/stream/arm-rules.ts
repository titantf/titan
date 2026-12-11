// Every record whose due time a queued job carries: one rule per collection
// (jobs/stream/arming.ts applies them). The due time must match the job's
// own "is it due" query; DUE_MARGIN_MS (1 s) is added to every row, so a
// strict `$lt` cut-off is passed too. A record that closed (drawn, joined,
// paid, deleted) cancels its row.
import type { mongoose } from "@hype/db";
import {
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
	RenewalStopModel,
	RoleGrantModel,
	TRADE_OFFER_TTL_MS,
	TradeOfferModel,
} from "@hype/db";
import { CASINO_ESCROW_TIMEOUT_SECONDS } from "@hype/game-contract";
import { COINFLIP_EXPIRY_MS } from "../../services/coinflip/coinflips";
import { JACKPOT_LONE_REFUND_MS } from "../../services/coinflip/jackpot";
import { UNPAID_ORDER_MAX_AGE_MS } from "../../services/commerce/exchange-tf2";
import { LIVE_CATCHUP_MS } from "../../services/events/reports";
import { casinoExpire } from "../../services/game/casino/jobs";
import { contractsOverdueJob } from "../../services/game/challenges-contracts/jobs";
import {
	contractOverdueAt,
	contractTimeLimits,
	OPEN_CONTRACT_STATUSES,
} from "../../services/game/challenges-contracts/overdue";
import { EVENT_REMINDER_LEAD_MS } from "../../services/push/alerts";
import { ORDER_GRACE_MS } from "../../services/tradebot/config";
import { job as drawGiveaways } from "../draw-giveaways";
import { job as drawJackpot } from "../draw-jackpot";
import { job as eventReport } from "../event-report";
import { communityChallengeRefresh } from "../pkg-challenges";
import { expireCoinflips } from "../pkg-coinflip";
import { expireCheckouts, stopBannedRenewals } from "../pkg-commerce";
import { expireRoleGrants } from "../pkg-core";
import { expireTradeOffersJob } from "../pkg-market";
import { pushEventReminders } from "../pkg-push";
import { expireKeyOrders } from "../pkg-tradebot";
import type { ArmRule } from "./arming";
import { dateOf, dueEach, plus } from "./arming";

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
 * LIVE_CATCHUP_MS) and the RSVP reminder EVENT_REMINDER_LEAD_MS before it
 * (`runEventReminders`). Re-armed when an edit moves the start, cancelled
 * when the event is deleted or back in review.
 */
const events: ArmRule = {
	collection: collectionOf(EventModel),
	due: dueEach((doc, now) => {
		const startAt = dateOf(doc.startAt);
		if (!startAt || doc.deleted === true || doc.pending === true) {
			return [null, null];
		}
		const start = startAt.getTime();
		return [
			start > now.getTime() - LIVE_CATCHUP_MS ? startAt : null,
			start > now.getTime() ? new Date(start - EVENT_REMINDER_LEAD_MS) : null,
		];
	}),
	fields: ["deleted", "endAt", "pending", "startAt"],
	jobs: [eventReport, pushEventReminders],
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

/** Contract runs: an open run is charged once its deadline plus the grace passed. */
const contractRuns: ArmRule = {
	collection: collectionOf(ContractRunModel),
	due: async (docs) => {
		const limits = await contractTimeLimits(
			docs.flatMap((d) =>
				d.contractId ? [d.contractId as mongoose.Types.ObjectId] : []
			)
		);
		return docs.map((doc) => {
			const acceptedAt = dateOf(doc.acceptedAt);
			const limit = limits.get(String(doc.contractId));
			const open = (OPEN_CONTRACT_STATUSES as readonly unknown[]).includes(
				doc.status
			);
			return [
				open && acceptedAt && limit !== undefined
					? contractOverdueAt(acceptedAt, limit)
					: null,
			];
		});
	},
	fields: ["acceptedAt", "contractId", "status"],
	jobs: [contractsOverdueJob],
	open: () => ({ status: { $in: [...OPEN_CONTRACT_STATUSES] } }),
	projection: { acceptedAt: 1, contractId: 1, status: 1 },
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

export const armRules: readonly ArmRule[] = [
	giveaways,
	jackpots,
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
];
