// Limits an event is held to besides its own envelope (ARCHITECTURE.md §5.3
// step 5, §5.4, §9.2): referenced players, per-server and per-player rate
// windows, the hourly value budgets and the plausibility hooks. Cheap
// pre-checks run before the event transaction; what must see concurrent
// events (corroboration, the rate counts) runs again inside it.
import type { EventEnvelope, GameEventDef } from "@hype/game-contract";

import type { BatchState } from "./batch-state";
import { assertBudget, currentUsage, VALUE_CLASSES } from "./budgets";
import { rejected } from "./event-checks";
import { checkCorroboration, lockServerPresence } from "./presence-admission";
import { checkReferencedPresence } from "./presence-checks";
import { bumpMinuteCount, readMinuteCount } from "./rate-windows";
import type { PlausibilityCtx } from "./registry";
import { plausibilityHooksFor } from "./registry";
import type { ClientSession } from "./types";

/** Referenced players, per-server rate window, budgets and plausibility hooks. */
export async function checkLimits(
	b: BatchState,
	env: EventEnvelope,
	d: GameEventDef,
	payload: unknown,
	occurredAt: Date,
	seenAt: Date
) {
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
	if (
		d.limits.perServerPerMinute !== undefined &&
		(await readMinuteCount(serverKey, b.receivedAt)) >=
			d.limits.perServerPerMinute
	) {
		rejected("RATE_LIMITED", "Per-server rate limit");
	}
	// Budgets: a value-moving class first checks the hour is not used up.
	const usage = await currentUsage(b.server._id, b.receivedAt);
	if (VALUE_CLASSES.has(d.class)) {
		await assertBudget(b.server, usage, b.receivedAt);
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
	return { serverKey, usage };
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
	if (
		perServerPerMinute !== undefined &&
		(await bumpMinuteCount(at.serverKey, b.receivedAt, { session })) >
			perServerPerMinute
	) {
		rejected("RATE_LIMITED", "Per-server rate limit");
	}
	if (env.steamId && perPlayerPerMinute !== undefined) {
		// Non-official servers get their own per-player budget, so a community
		// token can not burn a player's network-wide limits.
		const key =
			b.server.trust === "official"
				? `p:${env.steamId}:${env.type}`
				: `p:${String(b.server._id)}:${env.steamId}:${env.type}`;
		if (
			(await bumpMinuteCount(key, b.receivedAt, { session })) >
			perPlayerPerMinute
		) {
			rejected("RATE_LIMITED", "Per-player rate limit");
		}
	}
}
