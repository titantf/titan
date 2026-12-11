// Content's side of the enqueue contract. Feature code (receipts, gifts,
// trades, bans, tickets, the recap job) calls `queueEmail`; the pipeline
// (core, ../index.ts) plugs its `enqueueEmail` in once with
// `registerEmailEnqueue(enqueueEmail)`. Until it does, every call is a logged
// no-op, so features never depend on mail and never fail because of it.
import { logEvent } from "../../lib/request-log";
import type { EnqueueEmailInput, EnqueueEmailResult } from "./types";

export type EnqueueEmail = (
	input: EnqueueEmailInput
) => Promise<EnqueueEmailResult>;

let enqueueImpl: EnqueueEmail | null = null;

/** Core registers its enqueue function here (null unregisters, for tests). */
export function registerEmailEnqueue(fn: EnqueueEmail | null): void {
	enqueueImpl = fn;
}

export const emailEnqueueRegistered = (): boolean => enqueueImpl !== null;

/**
 * Enqueue one email. Never throws: a missing pipeline or an enqueue error is
 * logged and answered with null. Call it after the feature's transaction
 * committed (the outbox write is its own).
 */
export async function queueEmail(
	input: EnqueueEmailInput
): Promise<EnqueueEmailResult | null> {
	if (!enqueueImpl) {
		logEvent("info", {
			action: "email.enqueue_unwired",
			email: { kind: input.kind },
		});
		return null;
	}
	try {
		return await enqueueImpl(input);
	} catch (error) {
		logEvent(
			"warn",
			{ action: "email.enqueue_failed", email: { kind: input.kind } },
			error
		);
		return null;
	}
}

/** Fire and forget: for request paths that must not wait on the outbox. */
export function queueEmailSoon(input: EnqueueEmailInput): void {
	queueEmail(input).catch(() => undefined);
}
