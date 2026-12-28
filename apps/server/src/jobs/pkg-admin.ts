// Work package: admin — extra scheduled jobs owned by this package (append here).
//
// Staff role expiry is handled by the core `core-expire-role-grants` job:
// staff roles live in RoleGrant (see services/admin/staff.ts), so there is a
// single expiry job.
import { sweepBanReviews } from "../services/admin/ban-review-sweep";
import { sweepStrikeBans } from "../services/admin/strike-ban";
import { sweepDiscordModXp } from "../services/admin-xp/sweep-discord-mod";
import { sweepEventHostXp } from "../services/admin-xp/sweep-events";
import { sweepServerIssueXp } from "../services/admin-xp/sweep-server-issues";
import { syncDiscordBans } from "../services/discord-bans/sync";
import { sweepWorkshopReviews } from "../services/workshop-reviews/sweep";
import { defineJob, type Job } from "./types";

/**
 * Staff votes on bans: end cases whose ban ran out, remind voters who have
 * not voted after 48 hours, and tell root about votes overdue after 7 days
 * (services/admin/ban-review-sweep.ts). A stalled vote never lifts a ban.
 */
export const banReviewSweep = defineJob({
	name: "admin-ban-review-sweep",
	async run(ctx) {
		const result = await sweepBanReviews();
		ctx.log("swept open ban reviews", { ...result });
		return result;
	},
	schedule: "23 * * * *", // hourly
});

/**
 * Staff votes on the Workshop (#1824): the same reminder and hand-over to
 * root, and a vote for whatever waits for staff without one
 * (services/workshop-reviews/sweep.ts).
 */
export const workshopReviewSweep = defineJob({
	name: "admin-workshop-review-sweep",
	async run(ctx) {
		const result = await sweepWorkshopReviews();
		ctx.log("swept open workshop reviews", { ...result });
		return result;
	},
	schedule: "29 * * * *", // hourly
});

/**
 * Bans a strike ordered (#221) that the request itself did not get to write,
 * for example because the API restarted right after the strike
 * (services/admin/strike-ban.ts). Finds nothing most of the time.
 */
export const strikeBanSweep = defineJob({
	name: "admin-strike-bans",
	partFailed:
		"Some bans that a strike ordered went wrong, so those players may not be banned yet. It tries again every 5 minutes.",
	async run(ctx) {
		const result = await sweepStrikeBans();
		if (result.written > 0 || result.failed > 0) {
			ctx.log("wrote bans of strikes", { ...result });
		}
		return result;
	},
	schedule: "*/5 * * * *",
});

/**
 * Admin XP for hosting events (#1164): an approved event that ended in the
 * last week pays its staff host once it ran with players on a titan server
 * (services/admin-xp/sweep-events.ts).
 */
export const adminXpEventSweep = defineJob({
	name: "admin-xp-event-hosts",
	async run(ctx) {
		const result = await sweepEventHostXp(ctx.startedAt);
		ctx.log("paid event hosts", { ...result });
		return result;
	},
	schedule: "41 * * * *", // hourly
});

/**
 * Admin XP for game server issues (#1164): a staff member's bug ticket whose
 * GitHub issue was closed as fixed pays them; reopened takes it back
 * (services/admin-xp/sweep-server-issues.ts). Off without GITHUB_ISSUES_TOKEN.
 */
export const adminXpServerIssueSweep = defineJob({
	name: "admin-xp-server-issues",
	async run(ctx) {
		const result = await sweepServerIssueXp({ signal: ctx.signal });
		ctx.log("checked server issues", { ...result });
		return result;
	},
	schedule: "47 * * * *", // hourly
});

/**
 * Team level XP for Discord moderation (#1362): new audit log entries of the
 * community server since the last good run
 * (services/admin-xp/sweep-discord-mod.ts). Off without DISCORD_BOT_TOKEN and
 * DISCORD_COMMUNITY_GUILD_ID (or DISCORD_GUILD_ID).
 */
export const adminXpDiscordModSweep = defineJob({
	name: "admin-xp-discord-mod",
	async run(ctx) {
		const result = await sweepDiscordModXp({
			jobName: ctx.name,
			now: ctx.startedAt,
		});
		ctx.log("counted Discord moderation", { ...result });
		return result;
	},
	schedule: "53 */4 * * *", // every 4 hours
});

/**
 * Bans kept the same on titan.tf and the community Discord (#1361,
 * services/discord-bans/sync.ts): at most 20 changes on each side a run, the
 * rest next run. Off without DISCORD_BOT_TOKEN and
 * DISCORD_COMMUNITY_GUILD_ID (or DISCORD_GUILD_ID).
 */
export const discordBanSync = defineJob({
	name: "admin-discord-ban-sync",
	partFailed:
		"Some bans or unbans did not get from the website to Discord, or from Discord to the website. It tries each again after an hour.",
	async run(ctx) {
		const result = await syncDiscordBans({
			maxDiscordWrites: 20,
			maxSiteWrites: 20,
			write: true,
		});
		const changed = Object.values(result.done).some((n) => n > 0);
		if (changed || result.failed > 0 || result.deferred > 0) {
			ctx.log("synced Discord bans", { ...result });
		}
		return result;
	},
	schedule: "*/2 * * * *",
	timeoutMs: 5 * 60_000,
});

export const adminJobs: Job[] = [
	banReviewSweep,
	workshopReviewSweep,
	strikeBanSweep,
	adminXpEventSweep,
	adminXpServerIssueSweep,
	adminXpDiscordModSweep,
	discordBanSync,
];
