// server-admin: strikes given in game (`admin.strike`, #221).
//
// The checks are the ones of an in-game ban (./bans.ts `assertMayBan`), but the
// ban itself never goes through `admin.ban`: that event stays capped at 7
// days. The strike is counted in the event transaction, and the ban of the
// strike that reaches the limit is written after the commit on the website's
// ban path (services/admin/strike-ban.ts, retried by a job).
//
// One event is one strike (`incidentKey`), and a player gets at most one
// strike by hand per 10 minutes: a double tap, two staff members for the same
// incident or a stolen server token can not run someone up to the limit.
import { hasRole, highestRole } from "@hype/auth/lib/roles";
import { strikeCountText } from "@hype/contracts/strikes";
import { type mongoose, StrikeModel, UserModel } from "@hype/db";
import {
	ADMIN_BANS_PER_ACTOR_PER_HOUR,
	ADMIN_STRIKE_COOLDOWN_SECONDS,
	adminStrike,
} from "@hype/game-contract";

import { afterStrike, recordStrike } from "../../admin/strikes";
import { type EventCtx, registerEvent, storePayloadAs } from "../core/registry";
import { actorOf, assertMayBan } from "./bans";
import { hideIps, hidePayloadIps } from "./ip-bans";
import { notifyActor, postAdminDiscord } from "./notify";

/** One strike by hand per player in a while, and a few per actor an hour. */
async function assertNotTooMany(
	ctx: EventCtx,
	actorId: mongoose.Types.ObjectId,
	targetId: mongoose.Types.ObjectId
): Promise<void> {
	const at = ctx.occurredAt.getTime();
	const recent = await StrikeModel.exists({
		createdAt: { $gte: new Date(at - ADMIN_STRIKE_COOLDOWN_SECONDS * 1000) },
		givenById: { $ne: null },
		removedAt: null,
		userId: targetId,
	}).session(ctx.session);
	if (recent) {
		ctx.reject(
			"STRIKE_TOO_SOON",
			"This player got a strike less than 10 minutes ago: one incident is one strike"
		);
	}
	const given = await StrikeModel.countDocuments({
		createdAt: { $gte: new Date(at - 3_600_000) },
		givenById: actorId,
		source: "game",
	}).session(ctx.session);
	if (given >= ADMIN_BANS_PER_ACTOR_PER_HOUR) {
		ctx.reject("RATE_LIMITED", "Too many in-game strikes by this actor");
	}
}

export function registerStrikeEvents(): void {
	storePayloadAs(adminStrike, hidePayloadIps);
	registerEvent(adminStrike, async (ctx, payload, session) => {
		const reason = hideIps(payload.reason);
		const steamId = payload.targetSteamId;
		const actor = actorOf(ctx, payload.name);
		const { rights, targetUserId } = await assertMayBan(
			ctx,
			actor,
			steamId,
			session
		);
		const user = targetUserId
			? await UserModel.findById(targetUserId, { name: 1, role: 1 })
					.session(session)
					.lean()
			: null;
		if (!(user && targetUserId)) {
			return ctx.reject(
				"NO_ACCOUNT",
				"This player has no website account to give a strike to"
			);
		}
		if (hasRole(user.role, "root")) {
			ctx.reject("TARGET_IMMUNE", "The owner can not get a strike");
		}
		await assertNotTooMany(ctx, actor.id, targetUserId);

		const strike = await recordStrike(
			{
				giver: actor,
				incidentKey: `game:${ctx.eventId}`,
				reason,
				scope: rights.servers,
				server: { id: String(ctx.server._id), name: ctx.server.name },
				source: "game",
				target: {
					id: String(user._id),
					name: payload.targetName || user.name || steamId,
					role: highestRole(user.role),
					steamId,
				},
			},
			ctx.occurredAt,
			session
		);
		if (!strike) {
			return ctx.reject("STRIKE_TOO_SOON", "This strike is already counted");
		}
		const count = strikeCountText(strike.active, strike.limit);
		const target = payload.targetName
			? `"${steamId}" (${payload.targetName})`
			: `"${steamId}"`;
		await notifyActor({
			actorId: actor.id,
			message: `${target} got a strike in your name on ${ctx.server.name}, ${count}: ${reason}`,
			payload: {
				href: `/admin/users/${String(user._id)}`,
				serverId: String(ctx.server._id),
				strikeId: strike.id,
			},
			session,
			title: "Strike issued in your name",
			type: "admin.strike.issued",
		});
		ctx.afterCommit(async () => {
			await afterStrike({ ...strike, steamId }, ctx.occurredAt);
			await postAdminDiscord(
				"In-game strike",
				`${actor.name} (${actor.steamId}) gave ${target} a strike on ${ctx.server.name}, ${count}: ${reason}`
			);
		});
		ctx.audit({ strikeId: strike.id, targetSteamId: steamId });
		return {
			active: strike.active,
			banned: strike.banned,
			limit: strike.limit,
			strikeId: strike.id,
			waiting: strike.waiting,
		};
	});
}
