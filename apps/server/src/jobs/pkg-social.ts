// Work package: social — extra scheduled jobs owned by this package (append here).
import { ENV } from "../env.server";
import { syncActivityPosts } from "../services/social/activity-bridge";
import { reindexSocialCounters } from "../services/social/counters";
import {
	isLoveEventActive,
	rewardTemperatureOfLove,
} from "../services/social/love";
import { ensureDefaultBots } from "../services/social/news/default-bots";
import { runDueChecks } from "../services/social/news/run-checks";
import { followOwnerOfNewPlayers } from "../services/social/owner-follow";
import { rollUpProfileInsights } from "../services/social/profile-insights/rollup";
import { birthdayGiftJobs } from "./birthday-gifts";
import { discordFeedJobs } from "./discord-feeds";
import { defineJob, type Job } from "./types";

/** Legacy temperatureoflove_dailylike.php (daily cron during the February event). */
export const temperatureOfLoveJob = defineJob({
	name: "temperature-of-love",
	async run(ctx) {
		if (ctx.trigger === "cron" && !isLoveEventActive(ctx.startedAt)) {
			ctx.log("event inactive, skipping");
			return { skipped: true };
		}
		const result = await rewardTemperatureOfLove(ctx.startedAt);
		ctx.log("rewarded", { ...result });
		return result;
	},
	schedule: "7 0 * * *", // daily 00:07 UTC
});

/**
 * Mirror public activities (casino, LFG, raids, Titan+, community challenges,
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
				`News feeds failing: ${result.startedFailing.join(", ")}. See /admin/feeds.`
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
	async run(ctx) {
		const result = await rollUpProfileInsights(ctx.startedAt, ctx.signal);
		ctx.log("days added up", { ...result });
		return result;
	},
	schedule: "20 0 * * *", // daily 00:20 UTC
	timeoutMs: 30 * 60_000,
});

export const socialJobs: Job[] = [
	temperatureOfLoveJob,
	activityBridgeJob,
	newsFeedsJob,
	ownerFollowJob,
	socialReindexJob,
	profileInsightsJob,
	...birthdayGiftJobs,
	...discordFeedJobs,
];
