// One attempt to submit one design (#1721). The server saves an attempt once,
// so pressing Submit again after a lost answer, also with a corrected title,
// never makes a second submission: it finds the first one instead.
import {
	type AlreadySubmittedDetails,
	WORKSHOP_ALREADY_SUBMITTED,
} from "@hype/contracts/workshop-attempt";
import type { WorkshopUploadResult } from "@hype/contracts/workshop-designs";

import { ApiError } from "@/lib/api-client";
import type { AttemptKeys } from "@/lib/attempt-keys";

import { type DesignState, designInput } from "./designer-state";

/** The exact body sent: an exact retry gets the first answer back. */
const REQUEST = "request";

export interface Submitted {
	/** An earlier try had gone through: this one only found it. */
	already: boolean;
	id: string;
}

/** The submission an earlier try made, from the server's refusal; else null. */
export function alreadySubmittedId(error: unknown): string | null {
	if (
		!(error instanceof ApiError) ||
		error.code !== WORKSHOP_ALREADY_SUBMITTED
	) {
		return null;
	}
	const details = error.details as Partial<AlreadySubmittedDetails> | undefined;
	return details?.id ?? null;
}

/**
 * What two tries have in common when they are one attempt: the design and the
 * item's name. A sound counts by its content, not by its upload: the same cut
 * is sent up again after a refresh, and gets another id then.
 */
export const attemptPayload = (
	state: DesignState,
	itemName: string,
	sound: Pick<WorkshopUploadResult, "sha256"> | null
): unknown => [designInput(state, sound?.sha256 ?? null), itemName];

const answerLost = (error: unknown) =>
	error instanceof ApiError && error.code === "IDEMPOTENT_REPLAY_UNAVAILABLE";

/**
 * Submits `body` as the attempt `attemptId`. It stays the same until it is
 * known to be saved: a refusal saved nothing, and an earlier try may still
 * have.
 */
export async function sendSubmission(
	keys: AttemptKeys,
	attemptId: string,
	body: Record<string, unknown>,
	post: (body: unknown, idempotencyKey: string) => Promise<{ id: string }>
): Promise<Submitted> {
	const sent = { ...body, attemptId };
	const finish = (id: string, already: boolean): Submitted => {
		keys.done(REQUEST);
		return { already, id };
	};
	const send = async (): Promise<Submitted> => {
		try {
			const { id } = await post(sent, keys.keyFor(REQUEST, sent));
			return finish(id, false);
		} catch (error) {
			keys.settle(REQUEST, error);
			const id = alreadySubmittedId(error);
			if (id) {
				return finish(id, true);
			}
			throw error;
		}
	};
	try {
		return await send();
	} catch (error) {
		if (!answerLost(error)) {
			throw error;
		}
		// Saved, but its answer was not kept: asking again names the submission.
		return await send();
	}
}

const sameBytes = (a: Uint8Array, b: Uint8Array): boolean =>
	a.length === b.length && a.every((byte, i) => byte === b[i]);

/**
 * Remembers the last file sent and what came back for it, so a retry with
 * the same file does not send it again.
 */
export function createLastUpload<T>() {
	let last: { bytes: Uint8Array; scope: string; value: T } | null = null;
	return {
		forget: () => {
			last = null;
		},
		send: async (
			scope: string,
			bytes: Uint8Array,
			upload: () => Promise<T>
		): Promise<T> => {
			if (last && last.scope === scope && sameBytes(last.bytes, bytes)) {
				return last.value;
			}
			const value = await upload();
			last = { bytes, scope, value };
			return value;
		},
	};
}
