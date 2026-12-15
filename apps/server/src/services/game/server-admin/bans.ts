// server-admin: website bans in game — the `bans` section and the in-game
// staff events `admin.ban` / `admin.unban` (§9.3 item 7, §13).
//
// The website `Ban` is authoritative. An in-game ban writes a `Ban` row (full
// history), mirrors the effective ban onto `User.banned/banReason/banExpires`
// (what the Better Auth admin plugin enforces on sign-in), revokes the
// target's web sessions, asks for the target's card subscriptions to end at
// the period end (services/commerce/renewal-stops; a job tells Polar later),
// appends a staff `ServerLog` and notifies the actor.
// The target's pending trade offers are cancelled (../../market/ban-cleanup.ts).
// Everything runs in the event transaction, so a retry never bans twice.
import {
	BanModel,
	GamePresenceModel,
	type mongoose,
	SessionModel,
	UserModel,
} from "@hype/db";
import { activeBanFilter, raiseUserBan } from "@hype/db/lib/bans";
import {
	ADMIN_ACTOR_MIN_SESSION_SECONDS,
	ADMIN_BAN_TARGET_WINDOW_SECONDS,
	ADMIN_BANS_PER_ACTOR_PER_HOUR,
	ADMIN_INGAME_BAN_MAX_MINUTES,
	adminBan,
	adminUnban,
	type BansSection,
	LIMITS,
} from "@hype/game-contract";
import type { z } from "zod";

import { logStaffAction } from "../../admin/logs";
import { requestRenewalStop } from "../../commerce/renewal-stops";
import { getActiveBan } from "../../core/bans";
import { emailBanNotice } from "../../email/triggers";
import { banCleanupNote, closeTradingOnBan } from "../../market/ban-cleanup";
import type { EventCtx } from "../core/registry";
import { registerEvent } from "../core/registry";
import { notifyActor, postAdminDiscord } from "./notify";
import { canTarget, staffRights } from "./roles";
import { toUnix } from "./util";

type BansBody = z.infer<typeof BansSection>;

/** Load the `bans` section of a player. */
export async function loadBans(
	steamId: string,
	now = new Date()
): Promise<BansBody> {
	const ban = await getActiveBan(steamId, now);
	if (!ban) {
		return { active: null, banned: false };
	}
	return {
		active: {
			banId: ban.id,
			expiresAt: ban.permanent ? null : toUnix(ban.expiresAt),
			permanent: ban.permanent,
			reason: ban.reason,
		},
		banned: true,
	};
}

/** The actor of an admin event (the event's player). */
function actorOf(ctx: EventCtx, name: string) {
	if (!(ctx.steamId && ctx.userId)) {
		return ctx.reject("NO_ACTOR", "Admin events need an acting player");
	}
	return {
		id: ctx.userId,
		name: name || ctx.profile?.name || ctx.steamId,
		steamId: ctx.steamId,
	};
}

/** The target was on the calling server at `occurredAt` or left it < 1 h before. */
async function assertTargetWasHere(
	ctx: EventCtx,
	targetSteamId: string
): Promise<void> {
	const at = ctx.occurredAt.getTime();
	const here = await GamePresenceModel.exists({
		$or: [
			{ endedAt: null },
			{
				endedAt: {
					$gte: new Date(at - ADMIN_BAN_TARGET_WINDOW_SECONDS * 1000),
				},
			},
		],
		serverId: ctx.server._id,
		startedAt: { $lte: new Date(at + LIMITS.sessionStartSlackSeconds * 1000) },
		steamId: targetSteamId,
	}).session(ctx.session);
	if (!here) {
		ctx.reject(
			"NOT_PRESENT",
			"The ban target was not on this server within the last hour"
		);
	}
}

/**
 * Presence alone does not prove a staff actor (any token can emit
 * `session.start`): the actor's session on this server must already be
 * established (not opened in the same breath as the ban), and one actor may
 * only issue a few in-game bans per hour.
 */
