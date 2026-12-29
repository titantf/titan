// Work package: tradebot. Expire bot orders nobody paid in time and surface
// what needs staff: accepted orders that are stuck (bot down, fulfil rejected,
// escrow), withdrawals the bot could not finish or whose trade never ends, and a
// line of withdrawals that waits for Steam or stands still.

import { ENV } from "../env.server";
import { setGauge } from "../lib/metrics";
import { tradebotConfigFromEnv } from "../services/tradebot/config";
import {
	countStuckOrders,
	expireStaleOrders,
} from "../services/tradebot/orders";
import {
	alertPayoutOnce,
	alertPayouts,
} from "../services/tradebot/payout-alert";
import {
	countPayoutsForStaff,
	countPayoutsWaitingForSteam,
	payoutLineStuckSince,
	payoutsWithoutEnd,
} from "../services/tradebot/payouts-admin";
import { defineJob, type Job } from "./types";

/**
 * The delayed job queue runs it when a pending order's expiresAt plus the
 * grace has passed (jobs/stream/arm-rules.ts). The 15 minute schedule is the
 * backstop and keeps the stuck-order gauge and alert fresh.
 */
export const expireKeyOrders = defineJob({
	name: "tradebot-expire-orders",
	async run(ctx) {
		const expired = await expireStaleOrders();
		const stuck = await countStuckOrders();
		ctx.log("expired key payment orders", { expired });
		setGauge("hype_tradebot_stuck_orders", stuck);
		if (stuck > 0) {
			// Needs staff: /admin/trade-bot, "stuck" filter.
			await ctx.alert(
				"stuck-orders",
				`${stuck} key payment order(s) stuck in accepted: /admin/trade-bot (filter: stuck)`,
				{ stuck }
			);
		}
		const payouts = await countPayoutsForStaff();
		setGauge("hype_tradebot_payouts_review", payouts);
		if (payouts > 0) {
			await alertPayouts(ctx.name, "payouts-review");
		}
		const noEnd = await payoutsWithoutEnd();
		for (const orderId of noEnd) {
			// biome-ignore lint/performance/noAwaitInLoops: posts go out one after the other
			await alertPayoutOnce("payout-no-end", orderId);
		}
		const config = tradebotConfigFromEnv(ENV);
		const waiting = await countPayoutsWaitingForSteam(config);
		setGauge("hype_tradebot_payouts_steam_wait", waiting);
		if (waiting > 0) {
			await alertPayouts(ctx.name, "payouts-steam-wait");
		}
		const since = await payoutLineStuckSince(config);
		setGauge("hype_tradebot_payouts_line_stuck", since ? 1 : 0);
		if (since) {
			await alertPayouts(ctx.name, "payouts-line-stuck");
		}
		return {
			expired,
			noEnd: noEnd.length,
			payouts,
			since,
			stuck,
			waiting,
		};
	},
	schedule: "*/15 * * * *",
});

export const tradebotJobs: Job[] = [expireKeyOrders];
