// `session.start` / `session.end` (ARCHITECTURE.md §4.5, §5.4). The
// `ensureGamePlayer` and corroboration pre-steps run in the batch processor
// before the transaction; these handlers run inside it.
import {
	GamePlayerSocialModel,
	ProfileModel,
	ServerConnectModel,
	ServerDisconnectModel,
} from "@hype/db";
import { sessionEnd, sessionStart } from "@hype/game-contract";

import { closePresence, openPresence } from "./presence";
import { registerEvent } from "./registry";
import type { ClientSession } from "./types";

/**
 * The name a player joins with is their Steam name; legacy titan wrote it on
 * every connect (`titan/query.sp:55`). An in-game `!name` lasts one visit, so
 * its `players.name` must not stay on the site after a rejoin. Same rule as
 * `players.name`: the newest by occurredAt wins, so a replay never goes back.
 */
async function syncJoinName(
	steamId: string,
	name: string,
	occurredAt: Date,
	session: ClientSession
): Promise<boolean> {
	const clean = name.trim();
	if (!clean) {
		return false;
	}
	const social = await GamePlayerSocialModel.findOne(
		{ steamId },
		{ nameUpdatedAt: 1 },
		{ session }
	).lean<{ nameUpdatedAt?: Date | null }>();
	if (
		social?.nameUpdatedAt &&
		social.nameUpdatedAt.getTime() > occurredAt.getTime()
	) {
		return false;
	}
	const res = await ProfileModel.updateOne(
		{ name: { $ne: clean }, steamId },
		{ $set: { name: clean } },
		{ session }
	);
	await GamePlayerSocialModel.updateOne(
		{ steamId },
		{ $set: { nameUpdatedAt: occurredAt } },
		{ session }
	);
	return res.modifiedCount === 1;
}

export function registerSessions(): void {
	registerEvent(sessionStart, async (ctx, payload, session) => {
		const steamId = ctx.steamId as string;
		if (payload.sessionId !== ctx.eventId || ctx.sessionId !== ctx.eventId) {
			ctx.reject(
				"INVALID_PAYLOAD",
				"session.start: sessionId must be the event's own id"
			);
		}
		const { userId } = ctx;
		if (!userId) {
			return ctx.reject("PROFILE_NOT_FOUND");
		}
		const open = await openPresence(
			{
				install: ctx.install,
				map: payload.map,
				name: payload.name,
				occurredAt: ctx.occurredAt,
				server: ctx.server,
				sessionId: payload.sessionId,
				steamId,
				userId,
			},
			session,
			ctx.receivedAt
		);
		await ServerConnectModel.create(
			[
				{
					createdAt: ctx.occurredAt,
					ip: ctx.server.address,
					map: payload.map,
					server: ctx.server.name,
					serverId: ctx.server._id,
					steamId,
					userId: ctx.userId,
				},
			],
			{ session }
		);
		// A replayed start that a newer session already superseded must not
		// overwrite the player's current status.
		if (!open) {
			return { userId: String(ctx.userId) };
		}
		await ProfileModel.updateOne(
			{ steamId },
			{
				$set: {
					lastPlayedAt: ctx.occurredAt,
					serverIp: ctx.server.address,
					status: ctx.server.name,
				},
			},
			{ session }
		);
		if (await syncJoinName(steamId, payload.name, ctx.occurredAt, session)) {
			ctx.touch(steamId, "profile");
		}
		return { userId: String(ctx.userId) };
	});

	registerEvent(sessionEnd, async (ctx, payload, session) => {
		const steamId = ctx.steamId as string;
		if (payload.sessionId !== ctx.sessionId) {
			ctx.reject(
				"INVALID_PAYLOAD",
				"session.end: sessionId must be the envelope's session"
			);
		}
		await closePresence(
			ctx.install,
			payload.sessionId,
			ctx.occurredAt,
			session
		);
		await ServerDisconnectModel.create(
			[
				{
					createdAt: ctx.occurredAt,
					hostname: ctx.server.name,
					ip: ctx.server.address,
					map: payload.map,
					name: ctx.profile?.name ?? "",
					reason: payload.reason,
					server: ctx.server.name,
					serverId: ctx.server._id,
					sessionTime: payload.sessionSeconds,
					steamId,
					userId: ctx.userId ?? undefined,
				},
			],
			{ session }
		);
		await ProfileModel.updateOne(
			{ serverIp: ctx.server.address, steamId },
			{ $set: { lastPlayedAt: ctx.occurredAt, serverIp: "", status: "" } },
			{ session }
		);
		return {};
	});
}
