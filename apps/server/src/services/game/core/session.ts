// `session.start` / `session.end` (ARCHITECTURE.md §4.5, §5.4). The
// `ensureGamePlayer` and corroboration pre-steps run in the batch processor
// before the transaction; these handlers run inside it.
import {
	ProfileModel,
	ServerConnectModel,
	ServerDisconnectModel,
} from "@hype/db";
import { sessionEnd, sessionStart } from "@hype/game-contract";

import { closePresence, openPresence } from "./presence";
import { registerEvent } from "./registry";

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
