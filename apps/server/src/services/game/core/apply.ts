// Per-event processing (ARCHITECTURE.md §5.3 step 5): registry lookup,
// capability, payload, clock, chain, presence, rate limits, budgets and
// plausibility checks outside any transaction, then the effect in the event
// transaction with the `GameEvent` row inserted FIRST (its unique
// `(installId, seq)` index makes concurrent duplicates collide), then the
// after-commit work (revs, budgets, server rate windows, afterCommit hooks).
//
// The steps live in their own modules: stored answers (stored-answers.ts),
// row writes (event-rows.ts), checks (event-checks.ts, event-actor.ts,
// event-limits.ts), the handler context (event-ctx.ts), after-commit work
// (after-commit.ts) and failures (event-failure.ts).
import { GameEventModel, mongoose } from "@hype/db";
import {
	catalogue,
	type EventEnvelope,
	type EventResult,
	type GameEventDef,
	LIMITS,
	RETENTION_BY_CLASS,
} from "@hype/game-contract";

import { runAfterCommit } from "./after-commit";
import type { BatchState } from "./batch-state";
import type { EventParts } from "./batch-times";
import { currentUsage } from "./budgets";
import { readEarly } from "./early-reads";
import { resolveActor } from "./event-actor";
import { firstSeen } from "./event-attempts";
import {
	checkChain,
	checkClock,
	checkEnvelope,
	rejected,
} from "./event-checks";
import {
	type AttemptState,
	attemptRecord,
	makeCtx,
	newAttemptState,
} from "./event-ctx";
import { handleFailure } from "./event-failure";
import { checkInTransaction, checkLimits } from "./event-limits";
import { payloadHash } from "./event-payload";
import { eventRowFields } from "./event-rows";
import { getEventHandler, storedPayload } from "./registry";
import { answerStored, findStoredRow } from "./stored-answers";
import { runEventTransaction } from "./tx";
import type { ObjectId } from "./types";

/** Process one validated envelope. Never throws for per-event problems. */
export async function applyEvent(
	b: BatchState,
	env: EventEnvelope,
	parts?: EventParts
): Promise<EventResult> {
	const began = performance.now();
	const hash = payloadHash(env);
	// A seq already processed in this batch (a duplicate inside the body) is
	// read back like before; everything else comes from the batch preload.
	const existing =
		b.stored && !b.terminal.has(env.seq)
			? b.stored.get(env.seq)
			: await findStoredRow(b.install.installId, env.seq);
	if (existing) {
		return answerStored(b, env, existing, hash);
	}
	const reg = getEventHandler(env.type);
	const def = reg?.def ?? catalogue.events.get(env.type) ?? null;
	const retention = def?.retention ?? RETENTION_BY_CLASS.debug;
	const cls = def?.class ?? "unknown";
	let userId: ObjectId | null = null;
	let gapSkipped = false;
	try {
		if (!(reg && def)) {
			rejected("UNKNOWN_TYPE", `Unknown event type ${env.type}`);
		}
		const d = def as GameEventDef;
		const payload = checkEnvelope(b, env, d);
		// The budget use of this hour is read next to the clock's reads: neither
		// needs the other's answer (#1459).
		const [usage] = await Promise.all([
			currentUsage(b.server._id, b.receivedAt),
			checkClock(b, env, d),
		]);
		gapSkipped = await checkChain(b, env);
		const occurredAt = new Date(env.occurredAt * 1000);
		// Retry windows start when the server first saw the event.
		const seenAt =
			env.type === "session.start" || d.referencedPlayers
				? await firstSeen(b, env)
				: b.receivedAt;
		const profile = await resolveActor(b, env, payload, occurredAt, seenAt);
		userId = (profile?.userId as ObjectId | undefined) ?? null;
		const [serverKey, early] = await Promise.all([
			checkLimits(b, env, d, payload, occurredAt, seenAt),
			readEarly(env.type, payload, {
				profile,
				receivedAt: b.receivedAt,
				server: b.server,
				steamId: env.steamId,
				userId,
			}),
		]);

		// The effect.
		const started = performance.now();
		parts?.add("checks", began);
		const gameEventId = new mongoose.Types.ObjectId();
		const row = eventRowFields(b, env, {
			class: d.class,
			gapSkipped,
			hash,
			occurredAt,
			retention,
			userId,
		});
		let state: AttemptState | null = null;
		let written = started;
		const tx = await runEventTransaction(
			async (session) => {
				const attempt = newAttemptState(b.server, usage);
				state = attempt;
				const opened = performance.now();
				parts?.run();
				await GameEventModel.create(
					[
						{
							...row,
							_id: gameEventId,
							appliedAt: b.receivedAt,
							// The parsed payload (unknown keys stripped by the contract
							// schema), trimmed by the type's `storedPayload`.
							payload: storedPayload(
								env.type,
								payload as Record<string, unknown>
							),
							status: "applied",
						},
					],
					{ session }
				);
				await checkInTransaction(b, env, d, session, {
					occurredAt,
					seenAt,
					serverKey,
				});
				parts?.add("store", opened);
				const ctx = makeCtx({
					b,
					def: d,
					early,
					env,
					gameEventId,
					parts,
					profile,
					session,
					state: attempt,
					usage,
				});
				const raw = await (reg as NonNullable<typeof reg>).handler(
					ctx,
					payload,
					session
				);
				const checked = d.result.safeParse(raw ?? {});
				if (!checked.success) {
					b.log(
						`[game] ${env.type}: handler result does not match the contract`,
						checked.error
					);
					rejected(
						"INVALID_RESULT",
						"Handler result does not match the contract"
					);
				}
				const result = checked.data as unknown;
				await GameEventModel.updateOne(
					{ _id: gameEventId },
					{ $set: attemptRecord(attempt, result, started) },
					{ session }
				);
				written = performance.now();
				return result;
			},
			{ deadline: b.deadline }
		);
		const committed = performance.now();
		parts?.add("commit", written);
		const done = state as AttemptState | null;
		b.terminal.add(env.seq);
		if (env.sessionId) {
			b.sessionIds.add(env.sessionId);
		}
		if (done) {
			await runAfterCommit(b, env, done, tx.operationTime, usage);
			parts?.add("after", committed);
		}
		return { id: env.id, result: tx.value, status: "applied" };
	} catch (error) {
		return await handleFailure(b, env, error, {
			cls,
			gapSkipped,
			hash,
			immediate: (def?.maxLatencyMs ?? null) !== null,
			maxAttempts: def?.maxAttempts ?? LIMITS.defaultMaxAttempts,
			retention,
			userId,
		});
	}
}