async function assertActorEstablished(
	ctx: EventCtx,
	actorId: mongoose.Types.ObjectId
): Promise<void> {
	const at = ctx.occurredAt.getTime();
	const established = await GamePresenceModel.exists({
		endedAt: null,
		serverId: ctx.server._id,
		sessionId: ctx.sessionId,
		startedAt: {
			$lte: new Date(at - ADMIN_ACTOR_MIN_SESSION_SECONDS * 1000),
		},
	}).session(ctx.session);
	if (!established) {
		ctx.reject(
			"ACTOR_NOT_ESTABLISHED",
			"Staff actions need the actor connected for a few minutes"
		);
	}
	const recent = await BanModel.countDocuments({
		bannedById: actorId,
		createdAt: { $gte: new Date(at - 3_600_000) },
	}).session(ctx.session);
	if (recent >= ADMIN_BANS_PER_ACTOR_PER_HOUR) {
		ctx.reject("RATE_LIMITED", "Too many in-game bans by this actor");
	}
}

function lengthText(minutes: number): string {
	return minutes === 0 ? "permanently" : `for ${minutes} minutes`;
}

/**
 * Mirror the effective ban onto the Better Auth user (never shortens a longer
 * one), end the target's website sessions and cancel their pending trade
 * offers. Returns the banned user id and the audit note of what was closed
 * (null and "" for a SteamID that has no website account yet: the ban is
 * mirrored at their first sign-in).
 */
async function mirrorUserBan(
	targetSteamId: string,
	ban: { expiresAt: Date; reason: string },
	now: Date,
	session: mongoose.ClientSession
): Promise<{ note: string; userId: mongoose.Types.ObjectId | null }> {
	const user = await UserModel.findOne({ steamId: targetSteamId })
		.select({ _id: 1 })
		.session(session)
		.lean();
	if (!user?._id) {
		return { note: "", userId: null };
	}
	await raiseUserBan(user._id, ban, new Date(), session);
	// Banned players lose their website sessions (Better Auth `banUser` does the same).
	await SessionModel.deleteMany({ userId: user._id }, { session });
	const closed = await closeTradingOnBan({
		now,
		// In-game bans are always timed: listings stay up, nobody can take them.
		permanent: false,
		session,
		target: { steamId: targetSteamId, userId: user._id },
	});
	return { note: banCleanupNote(closed), userId: user._id };
}

