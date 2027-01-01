// The writes behind lifting or shortening a ban, shared by the website unban
// (./bans.ts), the staff vote that lifts one (./ban-reviews.ts) and a ban
// appeal that is granted in part (./ban-appeal-admin.ts): revoke the active
// Ban rows, re-mirror what is left onto the user, and have the game servers
// re-read the player's bans after the commit (rev bump for the player, and
// `sm_reloadadmins` queued on the online servers concerned, ./staff-sync.ts).
import { BanModel, type mongoose, UserModel } from "@hype/db";
import { activeBanFilter, longestActiveBan } from "@hype/db/lib/bans";

import { forgetBanLockouts } from "../../lib/ban-gate";
import { logEvent } from "../../lib/request-log";
import { checkRolesOfUser } from "../discord-bot/role-nudge";
import { bumpRevs, revFromDate } from "../game/core/revs";
import { queueStaffRefresh } from "./staff-sync";

type Session = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;

/**
 * Mirror the longest active Ban row onto the user (or clear the mirror when
 * none is left), so the sign-in check and getActiveBan agree. An account a
 * player was moved away from (#246) stays locked whatever its bans say. The
 * Discord roles follow the ban once the transaction is over.
 */
export async function mirrorActiveBan(
	userId: Id,
	steamId: string | null,
	now: Date,
	session: Session
): Promise<void> {
	const row = steamId ? await longestActiveBan(steamId, now, session) : null;
	await UserModel.updateOne(
		{ _id: userId, movedAt: null },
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
	checkRolesOfUser(userId, session);
}

/**
 * Game servers re-read the player's `bans` section (also done by the rev
 * watcher), and the online servers of `scopes` (default every server) recheck
 * their connected players. Returns how many servers were queued.
 */
export async function resyncBans(
	steamId: string | null,
	now: Date,
	scopes: readonly (readonly string[] | null)[] = [null]
): Promise<number> {
	if (!steamId) {
		return 0;
	}
	// The site lockout (#835) reads the new state on the next request.
	forgetBanLockouts(steamId);
	await bumpRevs(steamId, ["bans"], revFromDate(now)).catch(
		(error: unknown) => {
			logEvent("warn", { action: "admin.ban.rev_bump_failed" }, error);
		}
	);
	return (await queueStaffRefresh(scopes, {}, now.getTime())).length;
}

export interface LiftInput {
	/** Only these rows; unset: every active ban. */
	banIds?: readonly mongoose.Types.ObjectId[];
	issuedUpTo?: Date;
	revokedById: Id | null;
	target: { id: Id; steamId: string | null };
}

/** A Ban row a lift revoked (for the admin XP take-backs, #1164). */
export interface LiftedBan {
	bannedById: Id | null;
	createdAt: Date;
	id: string;
}

/**
 * Revoke the player's active Ban rows inside the caller's transaction and
 * re-mirror the user. With `issuedUpTo`, only rows issued up to that time
 * (a vote decides the bans that existed when it opened, not newer ones).
 * Returns the revoked rows. Call `resyncBans` after the commit.
 */
export async function liftActiveBanRows(
	input: LiftInput,
	now: Date,
	session: Session
): Promise<LiftedBan[]> {
	const { target } = input;
	if (!target.steamId) {
		await mirrorActiveBan(target.id, null, now, session);
		return [];
	}
	const filter = {
		...activeBanFilter(target.steamId, now, "any"),
		...(input.issuedUpTo ? { createdAt: { $lte: input.issuedUpTo } } : {}),
		...(input.banIds ? { _id: { $in: [...input.banIds] } } : {}),
	};
	const rows = await BanModel.find(filter, { bannedById: 1, createdAt: 1 })
		.session(session)
		.lean();
	if (rows.length > 0) {
		await BanModel.updateMany(
			{ ...filter, _id: { $in: rows.map((r) => r._id) } },
			{ $set: { revokedAt: now, revokedById: input.revokedById } },
			{ session }
		);
	}
	await mirrorActiveBan(target.id, target.steamId, now, session);
	return rows.map((r) => ({
		bannedById: r.bannedById ?? null,
		createdAt: r.createdAt,
		id: String(r._id),
	}));
}

/** `liftActiveBanRows`, returning the number of revoked rows. */
export async function liftActiveBans(
	input: LiftInput,
	now: Date,
	session: Session
): Promise<number> {
	return (await liftActiveBanRows(input, now, session)).length;
}

/**
 * Bring the end of the player's active bans forward to `endsAt` inside the
 * caller's transaction and re-mirror the user. Bans that end sooner stay as
 * they are. Returns how many rows changed. Call `resyncBans` after the commit.
 */
export async function shortenActiveBans(
	input: { endsAt: Date; target: { id: Id; steamId: string } },
	now: Date,
	session: Session
): Promise<number> {
	const { endsAt, target } = input;
	const rows = await BanModel.find(
		{
			$and: [
				activeBanFilter(target.steamId, now, "any"),
				{ $or: [{ permanent: true }, { expiresAt: { $gt: endsAt } }] },
			],
		},
		{ createdAt: 1 }
	)
		.session(session)
		.lean();
	for (const row of rows) {
		const seconds = (endsAt.getTime() - row.createdAt.getTime()) / 1000;
		// biome-ignore lint/performance/noAwaitInLoops: one transaction runs its writes in order
		await BanModel.updateOne(
			{ _id: row._id },
			{
				$set: {
					expiresAt: endsAt,
					lengthSeconds: Math.max(1, Math.round(seconds)),
					permanent: false,
				},
			},
			{ session }
		);
	}
	await mirrorActiveBan(target.id, target.steamId, now, session);
	return rows.length;
}
