// Work package: commerce. Extra scheduled jobs owned by this package.
// Legacy had no commerce crons; these jobs only handle state the port adds.
import {
	countOpenBannedCharges,
	openBannedCharges,
} from "../services/commerce/banned-charges";
import { payCreatorCredits } from "../services/commerce/creator-credits";
import { takeEconomySnapshot } from "../services/commerce/economy";
import { expireUnpaidOrders } from "../services/commerce/exchange-tf2";
import { runLedgerCheck } from "../services/commerce/ledger-check";
import { expireMetalOrders } from "../services/commerce/metal-orders";
import { payPlusChests } from "../services/commerce/plus-chest";
import { polarRenewalGateway } from "../services/commerce/polar-client";
import { runRenewalStops } from "../services/commerce/renewal-stop-run";
import { ensureGiftWrapItem } from "../services/inventory/gift-wrap-item";
import { moveAllOldTickets } from "../services/reward-tickets/history";
import { settlePosePrices } from "../services/wardrobe/poses-price";
import { keepOldHeartsPrivateOnce } from "../services/wishlist/old-hearts";
import { autoExchange } from "./auto-exchange";
import { itemSalesCount } from "./item-sales";
import { recoverCardOrders } from "./recover-card-orders";
import { shopDailySales } from "./shop-daily-sales";
import { supplyDailyDrop } from "./supply-daily-drop";
import { supplyDelivery } from "./supply-delivery";
import { defineJob, type Job, type JobContext } from "./types";

/**
 * Drop TF2 key/refined orders whose card checkout was abandoned (> 24 h)
 * and put what they held back in stock.
 * The delayed job queue runs it when an unpaid order reaches that age
 * (jobs/stream/arm-rules.ts); the hourly schedule is the backstop.
 */
export const expireCheckouts = defineJob({
	name: "commerce-expire-checkouts",
	async run(ctx) {
		const removed = await expireUnpaidOrders();
		ctx.log("expired unpaid exchange orders", { removed });
		return { removed };
	},
	schedule: "41 * * * *", // hourly backstop
});

/** Close metal orders nobody confirmed within 48 hours (nothing was credited). */
const expireMetal = defineJob({
	name: "commerce-expire-metal-orders",
	async run(ctx) {
		const expired = await expireMetalOrders();
		ctx.log("expired waiting metal orders", { expired });
		return { expired };
	},
	schedule: "17 * * * *", // hourly
});

/** One run of the renewal-stop job against `gateway` (the job and its tests). */
export async function runStopBannedRenewals(
	ctx: Pick<JobContext, "alert" | "log" | "signal">,
	gateway = polarRenewalGateway()
) {
	const summary = await runRenewalStops({
		gateway,
		log: ctx.log,
		signal: ctx.signal,
	});
	if (summary.notFound.length > 0) {
		await ctx.alert(
			"renewal-stop-subscription-not-found",
			`Polar does not know ${summary.notFound.length} banned player(s)' Titan+ subscription(s) that our database has as renewing; the stops were closed with nothing ended. Check that POLAR_ACCESS_TOKEN belongs to the right Polar organisation and that POLAR_SERVER is "production".`,
			{ notFound: summary.notFound.slice(0, 10) }
		);
	}
	if (summary.stuck.length > 0) {
		await ctx.alert(
			"renewal-stop-failing",
			`${summary.stuck.length} banned player(s) may still have a Titan+ subscription that renews, because Polar keeps failing (${summary.stuck[0]?.error ?? "unknown error"}). The bans stand; the job keeps retrying.`,
			{ stuck: summary.stuck.slice(0, 10) }
		);
	}
	const bannedCharges = await countOpenBannedCharges();
	if (bannedCharges > 0) {
		const open = await openBannedCharges();
		await ctx.alert(
			"banned-charges-open",
			`Polar charged or renewed ${bannedCharges} banned player(s) and staff have not resolved it yet. Refund the orders and cancel the subscriptions in Polar, then mark the BannedCharge rows resolved.`,
			{
				open: open.map((row) => ({
					actions: row.actions,
					key: row.key,
					userId: String(row.userId),
				})),
			}
		);
	}
	return {
		backfilled: summary.backfilled,
		bannedCharges,
		done: summary.done,
		failed: summary.failed,
		notFound: summary.notFound.length,
	};
}

/**
 * A ban ends the player's card subscriptions at the period end
 * (services/commerce/renewal-stop-run.ts). The delayed job queue runs it
 * when a stop row is due (jobs/stream/arm-rules.ts); this schedule is the
 * backstop and also finds bans that wrote no stop row.
 */
export const stopBannedRenewals = defineJob({
	name: "commerce-stop-banned-renewals",
	run: (ctx) => runStopBannedRenewals(ctx),
	schedule: "*/15 * * * *", // backstop
});

/**
 * Every balance against its ledger (services/commerce/ledger-check.ts). The
 * result is what /admin/commerce/ledger shows; a mismatch alerts staff.
 */
export const ledgerCheck = defineJob({
	name: "commerce-ledger-check",
	resume: true,
	async run(ctx) {
		const summary = await runLedgerCheck(ctx.signal);
		ctx.log("checked balances against the ledger", { ...summary });
		if (summary.flaggedCount > 0) {
			await ctx.alert(
				"ledger-mismatch",
				`${summary.flaggedCount} balance(s) do not match their ledger: a write changed a balance without a ledger row. The players are listed on /admin/commerce/ledger.`,
				{ ...summary }
			);
		}
		return { ...summary };
	},
	schedule: "23 3 * * *", // nightly
});

