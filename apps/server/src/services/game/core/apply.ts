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
import type {
	EventEnvelope,
	EventResult,
	GameEventDef,
} from "@hype/game-contract";
import { catalogue, LIMITS, RETENTION_BY_CLASS } from "@hype/game-contract";

import { runAfterCommit } from "./after-commit";
import type { BatchState } from "./batch-state";
import { resolveActor } from "./event-actor";
import { firstSeen } from "./event-attempts";
import {
	checkChain,
	checkClock,
	checkEnvelope,
	rejected,
} from "./event-checks";
import type { AttemptState } from "./event-ctx";
import { attemptRecord, makeCtx, newAttemptState } from "./event-ctx";
import { handleFailure } from "./event-failure";
import { checkInTransaction, checkLimits } from "./event-limits";
import { payloadHash } from "./event-payload";
import { eventRowFields } from "./event-rows";
import { getEventHandler } from "./registry";
import { answerStored, findStoredRow } from "./stored-answers";
import { runEventTransaction } from "./tx";
import type { ObjectId } from "./types";

/** Process one validated envelope. Never throws for per-event problems. */
export async function applyEvent(
	b: BatchState,
	env: EventEnvelope
): Promise<EventResult> {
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
		await checkClock(b, env, d);
		gapSkipped = await checkChain(b, env);
		const occurredAt = new Date(env.occurredAt * 1000);
		// Retry windows start when the server first saw the event.
		const seenAt =
			env.type === "session.start" || d.referencedPlayers
				? await firstSeen(b, env)
				: b.receivedAt;
		const profile = await resolveActor(b, env, payload, occurredAt, seenAt);
		userId = (profile?.userId as ObjectId | undefined) ?? null;
		const { serverKey, usage } = await checkLimits(
			b,
			env,
			d,
			payload,
			occurredAt,
			seenAt
		);

		// The effect.
		const started = performance.now();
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
		const tx = await runEventTransaction(
			async (session) => {
				const attempt = newAttemptState(b.server, usage);
				state = attempt;
				await GameEventModel.create(
					[
						{
							...row,
							_id: gameEventId,
							appliedAt: b.receivedAt,
							// The parsed payload (unknown keys stripped by the contract schema).
							payload: payload as Record<string, unknown>,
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
				const ctx = makeCtx({
					b,
					def: d,
					env,
					gameEventId,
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
				return result;
			},
			{ deadline: b.deadline }
		);
		const done = state as AttemptState | null;
		b.terminal.add(env.seq);
		if (env.sessionId) {
			b.sessionIds.add(env.sessionId);
		}
		if (done) {
			await runAfterCommit(b, env, done, tx.operationTime, usage);
		}
		return { id: env.id, result: tx.value, status: "applied" };
	} catch (error) {
		return await handleFailure(b, env, error, {
			cls,
			gapSkipped,
			hash,
			maxAttempts: def?.maxAttempts ?? LIMITS.defaultMaxAttempts,
			retention,
			userId,
		});
	}
}
