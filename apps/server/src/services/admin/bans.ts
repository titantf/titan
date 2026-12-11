// Website bans and unbans (manage.php). Every ban is a `Ban` row (history,
// shown on /admin/users/:id) mirrored onto User.banned/banReason/banExpires,
// which Better Auth's admin plugin checks at sign-in. An unban revokes every
// active row for the player, in-game bans by other staff included: the game
// tells staff to "lift it on the website" for those (WEB_UNBAN_REQUIRED).
//
// A ban also asks, in the same transaction, for the player's card
// subscriptions to end at the period end (services/commerce/renewal-stops).
// The ban never waits on Polar: a job does that part later, with retries. An
// unban leaves the stop alone and does not restart any subscription.
import type { mongoose } from "@hype/db";
import { BanModel, SessionModel, UserModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { logEvent } from "../../lib/request-log";
import { requestRenewalStop } from "../commerce/renewal-stops";
import { bumpRevs, revFromDate } from "../game/core/revs";
import type { StaffActor } from "./logs";
import { logStaffAction } from "./logs";

type Session = mongoose.ClientSession;
type Id = string | mongoose.Types.ObjectId;

const activeFilter = (steamId: string, now: Date) => ({
	$or: [{ permanent: true }, { expiresAt: { $gt: now } }],
	revokedAt: { $exists: false },
	steamId,
});

/**
 * Mirror the longest active Ban row onto the user (or clear the mirror when
 * none is left), so the sign-in check and getActiveBan agree.
 */
async function mirrorActiveBan(
	userId: Id,
	steamId: string | null,
	now: Date,
	session: Session
): Promise<void> {
	const [row] = steamId
		? await BanModel.find(activeFilter(steamId, now))
				.sort([
					["permanent", -1],
					["expiresAt", -1],
				])
				.limit(1)
				.session(session)
				.lean()
		: [];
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
async function resyncBans(steamId: string | null, now: Date): Promise<void> {
	if (!steamId) {
		return;
	}
	await bumpRevs(steamId, ["bans"], revFromDate(now)).catch(
		(error: unknown) => {
			logEvent("warn", { action: "admin.ban.rev_bump_failed" }, error);
		}
	);
}

export interface WebBanInput {
	expiresInDays?: number;
	reason: string;
	target: { id: Id; label: string; steamId: string | null };
}

/**
 * Ban from the website: Ban row + user mirror + renewal stop + sessions
 * revoked, audited.
 */
export async function banFromWebsite(
	actor: StaffActor,
	input: WebBanInput,
	now = new Date()
): Promise<{ banId: string }> {
	const { expiresInDays, reason, target } = input;
	const lengthSeconds = expiresInDays ? expiresInDays * 86_400 : 0;
	const banId = await withTransaction(async (session) => {
		let id: string | null = null;
		if (target.steamId) {
			const [ban] = await BanModel.create(
				[
					{
						bannedById: actor.id,
						createdAt: now,
						expiresAt: lengthSeconds
							? new Date(now.getTime() + lengthSeconds * 1000)
							: undefined,
						lengthSeconds,
						permanent: lengthSeconds === 0,
						reason,
						steamId: target.steamId,
						userId: target.id,
					},
				],
				{ session }
			);
			id = ban ? String(ban._id) : null;
			await mirrorActiveBan(target.id, target.steamId, now, session);
		} else {
			// No SteamID (should not happen for Steam users): mirror only.
			await UserModel.updateOne(
				{ _id: target.id },
				{
					$set: {
						banExpires: lengthSeconds
							? new Date(now.getTime() + lengthSeconds * 1000)
							: null,
						banned: true,
						banReason: reason,
						updatedAt: now,
					},
				},
				{ session }
			);
		}
		await requestRenewalStop({ banId: id, userId: target.id }, session, now);
		await SessionModel.deleteMany({ userId: target.id }, { session });
		await logStaffAction(
			actor,
			`banned ${target.label} ${expiresInDays ? `for ${expiresInDays} days` : "permanently"} (${reason})`,
			{ session }
		);
		return id ?? String(target.id);
	});
	await resyncBans(target.steamId, now);
	return { banId };
}

/**
 * Unban from the website: revoke every active Ban row (any issuer, website or
 * in-game) and clear the user mirror in one transaction. Returns the number of
 * revoked rows.
 */
export async function unbanFromWebsite(
	actor: StaffActor,
	input: {
		reason?: string;
		target: { id: Id; label: string; steamId: string | null };
	},
	now = new Date()
): Promise<{ revoked: number }> {
	const { target } = input;
	const revoked = await withTransaction(async (session) => {
		const res = target.steamId
			? await BanModel.updateMany(
					activeFilter(target.steamId, now),
					{ $set: { revokedAt: now, revokedById: actor.id } },
					{ session }
				)
			: { modifiedCount: 0 };
		await mirrorActiveBan(target.id, null, now, session);
		const why = input.reason ? ` (${input.reason})` : "";
		const rows = res.modifiedCount
			? ` [${res.modifiedCount} ban rows revoked]`
			: "";
		await logStaffAction(actor, `unbanned ${target.label}${why}${rows}`, {
			session,
		});
		return res.modifiedCount;
	});
	await resyncBans(target.steamId, now);
	return { revoked };
}

export interface BanHistoryRow {
	bannedById: string | null;
	createdAt: Date;
	expiresAt: Date | null;
	id: string;
	legacyId: string | null;
	permanent: boolean;
	reason: string;
	revokedAt: Date | null;
}

/** Ban history of a player (newest first), for /admin/users/:id. */
export async function banHistory(
	steamId: string | null,
	limit = 25
): Promise<BanHistoryRow[]> {
	if (!steamId) {
		return [];
	}
	const rows = await BanModel.find({ steamId })
		.sort({ createdAt: -1 })
		.limit(limit)
		.lean();
	return rows.map((r) => ({
		bannedById: r.bannedById ? String(r.bannedById) : null,
		createdAt: r.createdAt,
		expiresAt: r.permanent ? null : (r.expiresAt ?? null),
		id: String(r._id),
		legacyId: r.legacyId === undefined ? null : String(r.legacyId),
		permanent: r.permanent,
		reason: r.reason,
		revokedAt: r.revokedAt ?? null,
	}));
}
