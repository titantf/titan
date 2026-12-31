// Work package: discord feeds: the retry of posts Discord refused for now,
// and the outside news (TF2 blog, Steam group, X). Both do nothing while no
// feed has a webhook. Registered in ./pkg-social.ts.
import { retryPosts } from "../services/discord-feeds/post";
import {
	checkSources,
	NEWS_FAILING_AFTER,
} from "../services/discord-feeds/sources";
import {
	getServersConfig,
	isDiscordWebhookUrl,
} from "../services/servers/discord";
import { defineJob, type Job } from "./types";

export const discordFeedRetryJob = defineJob({
	name: "discord-feed-retry",
	partFailed:
		"Some posts for our Discord channels were not sent. They are not tried again.",
	async run(ctx) {
		// The webhook for calls for players is on the servers settings page.
		const { seedWebhookUrl: seeds } = await getServersConfig();
		const result = await retryPosts({
			signal: ctx.signal,
			webhooks: isDiscordWebhookUrl(seeds) ? { seeds } : {},
		});
		if (result.sent + result.queued + result.failed + result.cutOff > 0) {
			ctx.log("retried", { ...result });
		}
		if (result.refused.length > 0) {
			await ctx.alert(
				"discord-feed-refused",
				`Discord refuses these feeds, their posts wait: ${result.refused.join(", ")}. Check the bot's rights in the channel and the feed's webhook.`
			);
		}
		return result;
	},
	schedule: "* * * * *",
	timeoutMs: 5 * 60_000,
});

export const discordFeedNewsJob = defineJob({
	name: "discord-feed-news",
	async run(ctx) {
		const checks = await checkSources({ signal: ctx.signal });
		const on = checks.filter((c) => c.status !== "off");
		for (const check of on) {
			ctx.log(`checked ${check.feed}`, { ...check });
		}
		const failing = on.filter((c) => c.failures === NEWS_FAILING_AFTER);
		if (failing.length > 0) {
			await ctx.alert(
				"discord-feed-failing",
				`Discord news feeds failing for an hour: ${failing.map((c) => `${c.feed} (${c.error})`).join(", ")}`,
				{ feeds: failing.map((c) => c.feed) },
				{ once: true }
			);
		}
		return { checks };
	},
	// The TF2 blog tells readers to come back after 10 minutes.
	schedule: "3-59/10 * * * *",
	timeoutMs: 2 * 60_000,
});

export const discordFeedJobs: Job[] = [discordFeedRetryJob, discordFeedNewsJob];
