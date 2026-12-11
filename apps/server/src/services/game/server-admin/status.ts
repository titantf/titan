// server-admin: live server status events (docs/game/SERVER-STATUS.md).
//
// `server.map`, `server.round` and `server.player` are applied to the
// server's live document (`ServerLive`) the moment they arrive;
// `server.heartbeat` is the full reconcile snapshot (every 5 minutes, 60 s on
// older plugins). The live document is a projection, not value: it is
// written after the event transaction commits (never conflicts with the
// A2S poller inside it), each event exactly once (outbox dedupe), and a
// late older event never undoes a newer one (order key: install + seq).
// A lost write is repaired by the next snapshot.
import { GameAlertModel, GameInstallModel, ServerLiveModel } from "@hype/db";
import type { HeartbeatOutbox } from "@hype/game-contract";
import {
	HEARTBEAT_STALE_SECONDS,
	parseEventId,
	serverHeartbeat,
	serverMap,
	serverPlayer,
	serverRound,
} from "@hype/game-contract";
import type { z } from "zod";

import { heartbeatSnapshot, recordHeartbeat } from "../../servers/game";
import { applyLiveChange } from "../../servers/live-state/store";
import type { PluginChange, Stamp } from "../../servers/live-state/types";
import { raiseServerStatSample } from "../../stats/server-stat";
import { touchPresenceBySteamIds } from "../core/presence";
import type { EventCtx } from "../core/registry";
import { registerEvent } from "../core/registry";

type OutboxHealth = NonNullable<z.infer<typeof HeartbeatOutbox>>;

/** Order key of an outbox event: its install and seq, at its occurrence time. */
function stampOf(ctx: EventCtx): Stamp {
	const id = parseEventId(ctx.eventId);
	return {
		at: ctx.occurredAt,
		install: id?.installId ?? ctx.install.installId,
		seq: id?.seq ?? 0,
		source: "plugin",
	};
}

/** Apply a change to the live document once the event has committed. */
function applyAfterCommit(ctx: EventCtx, change: PluginChange): void {
	const stamp = stampOf(ctx);
	const serverId = ctx.server._id;
	ctx.afterCommit(async () => {
		await applyLiveChange(serverId, change, stamp);
	});
}

/**
 * Outbox health of the install (admin game-API page) and an open
 * `outboxDrops` alert while the plugin dead-lettered rows in the last 24 h:
 * events lost on the game server are otherwise only in its local error log.
 */
async function recordOutboxHealth(
	ctx: EventCtx,
	outbox: OutboxHealth
): Promise<void> {
	await GameInstallModel.updateOne(
		{ installId: ctx.install.installId },
		{ $set: { outbox: { ...outbox, at: ctx.occurredAt } } }
	);
	const filter = {
		installId: ctx.install.installId,
		kind: "outboxDrops" as const,
		resolvedAt: null,
		serverId: ctx.server._id,
	};
	if (outbox.deadLetter24h > 0) {
		await GameAlertModel.updateOne(
			filter,
			{
				$set: { data: { ...outbox } },
				$setOnInsert: {
					message: "The game server dropped outbox events (dead letter)",
				},
			},
			{ upsert: true }
		);
	} else {
		await GameAlertModel.updateMany(filter, {
			$set: { resolvedAt: ctx.occurredAt },
		});
	}
}

export function registerServerStatus(): void {
	registerEvent(serverHeartbeat, async (ctx, p) => {
		const { outbox, ...heartbeat } = p;
		const ageSeconds =
			(ctx.receivedAt.getTime() - ctx.occurredAt.getTime()) / 1000;
		if (ageSeconds > HEARTBEAT_STALE_SECONDS) {
			// A replay after an outage: the live document only shows the
			// present, but the count of that time corroborates the outage's
			// session.start backlog (§5.4). A stale outbox report is dropped.
			await raiseServerStatSample(ctx.server._id, heartbeat, ctx.occurredAt);
			return { pingId: null, players: 0, recorded: false };
		}
		if (outbox) {
			await recordOutboxHealth(ctx, outbox);
		}
		const snapshot = heartbeatSnapshot(heartbeat);
		await touchPresenceBySteamIds(
			ctx.server._id,
			snapshot.playerList.map((x) => x.steamId),
			ctx.occurredAt
		);
		const live = await ServerLiveModel.findOne({ serverId: ctx.server._id })
			.select({ _id: 1 })
			.lean();
		const stamp = stampOf(ctx);
		const serverId = ctx.server._id;
		ctx.afterCommit(async () => {
			await recordHeartbeat(serverId, heartbeat, new Date(), stamp);
		});
		return {
			pingId: live ? String(live._id) : null,
			players: snapshot.playerList.length,
			recorded: true,
		};
	});

	registerEvent(serverMap, (ctx, p) => {
		applyAfterCommit(ctx, { kind: "map", ...p });
		return Promise.resolve({});
	});

	registerEvent(serverRound, (ctx, p) => {
		applyAfterCommit(ctx, { kind: "round", ...p });
		return Promise.resolve({});
	});

	registerEvent(serverPlayer, (ctx, p) => {
		applyAfterCommit(ctx, { kind: "player", ...p });
		return Promise.resolve({});
	});
}
