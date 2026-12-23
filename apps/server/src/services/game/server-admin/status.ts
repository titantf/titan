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
import {
	GameAlertModel,
	GameInstallModel,
	GameServerModel,
	ServerLiveModel,
} from "@hype/db";
import {
	HEARTBEAT_STALE_SECONDS,
	type HeartbeatOutbox,
	parseEventId,
	serverChanging,
	serverHeartbeat,
	serverMap,
	serverPlayer,
	serverRound,
} from "@hype/game-contract";
import type { z } from "zod";

import { cleanServerName } from "../../chat/format";
import { type MapChangeServer, recordMapChange } from "../../chat/map-changes";
import { announceMapChanging, announceMapStarted } from "../../chat/map-lines";
import { CONNECT_TARGET_RE, connectTarget } from "../../servers/format";
import { heartbeatSnapshot, recordHeartbeat } from "../../servers/game";
import { awayMs } from "../../servers/live-state/state";
import { applyLiveChange } from "../../servers/live-state/store";
import type {
	LiveState,
	PluginChange,
	Stamp,
} from "../../servers/live-state/types";
import { LISTED_SERVERS } from "../../servers/servers-live";
import { raiseServerStatSample } from "../../stats/server-stat";
import { touchPresenceBySteamIds } from "../core/presence";
import { type EventCtx, registerEvent } from "../core/registry";

type OutboxHealth = NonNullable<z.infer<typeof HeartbeatOutbox>>;

/** A map start reported later than this is not announced in Global (an outbox replay). */
const MAP_LINE_STALE_MS = 3 * 60_000;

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

/**
 * The server as Global's "<server> changed map to <map>" line names and links
 * it, or null when the start is not news there: a replay after an outage, or
 * a dev or suspended server. The name is the registry's display name; an
 * alias that is only a connect target (or none) gives way to the hostname.
 */
function mapLineServer(
	ctx: EventCtx,
	hostname: string
): MapChangeServer | null {
	const { server } = ctx;
	const late = ctx.receivedAt.getTime() - ctx.occurredAt.getTime();
	if (late > MAP_LINE_STALE_MS || server.trust === "dev" || server.suspended) {
		return null;
	}
	const named = !CONNECT_TARGET_RE.test(server.name);
	return {
		connect: connectTarget({ address: server.address, alias: server.name }),
		name: named ? server.name : cleanServerName(hostname) || server.name,
	};
}

/** `server` when it is on the public list, else null. */
const ifListed = async (
	ctx: EventCtx,
	server: MapChangeServer | null
): Promise<MapChangeServer | null> =>
	server &&
	(await GameServerModel.exists({ _id: ctx.server._id, ...LISTED_SERVERS }))
		? server
		: null;

/**
 * Store the map start (Global's line only for a server on the public list)
 * and tell the other servers' chat (#1513). Runs after the live document took
 * the start, which knows how long the server was away before it.
 */
async function recordMapStart(
	ctx: EventCtx,
	start: Parameters<typeof recordMapChange>[0]
): Promise<void> {
	const server = await ifListed(ctx, start.server ?? null);
	const previousMap = await recordMapChange({ ...start, server });
	const live = await ServerLiveModel.findOne({ serverId: ctx.server._id })
		.select({ downSince: 1, online: 1, since: 1 })
		.lean<Pick<LiveState, "downSince" | "online" | "since"> | null>();
	await announceMapStarted({
		at: start.at,
		awayMs: live ? awayMs(live, new Date()) : 0,
		channel: start.channel,
		map: start.map,
		previousMap,
		serverName: server?.name ?? null,
	});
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

	registerEvent(serverChanging, (ctx, p) => {
		const named = mapLineServer(ctx, "");
		ctx.afterCommit(async () => {
			const server = await ifListed(ctx, named);
			await announceMapChanging({
				at: ctx.occurredAt,
				channel: ctx.server.address,
				humans: p.humans,
				lateMs: ctx.receivedAt.getTime() - ctx.occurredAt.getTime(),
				map: p.map,
				serverName: server?.name ?? null,
			});
		});
		return Promise.resolve({});
	});

	registerEvent(serverMap, (ctx, p) => {
		applyAfterCommit(ctx, { kind: "map", ...p });
		// The server's chat shows the map start as a marker (#802), Global a
		// real change as a line with a Connect link (#1119), the other servers
		// as "is now on" (#1513).
		const start = {
			at: ctx.occurredAt,
			channel: ctx.server.address,
			eventId: ctx.eventId,
			map: p.map,
			server: mapLineServer(ctx, p.hostname),
		};
		ctx.afterCommit(() => recordMapStart(ctx, start));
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
