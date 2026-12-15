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
// A ban also closes the player's open trading in the same transaction
// (../market/ban-cleanup.ts): pending trade offers always, and for a
// permanent ban the listings, buy orders, trade posts and mystery boxes.
//
// No one decides a long ban alone: a ban of `reviewMinDays` or more (or a
// permanent one) opens a staff vote in the same transaction (./ban-reviews.ts).
// The ban holds while staff vote; if enough of them vote to lift it, it is
// lifted.
import { BanModel, type mongoose, SessionModel, UserModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { requestRenewalStop } from "../commerce/renewal-stops";
import { emailBanNotice } from "../email/triggers";
import {
	afterBanCleanup,
	type BanCleanup,
	banCleanupNote,
	closeTradingOnBan,
} from "../market/ban-cleanup";
import { liftActiveBans, mirrorActiveBan, resyncBans } from "./ban-lift";
import { reviewNewBan, voidOpenReview } from "./ban-review-cases";
import { logStaffAction, type StaffActor } from "./logs";

type Id = string | mongoose.Types.ObjectId;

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
): Promise<{ banId: string; reviewId: string | null }> {
	const { expiresInDays, reason, target } = input;
	const lengthSeconds = expiresInDays ? expiresInDays * 86_400 : 0;
	let closed: BanCleanup | null = null;
	let reviewId: string | null = null;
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
		closed = await closeTradingOnBan({
			now,
			permanent: lengthSeconds === 0,
			session,
			staffId: actor.id,
			target: { steamId: target.steamId, userId: target.id },
		});
		await logStaffAction(
			actor,
			`banned ${target.label} ${expiresInDays ? `for ${expiresInDays} days` : "permanently"} (${reason})${banCleanupNote(closed)}`,
			{ session }
		);
		reviewId = await reviewNewBan(
			{ days: expiresInDays ?? null, target },
			now,
			session
		);
		return id ?? String(target.id);
	});
	if (closed) {
		afterBanCleanup(closed);
	}
	await resyncBans(target.steamId, now);
	emailBanNotice({
		banId,
		expiresAt: lengthSeconds
			? new Date(now.getTime() + lengthSeconds * 1000)
			: null,
		reason,
		userId: target.id,
	});
	return { banId, reviewId };
}

/**
 * Lift a ban now: revoke every active Ban row (any issuer, website or
 * in-game) and clear the user mirror in one transaction; an open staff vote
 * on the player ends with nothing to decide. Returns the number of revoked
 * rows. Staff go through `requestUnban` (./ban-reviews.ts), which calls this
 * only when no vote is needed.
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
		const count = await liftActiveBans(
			{ revokedById: actor.id, target },
			now,
			session
		);
		const why = input.reason ? ` (${input.reason})` : "";
		const rows = count ? ` [${count} ban rows revoked]` : "";
		await logStaffAction(actor, `unbanned ${target.label}${why}${rows}`, {
			session,
		});
		await voidOpenReview(
			target.id,
			`${actor.name} lifted the ban directly${why}.`,
			now,
			session
		);
		return count;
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
