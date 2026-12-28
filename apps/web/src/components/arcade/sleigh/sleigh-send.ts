/**
 * Sends a finished flight until the server answers: a few tries now, and the
 * ones without an answer stay in this browser for later (./sleigh-unsent).
 * Every try carries the same Idempotency-Key, so a run counts once.
 */

import { SLEIGH_ERRORS, type SleighFinishResult } from "@hype/contracts/sleigh";

import { ApiError, attemptFinished } from "@/lib/api-client";
import { finishRun } from "./sleigh-api";
import { dropUnsent, type UnsentSleigh } from "./sleigh-unsent";

export type Sent =
	| { kind: "saved"; result: SleighFinishResult }
	/** Counted on the server, but its answer is gone. */
	| { kind: "stored" }
	/** Refused for good. */
	| { error: unknown; kind: "refused" }
	/** No answer yet; kept in this browser. */
	| { error: unknown; kind: "waiting" };

/** What the page says about a run the server answered for, or did not. */
export type RunStatus =
	| Extract<Sent, { kind: "saved" | "stored" }>
	/** `kept`: the run waits in this browser and is sent again. */
	| { kept: boolean; kind: "unsaved"; why: string };

/** The status of a run after it was sent; `reason` puts an error into words. */
export const statusOf = (
	sent: Sent,
	reason: (error: unknown) => string
): RunStatus =>
	sent.kind === "saved" || sent.kind === "stored"
		? sent
		: {
				kept: sent.kind === "waiting",
				kind: "unsaved",
				why: reason(sent.error),
			};

/** The pauses before the second and the third try. */
const PAUSES_MS = [2000, 6000];

/** The sends under way, so a page never sends one run twice at a time. */
const underWay = new Map<string, Promise<Sent>>();

export const isSending = (runId: string) => underWay.has(runId);

const pause = (ms: number) =>
	new Promise<void>((resolve) => {
		setTimeout(resolve, ms);
	});

/** What an error says about the run. */
export function sentError(error: unknown): Sent {
	if (error instanceof ApiError) {
		if (
			error.code === SLEIGH_ERRORS.finished ||
			error.code === "IDEMPOTENT_REPLAY_UNAVAILABLE"
		) {
			return { kind: "stored" };
		}
		// Signed out, or signed in as somebody else: the run's own player may
		// still come back to this browser.
		if (error.status === 401 || error.code === SLEIGH_ERRORS.notYours) {
			return { error, kind: "waiting" };
		}
	}
	return { error, kind: attemptFinished(error) ? "refused" : "waiting" };
}

const signedOut = (error: unknown) =>
	error instanceof ApiError && (error.status === 401 || error.status === 403);

async function tryFrom(flight: UnsentSleigh, tries: number): Promise<Sent> {
	try {
		const result = await finishRun(flight.runId, flight.body, flight.key);
		return { kind: "saved", result };
	} catch (error) {
		const sent = sentError(error);
		const wait = PAUSES_MS[tries];
		if (sent.kind !== "waiting" || wait === undefined || signedOut(error)) {
			return sent;
		}
		await pause(wait);
		return tryFrom(flight, tries + 1);
	}
}

export function sendSleigh(flight: UnsentSleigh): Promise<Sent> {
	const running = underWay.get(flight.runId);
	if (running) {
		return running;
	}
	const sending = tryFrom(flight, 0)
		.then((sent) => {
			if (sent.kind !== "waiting") {
				dropUnsent(flight.runId);
			}
			return sent;
		})
		.finally(() => underWay.delete(flight.runId));
	underWay.set(flight.runId, sending);
	return sending;
}
