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
import { isAllServers, type ScopedServer } from "@hype/db/lib/server-scope";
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
import { gameBanXp, gameUnbanXp } from "../../admin-xp/hooks-bans";
import { requestRenewalStop } from "../../commerce/renewal-stops";
import { getActiveBan } from "../../core/bans";
import { emailBanNotice } from "../../email/triggers";
import { banCleanupNote, closeTradingOnBan } from "../../market/ban-cleanup";
import type { EventCtx } from "../core/registry";
import { registerEvent, storePayloadAs } from "../core/registry";
import { banStaffJoinIp, hideIps, hidePayloadIps } from "./ip-bans";
import { notifyActor, postAdminDiscord } from "./notify";
import { canTarget, staffRights } from "./roles";
import { toUnix } from "./util";

type BansBody = z.infer<typeof BansSection>;

/**
 * Load the `bans` section of a player on `server`: bans for every server and
 * the ones limited to servers that include it (no server: every-server bans only).
 */
export async function loadBans(
	steamId: string,
	now = new Date(),
	server?: ScopedServer
): Promise<BansBody> {
	const ban = await getActiveBan(steamId, now, server ?? "site");
	if (!ban) {
		return { active: null, banned: false };
	}
	return {
		active: {
			banId: ban.id,
			expiresAt: ban.permanent ? null : toUnix(ban.expiresAt),
			permanent: ban.permanent,
			reason: ban.reason,
			servers: ban.servers,
		},
		banned: true,
	};
}