/**
 * What every player holds, by country (services/commerce/economy.ts): the
 * holdings of /admin/commerce/economy. The ledger rows since bring it to now.
 */
export const economySnapshot = defineJob({
	name: "commerce-economy-snapshot",
	resume: true,
	async run(ctx) {
		const snapshot = await takeEconomySnapshot();
		const result = {
			countries: snapshot.countries.length,
			tookMs: snapshot.tookMs,
		};
		ctx.log("read every player's balances", result);
		return result;
	},
	schedule: "41 */6 * * *", // every six hours
});

/**
 * Gift Wrap (#1351): every 10 minutes (UTC), puts the Gift Wrap in the shop
 * if the catalog does not have it yet, so it goes on sale with the API deploy
 * that can wrap and unwrap. Staff edits to an existing item stay. One small
 * indexed read when it is there.
 */
export const ensureGiftWrap = defineJob({
	name: "ensure-gift-wrap",
	async run(ctx) {
		const added = await ensureGiftWrapItem();
		if (added > 0) {
			ctx.log("added the Gift Wrap to the shop", { added });
		}
		return { added };
	},
	schedule: "*/10 * * * *",
});

/**
 * Moves the old reward ticket ledger into the shared one (#1827,
 * services/reward-tickets/history.ts), then reads every balance again so the
 * economy page counts the tickets. One small read once everything is moved.
 */
export const moveTicketHistory = defineJob({
	name: "commerce-move-ticket-history",
	async run(ctx) {
		const moved = await moveAllOldTickets();
		if (moved.entries > 0) {
			ctx.log("moved old reward tickets into the shared ledger", { ...moved });
			await takeEconomySnapshot();
		}
		return moved;
	},
	schedule: "*/2 * * * *",
});

/**
 * The Legendary chest (#371) and the Pet Egg (#2012) every Titan+ member gets
 * once per 31 days (services/commerce/plus-chest.ts). Safe to run again: the
 * items and their date are one transaction.
 */
export const plusChests = defineJob({
	name: "commerce-plus-chests",
	async run(ctx) {
		const { errors, ...run } = await payPlusChests(new Date(), ctx.signal);
		ctx.log("gave the monthly Titan+ chests", { ...run });
		if (run.missing) {
			await ctx.alert(
				"plus-chest-missing",
				`${run.due} Titan+ member(s) wait for their monthly chest and Pet Egg, but the shop has no Legendary Chest or no Pet Egg item. Add it back and the next run pays them.`
			);
		}
		if (errors.length > 0) {
			await ctx.alert(
				"plus-chest-failing",
				`${errors.length} monthly Titan+ reward(s) could not be given (${errors[0]}). The next run tries again.`
			);
		}
		return { ...run, failed: errors.length };
	},
	schedule: "11 * * * *", // hourly
});

/**
 * Credits for creators whose code players named (#538,
 * services/commerce/creator-credits.ts). Safe to run again: a sale and its
 * credits are one transaction.
 */
export const creatorCredits = defineJob({
	catchUp: true,
	name: "commerce-creator-credits",
	resume: true,
	async run(ctx) {
		const { errors, ...run } = await payCreatorCredits(new Date(), ctx.signal);
		ctx.log("paid creators for the sales with their code", { ...run });
		if (errors.length > 0) {
			await ctx.alert(
				"creator-credits-failing",
				`${errors.length} creator code(s) could not be paid (${errors[0]}). The next run tries again.`
			);
		}
		return { ...run, failed: errors.length };
	},
	schedule: "19 4 * * *", // daily
});

/**
 * Animated avatars cost $60 as moving poses (#1968): their shop items get the
 * price, and each $150 buyer the difference back, once. After it has finished
 * (a marker in `data_migrations`) every run is a single read.
 */
const posePrices = defineJob({
	name: "commerce-pose-prices",
	async run(ctx) {
		const report = await settlePosePrices();
		if (report) {
			ctx.log("moving pose prices and credits back", { ...report });
		}
		return report ?? { done: true };
	},
	runOnStart: true,
	schedule: "27 * * * *", // hourly until it has finished
});

/**
 * Old shop favourites stay private until their player chooses who sees the
 * wishlist (#4987, services/wishlist/old-hearts.ts). Runs until it finishes
 * once (a marker in `data_migrations`); after that every run is a single read.
 */
const oldHearts = defineJob({
	name: "commerce-old-hearts-private",
	async run(ctx) {
		const players = await keepOldHeartsPrivateOnce();
		if (players !== null) {
			ctx.log("kept the wishlists of old favourites private", { players });
		}
		return { done: true, players };
	},
	runOnStart: true,
	schedule: "33 * * * *", // hourly until it has run once
});

export const commerceJobs: Job[] = [
	expireCheckouts,
	expireMetal,
	supplyDelivery,
	supplyDailyDrop,
	shopDailySales,
	stopBannedRenewals,
	recoverCardOrders,
	ledgerCheck,
	economySnapshot,
	ensureGiftWrap,
	moveTicketHistory,
	itemSalesCount,
	plusChests,
	creatorCredits,
	posePrices,
	oldHearts,
	autoExchange,
];
