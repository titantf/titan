// Mobile push notifications: scheduled jobs (see services/push/*).
import { runEventReminders, runSeedingAlerts } from "../services/push/alerts";
import { dispatchPendingPushes } from "../services/push/dispatch";
import { checkReceipts } from "../services/push/sender";
import { runPostBells } from "../services/social/post-bells/run";
import { runVoteNotices } from "../services/vote-notices/run";
import { runWishNotices } from "../services/wishlist/notices";
import { defineJob, type Job } from "./types";

/**
 * Turn freshly committed in-app notifications into pushes. Runs when a
 * notification is inserted (job stream trigger, jobs/stream/triggers.ts);
 * the schedule is the backstop, well inside PUSH_MAX_AGE_MS (10 min). The
 * job lock keeps it to one runner, each row is claimed once.
 */
export const pushDispatch = defineJob({
	name: "push-dispatch",
	partFailed:
		"Some messages to phones were not sent, because the push service did not take them. They are not tried again. Players still see them on the website.",
	async run(ctx) {
		const stats = await dispatchPendingPushes({ signal: ctx.signal });
		if (stats.claimed > 0 || stats.expired > 0) {
			ctx.log("dispatched", { ...stats });
		}
		return { ...stats, failed: stats.failedChunks + stats.ticketErrors };
	},
	schedule: "*/2 * * * *",
	timeoutMs: 60_000,
});

/** Fetch Expo receipts; prune tokens of uninstalled apps (DeviceNotRegistered). */
export const pushReceipts = defineJob({
	name: "push-receipts",
	async run(ctx) {
		const stats = await checkReceipts({ signal: ctx.signal });
		ctx.log("receipts checked", { ...stats });
		return stats;
	},
	schedule: "*/15 * * * *",
	timeoutMs: 5 * 60_000,
});

/**
 * "Event starting soon" for RSVPs (30 min ahead, once per player and event start). The
 * delayed job queue runs it at each event's startAt minus 30 minutes
 * (jobs/stream/arm-rules.ts); the backstop runs twice per 30 minute window,
 * and tells who answered since (#6443).
 */
export const pushEventReminders = defineJob({
	name: "push-event-reminders",
	async run(ctx) {
		const stats = await runEventReminders({ signal: ctx.signal });
		if (stats.events > 0 || stats.notified > 0) {
			ctx.log("event reminders", { ...stats });
		}
		return stats;
	},
	schedule: "*/15 * * * *",
	timeoutMs: 2 * 60_000,
});

/**
 * Seeding alerts for favourite servers (debounced per user/server). Runs
 * when a heartbeat moves a server into the seeding state (job stream
 * trigger); the schedule is the backstop (it also picks up favourites
 * switched on while a server was already seeding).
 */
export const pushSeedingAlerts = defineJob({
	name: "push-seeding-alerts",
	async run(ctx) {
		const stats = await runSeedingAlerts({ signal: ctx.signal });
		if (stats.notified > 0) {
			ctx.log("seeding alerts", { ...stats });
		}
		return stats;
	},
	schedule: "*/15 * * * *",
	timeoutMs: 2 * 60_000,
});

/**
 * New posts of players whose bell a follower turned on (#5094), told by
 * services/social/post-bells/run.ts. Runs when such a post is made (job stream
 * trigger); the schedule is the backstop. What a run does not finish in time
 * goes on in the next one (`untilLimit`).
 */
export const postBells = defineJob({
	name: "post-bells",
	async run(ctx) {
		const stats = await runPostBells({ signal: ctx.signal });
		if (stats.told > 0) {
			ctx.log("post bells", { ...stats });
		}
		return stats;
	},
	schedule: "*/5 * * * *",
	timeoutMs: 10 * 60_000,
	untilLimit: true,
});

/**
 * New votes and forum polls, and the results of closed ones, for the bell
 * (services/vote-notices/run.ts). What a run does not finish in time goes on
 * in the next one (`untilLimit`).
 */
export const voteNotices = defineJob({
	name: "vote-notices",
	async run(ctx) {
		const stats = await runVoteNotices({ signal: ctx.signal });
		if (stats.told > 0) {
			ctx.log("vote notices", { ...stats });
		}
		return stats;
	},
	schedule: "*/5 * * * *",
	timeoutMs: 10 * 60_000,
	untilLimit: true,
});

/**
 * Wishlist items that went on sale or are in the shop again, for the bell and
 * the player's devices (services/wishlist/notices.ts). Daily deals start at
 * 00:00 UTC, so most of them are told by 00:05.
 */
export const wishNotices = defineJob({
	name: "wishlist-notices",
	async run(ctx) {
		const stats = await runWishNotices();
		if (stats.told > 0) {
			ctx.log("wishlist notices", { ...stats });
		}
		return stats;
	},
	schedule: "*/5 * * * *",
	timeoutMs: 5 * 60_000,
});

export const pushJobs: Job[] = [
	pushDispatch,
	pushReceipts,
	pushEventReminders,
	pushSeedingAlerts,
	postBells,
	voteNotices,
	wishNotices,
];
