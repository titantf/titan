// Work package: core — scheduled jobs.
import { staffRoleQuery } from "@hype/auth";
import {
	DeviceSessionModel,
	type mongoose,
	RoleGrantModel,
	SessionModel,
	UserModel,
} from "@hype/db";
import { numberMembers } from "@hype/db/lib/member-numbers-sweep";

import { ENV } from "../env.server";
import { firstLookAtTiers } from "../services/achievements/catch-up";
import {
	ACCOUNT_MOVES_JOB,
	resumeAccountMoves,
} from "../services/admin/account-moves/sweep";
import { endFormerStaffEmail } from "../services/admin/email/former";
import { clearEndedBans } from "../services/admin/ended-bans";
import { fillItemGaps } from "../services/commerce/item-gaps";
import { runDueDeletions } from "../services/core/account-data/requests";
import { syncAllAvatarLooks } from "../services/core/avatar-look";
import { syncRoleGrant } from "../services/core/roles";
import { syncContributorLevels } from "../services/github/contributor-levels";
import {
	PAGES_MAX_AGE_MS,
	syncContributors,
} from "../services/github/contributors";
import { catchUpMedals } from "../services/medals/catch-up";
import { alignMedalRarities } from "../services/medals/rarity";
import { runTitleAwards } from "../services/titles/award";
import { giveTitlesTheirPicture } from "../services/titles/item-art";
import { backfillTitleItemInfo } from "../services/titles/item-info";
import { refreshChangedLevels } from "../services/titles/level-refresh";
import { runManiacTitles } from "../services/titles/maniac";
import { postWeeklyManiacs } from "../services/titles/maniac-weekly";
import { runRoleTitleSync } from "../services/titles/role-sync";
import { referralRewardsJob } from "./referral-rewards";
import { defineJob, type Job } from "./types";

/**
 * Titles of the day and the weekly region owners (services/titles/award.ts).
 * Daily at 00:02 UTC: gives each daily title to whoever topped the UTC day
 * that just ended, and on Mondays each region to its top earner of the week
 * that just ended. Every row is written once (unique on day + title), so a
 * second run changes nothing, and a missed run is caught up by the next one
 * (the last three days and last week are checked each time).
 */
export const awardTitles = defineJob({
	catchUp: true,
	name: "titles-award",
	resume: true,
	async run(ctx) {
		const { days, weeks } = await runTitleAwards(ctx.startedAt);
		const count = (rows: { awarded: unknown[] }[]) =>
			rows.reduce((sum, row) => sum + row.awarded.length, 0);
		const result = {
			dailyAwarded: count(days),
			regionsAwarded: count(weeks),
			resting: days.at(-1)?.resting ?? [],
		};
		ctx.log("titles awarded", result);
		return result;
	},
	schedule: "2 0 * * *",
});

/**
 * The Maniac titles (#779, services/titles/maniac.ts): each day at 00:20 UTC
 * they go to the most active players of the days up to yesterday. Does
 * nothing until an admin switches them on. The same day gives the same
 * answer, and a missed run is made up for by the next one.
 */
export const awardManiacTitles = defineJob({
	catchUp: true,
	name: "titles-maniac",
	partFailed:
		"Some Maniac titles were not given or taken back. It tries again the next day.",
	resume: true,
	async run(ctx) {
		const result = await runManiacTitles({
			now: ctx.startedAt,
			signal: ctx.signal,
		});
		if (result.enabled) {
			ctx.log("maniac titles worked out", { ...result });
		}
		return result;
	},
	schedule: "20 0 * * *",
});

/**
 * The new Maniacs of last week in one Discord post (#779,
 * services/titles/maniac-weekly.ts), on Monday at 17:00 UTC, or on Tuesday
 * when Monday's run was missed. One post per week, and none while the titles
 * are switched off.
 */
export const postManiacsOfWeek = defineJob({
	name: "titles-maniac-weekly",
	resume: true,
	async run(ctx) {
		const result = await postWeeklyManiacs(ctx.startedAt);
		if (result.players > 0) {
			ctx.log("new maniacs of the week", { ...result });
		}
		return result;
	},
	schedule: "0 17 * * *",
});

