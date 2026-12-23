// Work package: commerce. Extra scheduled jobs owned by this package.
// Legacy had no commerce crons; these jobs only handle state the port adds.
import {
	countOpenBannedCharges,
	openBannedCharges,
} from "../services/commerce/banned-charges";
import { takeEconomySnapshot } from "../services/commerce/economy";
import { expireUnpaidOrders } from "../services/commerce/exchange-tf2";
import { runLedgerCheck } from "../services/commerce/ledger-check";
import { expireMetalOrders } from "../services/commerce/metal-orders";
import { polarRenewalGateway } from "../services/commerce/polar-client";
import { runRenewalStops } from "../services/commerce/renewal-stop-run";
import { ensureGiftWrapItem } from "../services/inventory/gift-wrap-item";
import { shopDailySales } from "./shop-daily-sales";
import { supplyDailyDrop } from "./supply-daily-drop";
import { supplyDelivery } from "./supply-delivery";
import { defineJob, type Job, type JobContext } from "./types";

/**
 * Drop TF2 key/refined orders whose card checkout was abandoned (> 24 h).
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

export const commerceJobs: Job[] = [
	expireCheckouts,
	expireMetal,
	supplyDelivery,
	supplyDailyDrop,
	shopDailySales,
	stopBannedRenewals,
	ledgerCheck,
	economySnapshot,
	ensureGiftWrap,
];
