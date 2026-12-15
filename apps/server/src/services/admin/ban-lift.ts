// The writes behind lifting a ban, shared by the website unban (./bans.ts)
// and the staff vote that lifts one (./ban-reviews.ts): revoke the active
// Ban rows, re-mirror what is left onto the user, and have the game servers
// re-read the player's bans after the commit.
import { BanModel, type mongoose, UserModel } from "@hype/db";
import { activeBanFilter, longestActiveBan } from "@hype/db/lib/bans";

import { logEvent } from "../../lib/request-log";
import { bumpRevs, revFromDate } from "../game/core/revs";

type Session = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;

/**
 * Mirror the longest active Ban row onto the user (or clear the mirror when
 * none is left), so the sign-in check and getActiveBan agree.
 */
export async function mirrorActiveBan(
	userId: Id,
	steamId: string | null,
	now: Date,
	session: Session
): Promise<void> {
	const row = steamId ? await longestActiveBan(steamId, now, session) : null;
	await UserModel.updateOne(
		{ _id: userId },
		{
			$set: row
				? {
						banExpires: row.permanent ? null : (row.expiresAt ?? null),
						banned: true,
						banReason: row.reason,
						updatedAt: now,
					}
				: { banExpires: null, banned: false, banReason: null, updatedAt: now },
		},
		{ session }
	);
}

/** Game servers re-read the player's `bans` section (also done by the rev watcher). */
export async function resyncBans(
	steamId: string | null,
	now: Date
): Promise<void> {
	if (!steamId) {
		return;
	}
	await bumpRevs(steamId, ["bans"], revFromDate(now)).catch(
		(error: unknown) => {
			logEvent("warn", { action: "admin.ban.rev_bump_failed" }, error);
		}
	);
}

/**
 * Revoke the player's active Ban rows inside the caller's transaction and
 * re-mirror the user. With `issuedUpTo`, only rows issued up to that time
 * (a vote decides the bans that existed when it opened, not newer ones).
 * Returns the number of revoked rows. Call `resyncBans` after the commit.
 */
export async function liftActiveBans(
	input: {
		issuedUpTo?: Date;
		revokedById: Id | null;
		target: { id: Id; steamId: string | null };
	},
	now: Date,
	session: Session
): Promise<number> {
	const { target } = input;
	if (!target.steamId) {
		await mirrorActiveBan(target.id, null, now, session);
		return 0;
	}
	const filter = {
		...activeBanFilter(target.steamId, now),
		...(input.issuedUpTo ? { createdAt: { $lte: input.issuedUpTo } } : {}),
	};
	const res = await BanModel.updateMany(
		filter,
		{ $set: { revokedAt: now, revokedById: input.revokedById } },
		{ session }
	);
	await mirrorActiveBan(target.id, target.steamId, now, session);
	return res.modifiedCount;
}