/**
 * Legacy role rows expired silently (checked on every request with
 * `expire >= now OR expire = 0`). Requests already refuse an expired grant
 * (`requireRole` → `staffGrantExpired`); this hourly job demotes every user
 * whose staff grant expired while they still hold the role (however long ago:
 * a missed window never leaves an expired staff role applied) and re-applies
 * grants that expired in the last 48 h (Titan+ flags). Idempotent. The
 * delayed job queue also runs it at each grant's expiresAt
 * (jobs/stream/arm-rules.ts), so a staff role drops when its grant ends.
 * Staff addresses of people who are no admin any more end here too.
 */
export const expireRoleGrants = defineJob({
	name: "core-expire-role-grants",
	async run(ctx) {
		const now = new Date();
		const staff = await UserModel.find(
			{ role: staffRoleQuery(), steamId: { $exists: true } },
			{ steamId: 1 }
		)
			.limit(5000)
			.lean<{ steamId?: string }[]>();
		const [stale, recent] = await Promise.all([
			RoleGrantModel.find({
				expiresAt: { $lte: now },
				steamId: { $in: staff.flatMap((u) => (u.steamId ? [u.steamId] : [])) },
			})
				.select({ steamId: 1 })
				.lean(),
			RoleGrantModel.find({
				expiresAt: {
					$gte: new Date(now.getTime() - 48 * 3_600_000),
					$lte: now,
				},
			})
				.select({ steamId: 1 })
				.lean(),
		]);
		const steamIds = [...new Set([...stale, ...recent].map((g) => g.steamId))];
		let changed = 0;
		for (const steamId of steamIds) {
			if (ctx.signal.aborted) {
				break;
			}
			// biome-ignore lint/performance/noAwaitInLoops: sequential on purpose (few rows, honours the abort signal between users)
			const result = await syncRoleGrant(steamId, now);
			if (!result.active) {
				changed += 1;
			}
		}
		const addresses = await endFormerStaffEmail();
		ctx.log("role grants synced", {
			addresses,
			changed,
			checked: steamIds.length,
		});
		return { changed, checked: steamIds.length };
	},
	schedule: "7 * * * *",
});

const PRUNE_BATCH = 1000;

interface DeviceRow {
	_id: mongoose.Types.ObjectId;
	sessionId?: mongoose.Types.ObjectId | null;
}

/**
 * Remove device metadata whose Better Auth session no longer exists (signed
 * out / expired / TTL-purged). Keyset scan over `_id` so live sessions at the
 * front never stall the job; stops early when the job is aborted.
 */
export const pruneDeviceSessions = defineJob({
	name: "core-prune-device-sessions",
	resume: true,
	async run(ctx) {
		let after: mongoose.Types.ObjectId | null = null;
		let scanned = 0;
		let removed = 0;
		while (!ctx.signal.aborted) {
			// biome-ignore lint/performance/noAwaitInLoops: keyset pagination is sequential by nature
			const devices: DeviceRow[] = await DeviceSessionModel.find({
				sessionId: { $type: "objectId" },
				...(after ? { _id: { $gt: after } } : {}),
			})
				.sort({ _id: 1 })
				.select({ sessionId: 1 })
				.limit(PRUNE_BATCH)
				.lean<
					{
						_id: mongoose.Types.ObjectId;
						sessionId?: mongoose.Types.ObjectId | null;
					}[]
				>();
			if (devices.length === 0) {
				break;
			}
			after = devices.at(-1)?._id ?? null;
			scanned += devices.length;
			const ids = devices.flatMap((d) => (d.sessionId ? [d.sessionId] : []));
			const alive = await SessionModel.find({
				_id: { $in: ids },
				expiresAt: { $gt: new Date() },
			})
				.select({ _id: 1 })
				.lean();
			const aliveSet = new Set(alive.map((s) => String(s._id)));
			const dead = devices
				.filter((d) => !aliveSet.has(String(d.sessionId)))
				.map((d) => d._id);
			if (dead.length > 0) {
				const result = await DeviceSessionModel.deleteMany({
					_id: { $in: dead },
				});
				removed += result.deletedCount;
			}
			if (devices.length < PRUNE_BATCH) {
				break;
			}
		}
		ctx.log("pruned device sessions", { removed, scanned });
		return { removed, scanned };
	},
	schedule: "23 4 * * *",
});

/**
 * Account deletions whose 14-day wait is over (services/core/account-data):
 * every 15 minutes, up to 10 per run, one at a time. A run that finds a ban,
 * a staff role or an open blocker is put off a day; one that fails part-way
 * retries hourly, 5 runs at most, then alerts staff. Also alerts for any
 * request older than 25 days that is not done.
 */
