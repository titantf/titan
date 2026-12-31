// Work package: social — extra scheduled jobs owned by this package (append here).
import { JobRunModel } from "@hype/db";

import { ENV } from "../env.server";
import { syncActivityPosts } from "../services/social/activity-bridge";
import { shareAnniversaries } from "../services/social/anniversaries";
import { reindexSocialCounters } from "../services/social/counters";
import { sendGlobalLine } from "../services/social/global-line-sender";
import { loveWindow, rewardTemperatureOfLove } from "../services/social/love";
import { ensureDefaultBots } from "../services/social/news/default-bots";
import { runDueChecks } from "../services/social/news/run-checks";
import { followOwnerOfNewPlayers } from "../services/social/owner-follow";
import { rollUpProfileInsights } from "../services/social/profile-insights/rollup";
import { birthdayGiftJobs } from "./birthday-gifts";
import { discordFeedJobs } from "./discord-feeds";
import { mileageJobs } from "./mileage";
import { triggerJobs } from "./queue/store";
import { defineJob, type Job } from "./types";

/**
 * Legacy temperatureoflove_dailylike.php (daily cron during the February
 * event). A scheduled run pays the posts since the last one that finished
 * (`JobRun.position`), so a missed day is paid by the next run, and the first
 * run of March pays the last day of February. A manual run pays the posts of
 * the last 24 hours in any month.
 */
export const temperatureOfLoveJob = defineJob({
	catchUp: true,
	name: "temperature-of-love",
	resume: true,
	async run(ctx) {
		if (ctx.trigger !== "cron") {
			const result = await rewardTemperatureOfLove(ctx.startedAt);
			ctx.log("rewarded", { ...result });
			return result;
		}
		const last = await JobRunModel.findOne(
			{ name: ctx.name },
			{ position: 1 }
		).lean();
		const window = loveWindow(ctx.startedAt, last?.position);
		if (!window) {
			ctx.log("event inactive, skipping");
			return { skipped: true };
		}
		const result = await rewardTemperatureOfLove(ctx.startedAt, window);
		await JobRunModel.updateOne(
			{ name: ctx.name },
			{ $set: { position: ctx.startedAt } }
		);
		ctx.log("rewarded", { ...result });
		return result;
	},
	schedule: "7 0 * * *", // daily 00:07 UTC
});

/**
 * Mirror public activities (casino, parties, raids, Titan+, community challenges,
 * mystery boxes) into feed system posts (legacy load_posts.php showed them
 * inline). Exactly-once via a unique index, so overlapping runs are safe.
 * Runs when an activity is inserted (job stream trigger,
 * jobs/stream/triggers.ts); the schedule is the backstop.
 */
export const activityBridgeJob = defineJob({
	name: "social-activity-bridge",
	async run(ctx) {
		const result = await syncActivityPosts({ now: ctx.startedAt });
		ctx.log("mirrored", { ...result });
		return result;
	},
	schedule: "*/10 * * * *",
});

/**
 * The all-server chat line (services/social/global-line-sender.ts): one line a
 * run, the rarest first. Runs when a line is queued (jobs/stream/triggers.ts)
 * and asks for its own next run while more wait; the schedule is the backstop.
 */
export const globalChatLinesJob = defineJob({
	name: "global-chat-lines",
	async run(ctx) {
		const { nextAt, sent } = await sendGlobalLine();
		if (nextAt) {
			await triggerJobs([{ key: "next", name: ctx.name, runAt: nextAt }]);
		}
		if (sent) {
			ctx.log("sent", { kind: sent });
		}
		return { nextAt, sent };
	},
	schedule: "*/5 * * * *",
});

/**
 * News bots: check the RSS and Atom feeds that are due and post what is new
 * (services/social/news). The live site first adds the bots it always has
 * (default-bots.ts). A feed that starts failing alerts staff once.
 */
export const newsFeedsJob = defineJob({
	name: "news-feeds",
	async run(ctx) {
		const added =
			ENV.NODE_ENV === "production" ? await ensureDefaultBots() : [];
		if (added.length > 0) {
			ctx.log("added news bots", { added });
		}
		const result = await runDueChecks({ signal: ctx.signal });
		if (result.startedFailing.length > 0) {
			await ctx.alert(
				"news-feed-failing",
				`News feeds failing: ${result.startedFailing.join(", ")}. See /admin/feeds.`,
				{ feeds: result.startedFailing },
				{ once: true }
			);
		}
		ctx.log("checked", { ...result });
		return result;
	},
	schedule: "* * * * *",
	timeoutMs: 5 * 60_000,
});

/**
 * Every player follows the owner (services/social/owner-follow.ts). Each
 * minute the players added since the last run get the follow; the first run
 * walks every existing player, 50,000 a run. One small index read when no one
 * is new.
 */
export const ownerFollowJob = defineJob({
	name: "follow-owner",
	async run(ctx) {
		const result = await followOwnerOfNewPlayers({
			now: ctx.startedAt,
			signal: ctx.signal,
		});
		if (!result.ownerFound) {
			await ctx.alert(
				"owner-profile-missing",
				"The owner's profile is missing, so new players don't follow the owner."
			);
		} else if (result.added > 0) {
			ctx.log("players now follow the owner", { ...result });
		}
		return result;
	},
	schedule: "* * * * *",
});

/**
 * Rebuilds the feed counters (post comment and like counts, comment like
 * counts) from the source rows. Run once after the legacy import
 * (POST /api/jobs/social-reindex/run) and nightly to fix drift. Writes only
 * the rows that are wrong.
 */
export const socialReindexJob = defineJob({
	name: "social-reindex",
	resume: true,
	async run(ctx) {
		return await reindexSocialCounters((message) => ctx.log(message));
	},
	schedule: "27 4 * * *", // daily 04:27 UTC, after forum-reindex
	timeoutMs: 30 * 60_000,
});

/**
 * Daily totals of profile insights (services/social/profile-insights): adds up
 * yesterday's views per player, and any day a missed night left out. The rows
 * they are made of are deleted after 30 days; the totals stay.
 */
export const profileInsightsJob = defineJob({
	name: "profile-insights-rollup",
	resume: true,
	async run(ctx) {
		const result = await rollUpProfileInsights(ctx.startedAt, ctx.signal);
		ctx.log("days added up", { ...result });
		return result;
	},
	schedule: "20 0 * * *", // daily 00:20 UTC
	timeoutMs: 30 * 60_000,
});

/**
 * Couples who married on this day of an earlier year (#1739). A run that comes
 * late is still for the day of its slot: that day is a year away otherwise.
 */
export const weddingAnniversariesJob = defineJob({
	catchUp: true,
	name: "wedding-anniversaries",
	resume: true,
	async run(ctx) {
		const result = await shareAnniversaries(ctx.slot ?? ctx.startedAt);
		ctx.log("posted", { ...result });
		return result;
	},
	schedule: "7 0 * * *", // daily 00:07 UTC
});

export const socialJobs: Job[] = [
	temperatureOfLoveJob,
	activityBridgeJob,
	globalChatLinesJob,
	newsFeedsJob,
	ownerFollowJob,
	socialReindexJob,
	profileInsightsJob,
	weddingAnniversariesJob,
	...birthdayGiftJobs,
	...mileageJobs,
	...discordFeedJobs,
];
