// server-admin: the in-game staff events of IP bans, `admin.ip.ban` and
// `admin.ip.unban` (#673). Same rules as `admin.ban`: the right, an
// established session, an hourly limit and at most 7 days. An IP ban reaches
// every server, so it needs a staff grant for every server.
import { IpBanModel } from "@hype/db";
import { isAllServers } from "@hype/db/lib/server-scope";
import {
	ADMIN_BANS_PER_ACTOR_PER_HOUR,
	adminIpBan,
	adminIpUnban,
} from "@hype/game-contract";

import { logStaffAction } from "../../admin/logs";
import { registerEvent } from "../core/registry";
import type { ObjectId } from "../core/types";
import { assertActorEstablished } from "./ban-limit";
import { actorOf } from "./bans";
import {
	activeIpBanStages,
	createIpBan,
	hideIps,
	inGameLength,
	publicIp,
} from "./ip-bans";
import { postAdminDiscord } from "./notify";
import { staffRights } from "./roles";
import { givenUpTo, toUnix } from "./util";

const HOUR_MS = 3_600_000;

export function registerIpBanEvents(): void {
	registerEvent(adminIpBan, async (ctx, p, session) => {
		const actor = actorOf(ctx, p.name);
		const rights = await staffRights(
			actor.steamId,
			actor.id,
			ctx.occurredAt,
			ctx.server
		);
		if (!rights.ban) {
			ctx.reject("FORBIDDEN", "The actor has no ban right");
		}
		if (!isAllServers(rights.servers)) {
			ctx.reject(
				"OUTSIDE_STAFF_SCOPE",
				"An IP ban reaches every server; this actor's role is limited to some"
			);
		}
		await assertActorEstablished(ctx, actor);
		const ip = publicIp(p.ip);
		if (!ip) {
			return ctx.reject("BAD_IP", "Only public addresses can be banned");
		}
		// IP bans the actor set on the website do not count.
		const recent = await IpBanModel.countDocuments({
			bannedById: actor.id,
			createdAt: { $gte: new Date(ctx.occurredAt.getTime() - HOUR_MS) },
			source: "game",
		}).session(session);
		if (recent >= ADMIN_BANS_PER_ACTOR_PER_HOUR) {
			ctx.reject("RATE_LIMITED", "Too many IP bans by this actor");
		}
		const { capped, expiresAt, minutes } = inGameLength(
			ctx.occurredAt,
			p.minutes
		);
		const reason = hideIps(p.reason);
		const ipBanId = await createIpBan(
			{
				bannedById: actor.id,
				createdAt: ctx.occurredAt,
				expiresAt,
				ip,
				reason,
				serverId: ctx.server._id,
				source: "game",
			},
			session
		);
		const text = `banned an IP address for ${minutes} minutes (${reason}) [IP ban ${ipBanId}]`;
		await logStaffAction(actor, text, { hostname: ctx.server.name, session });
		ctx.afterCommit(async () => {
			await postAdminDiscord(
				"In-game IP ban",
				`${actor.name} (${actor.steamId}) ${text} on ${ctx.server.name}`
			);
		});
		ctx.audit({ ipBanId, ...(capped ? { requestedMinutes: p.minutes } : {}) });
		return { capped, expiresAt: toUnix(expiresAt), ipBanId };
	});

	registerEvent(adminIpUnban, async (ctx, p, session) => {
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
		const rows = await IpBanModel.aggregate<{
			_id: ObjectId;
			bannedById?: ObjectId;
		}>([
			{ $match: { ...givenUpTo(ctx.occurredAt), ip: p.ip } },
			...activeIpBanStages(ctx.occurredAt),
			{ $project: { bannedById: 1 } },
		]).session(session);
		if (rows.length === 0) {
			ctx.reject("NOT_BANNED", "This address has no active ban");
		}
		const own = rows.filter((r) => String(r.bannedById) === String(actor.id));
		if (own.length === 0) {
			ctx.reject(
				"WEB_UNBAN_REQUIRED",
				"This IP ban was not issued by you; lift it on the website"
			);
		}
		const ids = own.map((r) => r._id);
		await IpBanModel.updateMany(
			{ _id: { $in: ids } },
			{ $set: { revokedAt: ctx.occurredAt, revokedById: actor.id } },
			{ session }
		);
		const why = p.reason ? ` (${hideIps(p.reason)})` : "";
		await logStaffAction(
			actor,
			`lifted IP ban ${ids.map(String).join(", ")}${why}`,
			{ hostname: ctx.server.name, session }
		);
		ctx.audit({ ipBanIds: ids.map(String) });
		return { revoked: ids.length };
	});
}