export const runAccountDeletions = defineJob({
	name: "core-account-deletions",
	run: (ctx) =>
		runDueDeletions({
			alert: ctx.alert,
			log: ctx.log,
			now: ctx.startedAt,
			secret: ENV.DELETION_RECORD_SECRET,
			signal: ctx.signal,
		}),
	schedule: "*/15 * * * *",
	timeoutMs: 30 * 60_000,
});

/**
 * What is left of a player's move to another Steam account (#246,
 * services/admin/account-moves/sweep.ts): the history rows that still name the
 * old SteamID64. A move asks for a run at once; every 5 minutes this picks up
 * one that stopped part-way. Repeating it changes nothing.
 */
export const runAccountMoves = defineJob({
	name: ACCOUNT_MOVES_JOB,
	run: (ctx) =>
		resumeAccountMoves({
			alert: ctx.alert,
			log: ctx.log,
			now: ctx.startedAt,
			signal: ctx.signal,
		}),
	schedule: "*/5 * * * *",
	timeoutMs: 30 * 60_000,
});

/**
 * The Contributor badge (services/github/contributors.ts): every 6 hours,
 * reads the public repositories of the titantf GitHub organisation and their
 * contributors, and gives or takes the badge of every linked GitHub account.
 * Pages read less than an hour ago are used again, so a run that a release cut
 * off does not spend GitHub's limit twice (#2918). Uses GITHUB_SYNC_TOKEN when
 * set, else runs unauthenticated. A short GitHub fault is asked again; one that
 * stays fails the run before any badge changes.
 * Then the contributor levels (#676, services/github/contributor-levels.ts):
 * every account's merged pull requests and completed issues, all time, so a
 * run is also the backfill and a rerun changes nothing. Search requests are
 * paced under GitHub's search limit, hence the longer timeout.
 */
export const syncGithubContributors = defineJob({
	name: "github-contributors",
	resume: true,
	async run(ctx) {
		const result = await syncContributors({
			maxAgeMs: PAGES_MAX_AGE_MS,
			now: ctx.startedAt,
			signal: ctx.signal,
		});
		ctx.log("contributors synced", { ...result });
		const levels = await syncContributorLevels({
			now: ctx.startedAt,
			signal: ctx.signal,
		});
		ctx.log("contributor levels synced", { ...levels });
		return { ...result, levels };
	},
	schedule: "17 */6 * * *",
	timeoutMs: 30 * 60_000,
});

/**
 * Titan 3 numbers (@hype/db/lib/member-numbers-sweep, #967). The first run is
 * the one-time backfill: every player with a sign-in, session or game since
 * the launch gets a number in order of first activity (it also retires the
 * first numbering, by account creation date). Then new players number
 * themselves at their first activity (Better Auth session hook, game session
 * start); later runs number only players the hooks missed. Only adds
 * `user.titan3Number` where it is missing: idempotent, and a run that stopped
 * early is carried on by the next one.
 */
export const numberMembersJob = defineJob({
	name: "core-member-numbers",
	async run(ctx) {
		const result = await numberMembers({
			now: ctx.startedAt,
			signal: ctx.signal,
		});
		ctx.log("member numbers", { ...result });
		return result;
	},
	schedule: "*/10 * * * *",
	timeoutMs: 20 * 60_000,
});

/**
 * Role titles (#945, services/titles/role-sync.ts): every 15 minutes, gives
 * the Admin / Mod, Titan+ and Contributor titles to whoever holds the role
 * and takes back the ones whose role ended without an event (Titan+ ran out,
 * a staff grant lapsed). Never equips. The first run that gets through is the
 * one-time backfill: silent grants, then a `data_migrations` marker; later
 * runs, and the per-player sync after each role change, notify. Idempotent.
 * Each run first gives title items made without a picture the name tag
 * (#1171, services/titles/item-art.ts) and title items without their quality
 * or description both (#1281, services/titles/item-info.ts). Each run ends with
 * the levels worn titles show (#1678, services/titles/level-refresh.ts).
 */
