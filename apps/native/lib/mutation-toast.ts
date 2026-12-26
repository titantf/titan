// Copy of the toast shown when a mutation fails. Platform-free (bun-tested).
import { isTransient } from "./cache";
import { isAlreadyDone } from "./mutations";
import { ApiError, RequestTimeoutError } from "./request";

export interface MutationErrorCopy {
	/** "Try again" only for transient failures (offline, timeout, 5xx). */
	actionLabel?: string;
	/** Also read out to screen readers. */
	announcement: string;
	description?: string;
	label: string;
}

const TRY_AGAIN = "Try again";

function transientCopy(label: string, description: string): MutationErrorCopy {
	return {
		actionLabel: TRY_AGAIN,
		announcement: `${label}. ${description}`,
		description,
		label,
	};
}

/**
 * Optimistic edits are rolled back and nothing is queued when a mutation
 * fails, so the copy never promises the action was kept: the user resends
 * it with "Try again" (same Idempotency-Key, so it cannot apply twice).
 * The copy follows what actually happened: "check your connection" only
 * when no answer came back.
 */
export function mutationErrorCopy(error: unknown): MutationErrorCopy {
	if (isAlreadyDone(error)) {
		const label = "This already went through";
		const description = "It counted once. Pull down to see the result.";
		return { announcement: `${label}. ${description}`, description, label };
	}
	if (error instanceof ApiError) {
		if (error.code === "OUTCOME_UNKNOWN" || error.code === "IN_PROGRESS") {
			return transientCopy(
				"Couldn't confirm this went through",
				"Tap Try again: it is safe and never applies twice."
			);
		}
		if (error.status === 429) {
			const seconds = Math.ceil((error.retryAfterMs ?? 0) / 1000);
			const label = error.message || "Slow down";
			const description =
				seconds > 0
					? `Wait ${seconds} s before trying again.`
					: "Wait a moment before trying again.";
			return { announcement: `${label}. ${description}`, description, label };
		}
		if (error.status >= 500) {
			return transientCopy(
				"titan.tf is having trouble",
				"Tap Try again in a moment; it never applies twice."
			);
		}
	}
	if (error instanceof RequestTimeoutError) {
		return transientCopy(
			"titan.tf took too long to answer",
			"It may have gone through. Tap Try again: it never applies twice."
		);
	}
	if (isTransient(error)) {
		return transientCopy(
			"Could not reach titan.tf",
			"Check your connection, then tap Try again to resend."
		);
	}
	const label =
		error instanceof Error && error.message
			? error.message
			: "Something went wrong";
	return { announcement: label, label };
}