/** The actor of an admin event (the event's player). */
export function actorOf(ctx: EventCtx, name: string) {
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
export async function assertTargetWasHere(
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
export async function assertActorEstablished(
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
export async function mirrorUserBan(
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

type Actor = ReturnType<typeof actorOf>;

/**
 * Who may ban whom: not yourself, only with a ban right here, only a target
 * the actor outranks who was on this server lately, and only from an
 * established session. Returns the actor's rights and the target's account.
 */
export async function assertMayBan(
	ctx: EventCtx,
	actor: Actor,
	targetSteamId: string,
	session: mongoose.ClientSession
) {
	if (targetSteamId === actor.steamId) {
		ctx.reject("SELF", "You cannot ban yourself");
	}
	const [rights, targetUser] = await Promise.all([
		staffRights(actor.steamId, actor.id, ctx.occurredAt, ctx.server),
		UserModel.findOne({ steamId: targetSteamId })
			.select({ _id: 1 })
			.session(session)
			.lean(),
	]);
	if (!rights.ban) {
		ctx.reject("FORBIDDEN", "The actor has no ban right");
	}
	const targetRights = await staffRights(
		targetSteamId,
		targetUser?._id ?? null,
		ctx.occurredAt,
		ctx.server
	);
	if (!canTarget(rights, targetRights)) {
		ctx.reject("TARGET_IMMUNE", "The target is immune to this actor");
	}
	await assertTargetWasHere(ctx, targetSteamId);
	await assertActorEstablished(ctx, actor.id as mongoose.Types.ObjectId);
	return { rights, targetUserId: targetUser?._id };
}

/**
 * The website side of a ban for every server: mirror it on the user, stop
 * card renewals and email the player after the commit. Returns the audit
 * note of what was closed ("" when the SteamID has no website account).
 */
async function applySiteBan(
	ctx: EventCtx,
	banId: mongoose.Types.ObjectId,
	targetSteamId: string,
	ban: { expiresAt: Date; reason: string },
	session: mongoose.ClientSession
): Promise<string> {
	const { note, userId } = await mirrorUserBan(
		targetSteamId,
		ban,
		ctx.occurredAt,
		session
	);
	if (userId) {
		await requestRenewalStop({ banId, userId }, session);
		// After the event transaction commits (a retried attempt queues nothing).
		ctx.afterCommit(() =>
			emailBanNotice({
				banId,
				expiresAt: ban.expiresAt,
				reason: ban.reason,
				userId,
			})
		);
	}
	return note;
}

/**
 * Revoke the actor's own active bans of the target (a forged staff session can
 * not lift someone else's, or a website, ban network-wide). `siteBanStays`:
 * the website ban (the user mirror) follows the bans for every server only, so
 * one that is left keeps it, and lifting a ban limited to some servers never
 * clears it.
 */
async function liftOwnBans(
	ctx: EventCtx,
	targetSteamId: string,
	actorId: Actor["id"],
	session: mongoose.ClientSession
) {
	const active = activeBanFilter(targetSteamId, ctx.occurredAt, "any");
	const own = await BanModel.find({ ...active, bannedById: actorId })
		.select({ createdAt: 1, servers: 1 })
		.session(session)
		.lean();
	const res = await BanModel.updateMany(
		{ _id: { $in: own.map((b) => b._id) }, revokedAt: { $exists: false } },
		{ $set: { revokedAt: ctx.occurredAt } },
		{ session }
	);
	const others = await BanModel.exists(active).session(session);
	const siteBanLeft = await BanModel.exists(
		activeBanFilter(targetSteamId, ctx.occurredAt)
	).session(session);
	const liftedSiteBan = own.some((b) => isAllServers(b.servers));
	return {
		liftedSiteBan,
		own,
		ownCount: own.length,
		revoked: res.modifiedCount,
		siteBanStays: Boolean(siteBanLeft || (others && !liftedSiteBan)),
	};
}

/** Clear the website ban mirrored on the user; true when one was cleared. */
async function clearUserBan(
	targetSteamId: string,
	session: mongoose.ClientSession
): Promise<boolean> {
	const user = await UserModel.findOneAndUpdate(
		{ banned: true, steamId: targetSteamId },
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
	return Boolean(user);
}

/** Staff log, the actor's notice and the admin Discord post of an in-game unban. */
async function announceUnban(
	ctx: EventCtx,
	actor: Actor,
	targetSteamId: string,
	reason: string,
	session: mongoose.ClientSession
): Promise<void> {
	await logStaffAction(actor, `unbanned "${targetSteamId}"${reason}`, {
		hostname: ctx.server.name,
		session,
	});
	await notifyActor({
		actorId: actor.id,
		message: `"${targetSteamId}" was unbanned in your name on ${ctx.server.name}${reason}`,
		payload: { href: "/admin", serverId: String(ctx.server._id) },
		session,
		title: "Unban issued in your name",
		type: "admin.unban.issued",
	});
	ctx.afterCommit(async () => {
		await postAdminDiscord(
			"In-game unban",
			`${actor.name} (${actor.steamId}) unbanned "${targetSteamId}" on ${ctx.server.name}${reason}`
		);
	});
}

export function registerBanEvents(): void {
	// The game events view keeps these 400 days: no address in a reason.
	storePayloadAs(adminBan, hidePayloadIps);
	storePayloadAs(adminUnban, hidePayloadIps);
	registerEvent(adminBan, async (ctx, payload, session) => {
		const p = { ...payload, reason: hideIps(payload.reason) };
		const actor = actorOf(ctx, p.name);
		const { rights, targetUserId } = await assertMayBan(
			ctx,
			actor,
			p.targetSteamId,
			session
		);

		// Staff limited to some servers ban on those servers only: the ban takes
		// the scope of their grant and never reaches the website (no user
		// mirror, sign-out, trading closure, renewal stop or email).
		const scoped = !isAllServers(rights.servers);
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
					servers: scoped ? rights.servers : undefined,
					steamId: p.targetSteamId,
					userId: targetUserId,
				},
			],
			{ session }
		);
		if (!ban) {
			return ctx.retry("BAN_NOT_CREATED");
		}
		const closed = scoped
			? ""
			: await applySiteBan(
					ctx,
					ban._id,
					p.targetSteamId,
					{ expiresAt, reason: p.reason },
					session
				);

		const ipNote = await banStaffJoinIp(
			ctx,
			p,
			{ banId: ban._id, bannedById: actor.id, expiresAt },
			scoped
		);
		const target = p.targetName
			? `"${p.targetSteamId}" (${p.targetName})`
			: `"${p.targetSteamId}"`;
		const via = `${p.source === "sbpp" ? " [SourceBans]" : ""}${ipNote}`;
		const where = scoped ? " on the servers of their grant only" : "";
		await logStaffAction(
			actor,
			`banned ${target}${where} ${lengthText(minutes)} (${p.reason})${via}${closed}`,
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
		gameBanXp(ctx, {
			actorId: actor.id,
			banId: String(ban._id),
			label: target,
			target: { steamId: p.targetSteamId, userId: targetUserId },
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
		const rights = await staffRights(
			actor.steamId,
			actor.id,
			ctx.occurredAt,
			ctx.server
		);
		if (!rights.unban) {
			ctx.reject("FORBIDDEN", "The actor has no unban right");
		}
		const lifted = await liftOwnBans(ctx, p.targetSteamId, actor.id, session);
		gameUnbanXp(ctx, actor.id, lifted.own);
		if (lifted.siteBanStays) {
			if (lifted.revoked === 0) {
				ctx.reject(
					"WEB_UNBAN_REQUIRED",
					"This ban was issued by someone else; lift it on the website"
				);
			}
			ctx.touch(p.targetSteamId, "bans");
			return { revoked: lifted.revoked };
		}
		// Reached with a lifted ban for every server, or with no Ban row at all
		// (a ban that only exists on the user document). Staff limited to some
		// servers never clear such a website ban.
		if (lifted.ownCount === 0 && !isAllServers(rights.servers)) {
			ctx.reject(
				"WEB_UNBAN_REQUIRED",
				"This ban was not issued by you; lift it on the website"
			);
		}
		const cleared =
			(lifted.liftedSiteBan || lifted.ownCount === 0) &&
			(await clearUserBan(p.targetSteamId, session));
		const revoked = lifted.revoked + (cleared && lifted.revoked === 0 ? 1 : 0);
		if (revoked === 0) {
			ctx.reject("NOT_BANNED", "The player has no active ban");
		}
		const reason = p.reason ? ` (${hideIps(p.reason)})` : "";
		await announceUnban(ctx, actor, p.targetSteamId, reason, session);
		ctx.touch(p.targetSteamId, "bans");
		ctx.audit({ targetSteamId: p.targetSteamId });
		return { revoked };
	});
}
