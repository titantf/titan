import { attemptFinished, newIdempotencyKey } from "@/lib/api-client";

/** What was sent last and the key of that attempt, kept with its draft. */
export interface KeptAttempt {
	key: string;
	payload: string;
}

/**
 * The attempt that sends `payload`. A form that keeps it with its draft
 * (`useKeptDraft`) sends the same thing with the same key, also after a lost
 * answer and a refresh, so nothing is made or paid twice. Something else is a
 * new attempt.
 */
export function attemptFor(
	kept: KeptAttempt | null,
	payload: unknown,
	newKey: () => string = newIdempotencyKey
): KeptAttempt {
	const text = JSON.stringify(payload);
	return kept?.payload === text ? kept : { key: newKey(), payload: text };
}

const isAttempt = (value: unknown): value is KeptAttempt =>
	typeof value === "object" &&
	value !== null &&
	"key" in value &&
	typeof value.key === "string" &&
	"payload" in value &&
	typeof value.payload === "string";

/**
 * Sends a form with the key of its attempt, kept in this tab's session storage
 * under `storageKey`: the same thing sent again after a lost answer has the
 * same key, also after a refresh. Without a key or storage it lasts as long as
 * the page. An answer, or a refusal the same key cannot get past, ends the
 * attempt.
 */
export function createKeptAttempt(
	storageKey: string | null,
	newKey: () => string = newIdempotencyKey,
	storage: () => Pick<Storage, "getItem" | "removeItem" | "setItem"> = () =>
		sessionStorage
) {
	let shown: KeptAttempt | null = null;
	const read = (): KeptAttempt | null => {
		if (shown || storageKey === null) {
			return shown;
		}
		try {
			const saved = JSON.parse(storage().getItem(storageKey) ?? "null");
			return isAttempt(saved) ? saved : null;
		} catch {
			return null;
		}
	};
	const write = (next: KeptAttempt | null) => {
		shown = next;
		if (storageKey === null) {
			return;
		}
		try {
			if (next) {
				storage().setItem(storageKey, JSON.stringify(next));
			} else {
				storage().removeItem(storageKey);
			}
		} catch {
			// Storage full or blocked: the attempt lasts as long as the page.
		}
	};
	return {
		async send<T>(
			payload: unknown,
			request: (init: { idempotencyKey: string }) => Promise<T>
		): Promise<T> {
			const attempt = attemptFor(read(), payload, newKey);
			write(attempt);
			try {
				const answer = await request({ idempotencyKey: attempt.key });
				write(null);
				return answer;
			} catch (error) {
				if (attemptFinished(error)) {
					write(null);
				}
				throw error;
			}
		},
	};
}