export const syncRoleTitles = defineJob({
	name: "titles-role-sync",
	async run(ctx) {
		const art = await giveTitlesTheirPicture();
		if (art.updated > 0) {
			ctx.log("title items given the name tag picture", { ...art });
		}
		const info = await backfillTitleItemInfo();
		if (info.updated > 0) {
			ctx.log("title items given their quality and description", { ...info });
		}
		const result = await runRoleTitleSync({
			now: ctx.startedAt,
			signal: ctx.signal,
		});
		ctx.log("role titles synced", { ...result });
		const levels = await refreshChangedLevels();
		if (levels > 0) {
			ctx.log("levels shown on worn titles refreshed", { levels });
		}
		if (result.failed > 0) {
			await ctx.alert(
				"role-titles-failed",
				`${result.failed} role title grants or revokes failed; the next run tries again.`,
				{ failed: result.failed }
			);
		}
		return result;
	},
	schedule: "*/15 * * * *",
	timeoutMs: 30 * 60_000,
});

/**
 * Item pictures and descriptions (#1078, services/commerce/item-gaps.ts):
 * gives items without a picture or description the one their kind has, so
 * the catalog, shop, inventory and collection book show no "?". What staff
 * uploaded or wrote is kept. The medals also get the rarity of their medal
 * (#1478, services/medals/rarity.ts), in place. Idempotent.
 */
export const fillItemGapsJob = defineJob({
	name: "items-fill-gaps",
	async run(ctx) {
		const result = await fillItemGaps();
		if (result.updated > 0) {
			ctx.log("items given their picture or description", { ...result });
		}
		const medals = await alignMedalRarities();
		if (medals.updated > 0) {
			ctx.log("medals given their rarity", { ...medals });
		}
		return { ...result, medalRarities: medals.updated };
	},
	schedule: "*/15 * * * *",
});

/**
 * Medals (#226, services/medals/catch-up.ts): every day at 04:40 UTC, gives
 * the players of Titan 3 any medal they earned that did not arrive at once
 * (a new year with Titan, a changed rule, a missed event). Idempotent.
 */
export const catchUpMedalsJob = defineJob({
	catchUp: true,
	name: "medals-catch-up",
	partFailed:
		"Some players did not get a medal they earned. It tries again the next day.",
	resume: true,
	async run(ctx) {
		const result = await catchUpMedals(ctx.signal);
		ctx.log("medals caught up", { ...result });
		return result;
	},
	schedule: "40 4 * * *",
	timeoutMs: 30 * 60_000,
});

/**
 * Achievement coins (#343, services/achievements/catch-up.ts): every day at
 * 05:10 UTC, notes the coins of players nobody looked at yet, and of an
 * achievement that is new, without telling anyone: they had those already.
 * What they earn from then on is told. Idempotent.
 */
export const firstLookAtTiersJob = defineJob({
	name: "achievements-first-look",
	partFailed:
		"The achievement coins of some players could not be noted. It tries again the next day.",
	resume: true,
	async run(ctx) {
		const result = await firstLookAtTiers(ctx.signal);
		ctx.log("achievement coins looked at", { ...result });
		return result;
	},
	schedule: "10 5 * * *",
	timeoutMs: 30 * 60_000,
});

/**
 * Titan 3D avatars (#1833, services/core/avatar-look.ts): a backdrop that went
 * without its player changing anything (Titan+ ended, the item was sold)
 * leaves their avatar too, and a picture that could not be drawn is drawn.
 * One read when nothing changed. Idempotent.
 */
export const syncAvatarLooksJob = defineJob({
	name: "avatar-looks-sync",
	partFailed:
		"Some Titan 3D avatars still have the wrong picture. It tries again every 5 minutes.",
	async run(ctx) {
		const result = await syncAllAvatarLooks(ctx.startedAt, ctx.signal);
		if (result.changed > 0 || result.failed > 0) {
			ctx.log("avatars given their backdrop", { ...result });
		}
		return result;
	},
	schedule: "*/5 * * * *",
});

/** Timed bans that ended leave the account (services/admin/ended-bans.ts). */
export const clearEndedBansJob = defineJob({
	name: "core-clear-ended-bans",
	run: async (ctx) => ({ cleared: await clearEndedBans(ctx.startedAt) }),
	schedule: "*/5 * * * *",
});

export const coreJobs: Job[] = [
	expireRoleGrants,
	clearEndedBansJob,
	pruneDeviceSessions,
	awardTitles,
	awardManiacTitles,
	postManiacsOfWeek,
	runAccountDeletions,
	runAccountMoves,
	syncGithubContributors,
	numberMembersJob,
	syncRoleTitles,
	fillItemGapsJob,
	catchUpMedalsJob,
	firstLookAtTiersJob,
	syncAvatarLooksJob,
	referralRewardsJob,
];
