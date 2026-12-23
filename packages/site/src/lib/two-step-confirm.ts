/**
 * Two-step sign-in for refused staff requests (#484). The API answers one with
 * `TWO_STEP_SETUP` while the account has no second step, and with
 * `TWO_STEP_REQUIRED` when it wants a check. The api client asks here, the one
 * dialog (`TwoStepHost` of the website) sets it up or checks it, and the client
 * sends the same request again after a yes. Titan Desktop answers no and opens
 * the website's page for it, so the caller sees the refusal.
 */
import {
	type ConfirmDetails,
	confirmDetailsOf,
	isSetupNeeded,
} from "@hype/contracts/two-step";

/** One open question. */
export interface ConfirmRequest {
	/** What to confirm with; null when nothing is set up yet. */
	details: ConfirmDetails | null;
	/** A new number per question: the dialog starts clean for each. */
	id: number;
	/** The person confirmed, or closed the dialog. */
	settle: (confirmed: boolean) => void;
}

interface Asked extends ConfirmRequest {
	answer: Promise<boolean>;
}

const listeners = new Set<() => void>();
let queue: readonly Asked[] = [];
let lastId = 0;

function update(next: readonly Asked[]) {
	queue = next;
	for (const listener of listeners) {
		listener();
	}
}

/** For `useSyncExternalStore`: runs `listener` when the question changes. */
export function subscribeConfirm(listener: () => void): () => void {
	listeners.add(listener);
	return () => {
		listeners.delete(listener);
		if (listeners.size === 0) {
			// Nobody can answer any more: the waiting requests give up.
			for (const request of queue) {
				request.settle(false);
			}
		}
	};
}

/** The question to show now, or null. */
export const currentConfirm = (): ConfirmRequest | null => queue[0] ?? null;

function newRequest(details: ConfirmDetails | null): Asked {
	let answered: (confirmed: boolean) => void = () => undefined;
	const answer = new Promise<boolean>((resolve) => {
		answered = resolve;
	});
	lastId += 1;
	const id = lastId;
	const settle = (confirmed: boolean) => {
		if (!queue.some((request) => request.id === id)) {
			return;
		}
		update(queue.filter((request) => request.id !== id));
		answered(confirmed);
	};
	return { answer, details, id, settle };
}

/** The setup or a check opens what this error refused. */
export const isTwoStepRefusal = (error: unknown): boolean =>
	isSetupNeeded(error) || confirmDetailsOf(error) !== null;

/**
 * Opens the setup or the check for a refused request; true when it may be
 * sent again, false for every other error. Requests refused together share one
 * question, because one check opens them all. An action that always asks gets
 * its own: its check opens only that action, once.
 */
export function openTwoStep(error: unknown): Promise<boolean> {
	if (listeners.size === 0 || !isTwoStepRefusal(error)) {
		return Promise.resolve(false);
	}
	const details = confirmDetailsOf(error);
	const shared = details?.reason === "always" ? undefined : queue[0];
	if (shared) {
		return shared.answer;
	}
	const asked = newRequest(details);
	update([...queue, asked]);
	return asked.answer;
}

/**
 * A page's own loading never opens the dialog for a session that has not
 * passed yet: its error offers the button (`QueryError`). What the person
 * does, and a page with private data, ask at once.
 */
const asksAtOnce = (error: unknown, changes: boolean): boolean => {
	const reason = confirmDetailsOf(error)?.reason;
	return changes || reason === "critical" || reason === "always";
};

/**
 * Runs a request and, when two-step sign-in refused it, asks and runs it once
 * more. After a first setup an action that asks every time still has its own
 * question. `changes` is false for a page's own loading (GET).
 */
export async function withTwoStep<T>(
	attempt: () => Promise<T>,
	changes: boolean
): Promise<T> {
	try {
		return await attempt();
	} catch (error) {
		if (!(asksAtOnce(error, changes) && (await openTwoStep(error)))) {
			throw error;
		}
		if (!isSetupNeeded(error)) {
			return attempt();
		}
	}
	try {
		return await attempt();
	} catch (error) {
		if (confirmDetailsOf(error) && (await openTwoStep(error))) {
			return attempt();
		}
		throw error;
	}
}
