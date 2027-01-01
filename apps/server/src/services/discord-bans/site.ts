// The site side of the Discord ban sync (#1361): a Discord ban becomes a
// site ban for every server, and a Discord unban lifts it. A site ban made
// from Discord does what a website ban does (./../admin/bans.ts): the user
// mirror, the lockout, renewal stop, trading closed, a staff vote (it is
// permanent), the game servers told and the player emailed. It is marked
// `origin: "discord"` so it is never sent back to Discord.
import { BanModel, type mongoose, UserModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import { mirrorActiveBan, resyncBans } from "../admin/ban-lift";
import { reviewNewBan } from "../admin/ban-review-cases";
import { signOutBannedStaff } from "../admin/ban-sessions";
import { type LogActor, logStaffAction, type StaffActor } from "../admin/logs";
import { requestRenewalStop } from "../commerce/renewal-stops";
import { emailBanNotice } from "../email/triggers";
import {
	afterBanCleanup,
	type BanCleanup,
	banCleanupNote,
	closeTradingOnBan,
} from "../market/ban-cleanup";
import type { LinkedAccount } from "./plan";

/** Where the sync's staff log rows say they happened. */
const HOSTNAME = "Discord";
/** Who they name when no known staff member did it. */
const SYNC: LogActor = { id: null, name: "Discord ban sync" };

async function nameOf(userId: string): Promise<string | null> {
	const user = await UserModel.findById(userId, { name: 1 }).lean<{
		name?: string | null;
	}>();
	return user?.name ?? null;
}

/** The staff member behind a Discord ban, when their Discord is linked. */
export async function moderatorOf(
	link: LinkedAccount | undefined
): Promise<StaffActor | null> {
	if (!link) {
		return null;
	}
	const name = (await nameOf(link.userId)) ?? link.steamId;
	return { id: link.userId, name, steamId: link.steamId };
}

export interface SiteBanFromDiscord {
	discordId: string;
	link: LinkedAccount;
	moderator: StaffActor | null;
	reason: string;
}

/**
 * A permanent site ban for every server, made from a Discord ban. Null when
 * one is active already (the backfill and the job at the same moment).
 */
export async function banOnSite(
	input: SiteBanFromDiscord,
	now: Date
): Promise<string | null> {
	const { link, moderator, reason } = input;
	const label = `${(await nameOf(link.userId)) ?? link.steamId} (${link.steamId})`;
	const target = { id: link.userId, label, steamId: link.steamId };
	let closed: BanCleanup | null = null;
	const banId = await withTransaction(async (session) => {
		const made = await BanModel.exists({
			$or: [{ permanent: true }, { expiresAt: { $gt: now } }],
			discordUserId: input.discordId,
			origin: "discord",
			revokedAt: { $exists: false },
		}).session(session);
		if (made) {
			return null;
		}
		const [ban] = await BanModel.create(
			[
				{
					bannedById: moderator?.id,
					createdAt: now,
					discordBannedAt: now,
					discordUserId: input.discordId,
					lengthSeconds: 0,
					origin: "discord",
					permanent: true,
					reason,
					steamId: link.steamId,
					userId: link.userId,
				},
			],
			{ session }
		);
		const id = String(ban?._id ?? "");
		await mirrorActiveBan(link.userId, link.steamId, now, session);
		await requestRenewalStop({ banId: id, userId: link.userId }, session, now);
		await signOutBannedStaff(link.userId, session);
		closed = await closeTradingOnBan({
			now,
			permanent: true,
			session,
			staffId: moderator?.id ?? null,
			target: { steamId: link.steamId, userId: link.userId },
		});
		await logStaffAction(
			moderator ?? SYNC,
			`banned ${label} permanently (${reason}) [Discord ban]${banCleanupNote(closed)}`,
			{ hostname: HOSTNAME, session }
		);
		await reviewNewBan({ days: null, target }, now, session);
		return id;
	});
	if (!banId) {
		return null;
	}
	if (closed) {
		afterBanCleanup(closed);
	}
	await resyncBans(link.steamId, now);
	emailBanNotice({ banId, expiresAt: null, reason, userId: link.userId });
	return banId;
}

/**
 * Lift the site bans made from a Discord ban that Discord lifted: only those
 * rows (a site ban of the same player stays), then the user mirror follows
 * what is left, and each player gets one staff log line. Returns the number
 * of rows lifted.
 */
export async function liftOnSite(
	banIds: readonly string[],
	now: Date
): Promise<number> {
	const filter = {
		_id: { $in: [...banIds] },
		origin: "discord" as const,
		revokedAt: { $exists: false },
	};
	const { lifted, steamIds } = await withTransaction(async (session) => {
		const rows = await BanModel.find(filter, { steamId: 1, userId: 1 })
			.session(session)
			.lean<{ steamId: string; userId?: mongoose.Types.ObjectId | null }[]>();
		await BanModel.updateMany(
			filter,
			{ $set: { discordLiftedAt: now, revokedAt: now } },
			{ session }
		);
		const players = new Map(rows.map((row) => [row.steamId, row.userId]));
		for (const [steamId, userId] of players) {
			let label = steamId;
			if (userId) {
				// biome-ignore lint/performance/noAwaitInLoops: one transaction, one player at a time
				await mirrorActiveBan(userId, steamId, now, session);
				label = `${(await nameOf(String(userId))) ?? steamId} (${steamId})`;
			}
			await logStaffAction(
				SYNC,
				`lifted the Discord ban of ${label} [Discord unban]`,
				{ hostname: HOSTNAME, session }
			);
		}
		return { lifted: rows.length, steamIds: [...players.keys()] };
	});
	await Promise.all(steamIds.map((steamId) => resyncBans(steamId, now)));
	return lifted;
}

/** Mark site bans as sent to (or now held by) a Discord account. */
export async function markSent(
	banIds: readonly string[],
	discordId: string,
	now: Date
): Promise<void> {
	await BanModel.updateMany(
		{ _id: { $in: [...banIds] } },
		{
			$addToSet: { discordSentTo: discordId },
			$set: { discordBannedAt: now, discordUserId: discordId },
		}
	);
}

/** Mark the ended site bans a Discord account was banned for as lifted there. */
export async function markEnded(discordId: string, now: Date): Promise<void> {
	await BanModel.updateMany(
		{
			$or: [{ discordUserId: discordId }, { discordSentTo: discordId }],
			discordLiftedAt: { $exists: false },
			origin: { $ne: "discord" as const },
		},
		{ $set: { discordLiftedAt: now } }
	);
}

/** Mark site bans whose Discord side was lifted. */
export async function markLifted(
	banIds: readonly string[],
	now: Date
): Promise<void> {
	if (banIds.length > 0) {
		await BanModel.updateMany(
			{ _id: { $in: [...banIds] } },
			{ $set: { discordLiftedAt: now } }
		);
	}
}
