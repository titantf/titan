// Work package: core — scheduled jobs.
import { STAFF_ROLE_PATTERN } from "@hype/auth";
import type { mongoose } from "@hype/db";
import {
	DeviceSessionModel,
	RoleGrantModel,
	SessionModel,
	UserModel,
} from "@hype/db";

import { ENV } from "../env.server";
import { runDueDeletions } from "../services/core/account-data/requests";
import { syncRoleGrant } from "../services/core/roles";
import { runTitleAwards } from "../services/titles/award";
import type { Job } from "./types";
import { defineJob } from "./types";

/**
 * Titles of the day and the weekly region owners (services/titles/award.ts).
 * Daily at 00:02 UTC: gives each daily title to whoever topped the UTC day
 * that just ended, and on Mondays each region to its top earner of the week
 * that just ended. Every row is written once (unique on day + title), so a
 * second run changes nothing, and a missed run is caught up by the next one
 * (the last three days and last week are checked each time).
 */
export const awardTitles = defineJob({
	name: "titles-award",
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
 * Legacy role rows expired silently (checked on every request with
 * `expire >= now OR expire = 0`). Requests already refuse an expired grant
 * (`requireRole` → `staffGrantExpired`); this hourly job demotes every user
 * whose staff grant expired while they still hold the role (however long ago:
 * a missed window never leaves an expired staff role applied) and re-applies
 * grants that expired in the last 48 h (Titan+ flags). Idempotent. The
 * delayed job queue also runs it at each grant's expiresAt
 * (jobs/stream/arm-rules.ts), so a staff role drops when its grant ends.
 */
export const expireRoleGrants = defineJob({
	name: "core-expire-role-grants",
	async run(ctx) {
		const now = new Date();
		const staff = await UserModel.find(
			{ role: { $regex: STAFF_ROLE_PATTERN }, steamId: { $exists: true } },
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
		ctx.log("role grants synced", { changed, checked: steamIds.length });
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

export const coreJobs: Job[] = [
	expireRoleGrants,
	pruneDeviceSessions,
	awardTitles,
	runAccountDeletions,
];
