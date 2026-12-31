// Limits an event is held to besides its own envelope (ARCHITECTURE.md §5.3
// step 5, §5.4, §9.2): referenced players, per-server and per-player rate
// windows and the plausibility hooks. Cheap pre-checks run before the event
// transaction; what must see concurrent events (corroboration, the rate
// counts) runs again inside it.
//
// The rate windows count the minute the event happened in (`occurredAt`),
// not the minute it arrived (#825): after an outage the plugin flushes its
// queued events at once, though they happened at a normal pace. occurredAt can
// not be used to dodge a limit, because an install's events must be in time
// order (`checkClock`, 2 min slack) and at most 2 min in the future: a server
// can only spread events over the time since its last accepted event.
import type { EventEnvelope, GameEventDef } from "@hype/game-contract";

import type { BatchState } from "./batch-state";
import { rejected } from "./event-checks";
import { checkCorroboration, lockServerPresence } from "./presence-admission";
import { checkReferencedPresence } from "./presence-checks";
import { bumpMinuteCount, readMinuteCount } from "./rate-windows";
import { type PlausibilityCtx, plausibilityHooksFor } from "./registry";
import type { ClientSession } from "./types";

/**
 * Referenced players, per-server rate window and plausibility hooks. Returns
 * the key of the per-server window.
 */
export async function checkLimits(
	b: BatchState,
	env: EventEnvelope,
	d: GameEventDef,
	payload: unknown,
	occurredAt: Date,
	seenAt: Date
): Promise<string> {
	const referenced = d.referencedPlayers?.(payload as never) ?? [];
	if (referenced.length > 0) {
		await checkReferencedPresence(
			b.server,
			referenced,
			occurredAt,
			b.receivedAt,
			seenAt,
			(id) => b.batchStarts.has(id)
		);
	}
	// Per-server rate window: pre-check here, counted inside the transaction
	// (so retries never consume it and concurrent groups can not overshoot).
	const serverKey = `s:${String(b.server._id)}:${env.type}`;
	const { perServerPerMinute } = d.limits;
	if (
		perServerPerMinute !== undefined &&
		(await readMinuteCount(serverKey, occurredAt)) >= perServerPerMinute
	) {
		rejected("RATE_LIMITED", "Per-server rate limit");
	}
	const pctx: PlausibilityCtx = {
		install: b.install,
		occurredAt,
		receivedAt: b.receivedAt,
		server: b.server,
		sessionId: env.sessionId,
		steamId: env.steamId,
		type: env.type,
	};
	for (const hook of plausibilityHooksFor(env.type)) {
		// biome-ignore lint/performance/noAwaitInLoops: hooks run in order
		await hook(pctx, payload);
	}
	return serverKey;
}

/**
 * Checks that must see concurrent events (inside the event transaction):
 * corroboration of `session.start` serialised per server (§5.4) and the
 * per-server / per-player rate windows (counted here, so retries never
 * consume them and concurrent groups can not overshoot).
 */
export async function checkInTransaction(
	b: BatchState,
	env: EventEnvelope,
	d: GameEventDef,
	session: ClientSession,
	at: { occurredAt: Date; seenAt: Date; serverKey: string }
): Promise<void> {
	if (env.type === "session.start" && env.steamId) {
		await lockServerPresence(b.server._id, session);
		await checkCorroboration(
			b.server,
			env.steamId,
			at.occurredAt,
			b.receivedAt,
			{ batchPlayers: b.batchPlayers, firstSeenAt: at.seenAt, session }
		);
	}
	const { perPlayerPerMinute, perServerPerMinute } = d.limits;
	if (perServerPerMinute !== undefined) {
		const count = await bumpMinuteCount(at.serverKey, at.occurredAt, {
			keepFrom: b.receivedAt,
			session,
		});
		if (count > perServerPerMinute) {
			rejected("RATE_LIMITED", "Per-server rate limit");
		}
	}
	if (env.steamId && perPlayerPerMinute !== undefined) {
		// Non-official servers get their own per-player budget, so a community
		// token can not burn a player's network-wide limits.
		const key =
			b.server.trust === "official"
				? `p:${env.steamId}:${env.type}`
				: `p:${String(b.server._id)}:${env.steamId}:${env.type}`;
		const count = await bumpMinuteCount(key, at.occurredAt, {
			keepFrom: b.receivedAt,
			session,
		});
		if (count > perPlayerPerMinute) {
			rejected("RATE_LIMITED", "Per-player rate limit");
		}
	}
}