export function registerBanEvents(): void {
	registerEvent(adminBan, async (ctx, p, session) => {
		const actor = actorOf(ctx, p.name);
		if (p.targetSteamId === actor.steamId) {
			ctx.reject("SELF", "You cannot ban yourself");
		}
		const [rights, targetUser] = await Promise.all([
			staffRights(actor.steamId, actor.id, ctx.occurredAt),
			UserModel.findOne({ steamId: p.targetSteamId })
				.select({ _id: 1 })
				.session(session)
				.lean(),
		]);
		if (!rights.ban) {
			ctx.reject("FORBIDDEN", "The actor has no ban right");
		}
		const targetRights = await staffRights(
			p.targetSteamId,
			targetUser?._id ?? null,
			ctx.occurredAt
		);
		if (!canTarget(rights, targetRights)) {
			ctx.reject("TARGET_IMMUNE", "The target is immune to this actor");
		}
		await assertTargetWasHere(ctx, p.targetSteamId);
		await assertActorEstablished(ctx, actor.id as mongoose.Types.ObjectId);

		// In-game bans are capped; longer or permanent bans are a website action.
		const capped = p.minutes === 0 || p.minutes > ADMIN_INGAME_BAN_MAX_MINUTES;
		const minutes = capped ? ADMIN_INGAME_BAN_MAX_MINUTES : p.minutes;
		const permanent = false;
		const expiresAt = new Date(ctx.occurredAt.getTime() + minutes * 60_000);
		const [ban] = await BanModel.create(
			[
				{
					bannedById: actor.id,
					createdAt: ctx.occurredAt,
					expiresAt,
					lengthSeconds: minutes * 60,
					permanent,
					reason: p.reason,
					steamId: p.targetSteamId,
					userId: targetUser?._id,
				},
			],
			{ session }
		);
		if (!ban) {
			return ctx.retry("BAN_NOT_CREATED");
		}
		const mirrored = await mirrorUserBan(
			p.targetSteamId,
			{ expiresAt, reason: p.reason },
			ctx.occurredAt,
			session
		);
		const bannedUserId = mirrored.userId;
		const closed = mirrored.note;
		if (bannedUserId) {
			await requestRenewalStop(
				{ banId: ban._id, userId: bannedUserId },
				session
			);
			// After the event transaction commits (a retried attempt queues nothing).
			ctx.afterCommit(() =>
				emailBanNotice({
					banId: ban._id,
					expiresAt,
					reason: p.reason,
					userId: bannedUserId,
				})
			);
		}

		const target = p.targetName
			? `"${p.targetSteamId}" (${p.targetName})`
			: `"${p.targetSteamId}"`;
		const via = p.source === "sbpp" ? " [SourceBans]" : "";
		await logStaffAction(
			actor,
			`banned ${target} ${lengthText(minutes)} (${p.reason})${via}${closed}`,
			{ hostname: ctx.server.name, session }
		);
		const message = `A ban of ${target} ${lengthText(minutes)} was issued in your name on ${ctx.server.name}: ${p.reason}`;
		await notifyActor({
			actorId: actor.id,
			message,
			payload: {
				banId: String(ban._id),
				href: "/admin",
				serverId: String(ctx.server._id),
			},
			session,
			title: "Ban issued in your name",
			type: "admin.ban.issued",
		});
		ctx.afterCommit(async () => {
			await postAdminDiscord(
				"In-game ban",
				`${actor.name} (${actor.steamId}) banned ${target} ${lengthText(minutes)} on ${ctx.server.name}: ${p.reason}${via}`
			);
		});
		ctx.touch(p.targetSteamId, "bans");
		ctx.audit({
			targetSteamId: p.targetSteamId,
			...(capped ? { requestedMinutes: p.minutes } : {}),
		});
		return {
			banId: String(ban._id),
			capped,
			expiresAt: toUnix(expiresAt),
			permanent,
		};
	});

	registerEvent(adminUnban, async (ctx, p, session) => {
		const actor = actorOf(ctx, p.name);
		const rights = await staffRights(actor.steamId, actor.id, ctx.occurredAt);
		if (!rights.unban) {
			ctx.reject("FORBIDDEN", "The actor has no unban right");
		}
		const active = activeBanFilter(p.targetSteamId, ctx.occurredAt);
		// Only the actor's own bans: a forged staff session can not lift
		// someone else's (or a website) ban network-wide.
		const res = await BanModel.updateMany(
			{ ...active, bannedById: actor.id },
			{ $set: { revokedAt: ctx.occurredAt } },
			{ session }
		);
		const others = await BanModel.exists(active).session(session);
		if (others) {
			if (res.modifiedCount === 0) {
				ctx.reject(
					"WEB_UNBAN_REQUIRED",
					"This ban was issued by someone else; lift it on the website"
				);
			}
			ctx.touch(p.targetSteamId, "bans");
			return { revoked: res.modifiedCount };
		}
		const user = await UserModel.findOneAndUpdate(
			{ banned: true, steamId: p.targetSteamId },
			{
				$set: {
					banExpires: null,
					banned: false,
					banReason: null,
					updatedAt: new Date(),
				},
			},
			{ projection: { _id: 1 }, session }
		).lean();
		const revoked =
			res.modifiedCount + (user && res.modifiedCount === 0 ? 1 : 0);
		if (revoked === 0) {
			ctx.reject("NOT_BANNED", "The player has no active ban");
		}
		const reason = p.reason ? ` (${p.reason})` : "";
		await logStaffAction(actor, `unbanned "${p.targetSteamId}"${reason}`, {
			hostname: ctx.server.name,
			session,
		});
		await notifyActor({
			actorId: actor.id,
			message: `"${p.targetSteamId}" was unbanned in your name on ${ctx.server.name}${reason}`,
			payload: { href: "/admin", serverId: String(ctx.server._id) },
			session,
			title: "Unban issued in your name",
			type: "admin.unban.issued",
		});
		ctx.afterCommit(async () => {
			await postAdminDiscord(
				"In-game unban",
				`${actor.name} (${actor.steamId}) unbanned "${p.targetSteamId}" on ${ctx.server.name}${reason}`
			);
		});
		ctx.touch(p.targetSteamId, "bans");
		ctx.audit({ targetSteamId: p.targetSteamId });
		return { revoked };
	});
}
