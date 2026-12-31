/**
 * The Idempotency-Keys of mutations whose answer never came. The connection
 * drops after a press, the player sees an error and presses again: that is
 * the same attempt, so it goes out with the same key and the API replays the
 * first result instead of acting twice or refusing the second press.
 *
 * For callers that keep no key of their own, and for the keys of a component
 * (`attemptKey`, lib/attempt-keys.ts): a component forgets its key when the
 * player closes it, changes the page or loads the page again, this store does
 * not. A key made any other way is the caller's own and stays as it is. Only
 * for POST and DELETE: a PUT or PATCH says the state it wants, so sending it
 * again is safe and an old answer to it could be out of date.
 *
 * With `storage` (the tab's sessionStorage) a key is written down when its
 * request leaves, so loading the page again during a slow purchase or after a
 * lost answer does not pay twice. The request itself is kept as a hash: two
 * requests with the same hash would share a key, which the API refuses.
 *
 * The same attempt from another window while the first still runs carries the
 * key too: the API says that the first is not finished, and does not act twice.
 * An answer to one of them ends the attempt for both.
 *
 * A key is forgotten when the attempt gets an answer, when another change in
 * the same part of the API succeeds (join, leave, join again is a new join),
 * and after ten minutes. A preview, a view count or a heartbeat is no such
 * change.
 */
import { hash32 } from "./climb-rng";
import { attemptFinished } from "./http-client";
import { isIdempotencyKey, newIdempotencyKey } from "./idempotency";

const KEEP_MS = 10 * 60_000;
const REPEATABLE = new Set(["DELETE", "POST"]);
const QUERY = /[?#].*$/;
const QUIET = /\/(beat|preview|read|seen|typing|view)$/;
const STORED_AS = "unanswered-keys";

interface Unanswered {
	area: string;
	at: number;
	key: string;
}

/** What the store needs of `sessionStorage`. */
export interface KeyStorage {
	getItem: (name: string) => string | null;
	setItem: (name: string, value: string) => void;
}

/**
 * The part of the API a path belongs to: `/api/party` of
 * `/api/party/3/join`. `/api/core` holds unrelated things (the presence
 * heartbeat, ban appeals), so there it is one step longer.
 */
export function apiArea(path: string): string {
	const steps = path.replace(QUERY, "").split("/");
	return steps.slice(0, steps[2] === "core" ? 4 : 3).join("/");
}

export interface UnansweredRequest {
	/** Its `mutationFlightKey`, or null when it can not be compared. */
	flight: string | null;
	/** The key the caller brings; false sends none. */
	key?: string | false;
	method: string;
	path: string;
}

export interface UnansweredKeys {
	/**
	 * A key for one attempt of a component. `context` is what the component
	 * means by the attempt: the cart checkout names no items in its body, so
	 * the same body with another cart is another purchase.
	 */
	attemptKey: (context: string) => string;
	/**
	 * Runs one attempt of a mutation. `send` gets the key to send, or
	 * undefined when the request stays as the caller made it. The success of
	 * such a request still counts as a change.
	 */
	run: <T>(
		request: UnansweredRequest,
		send: (key?: string) => Promise<T>
	) => Promise<T>;
	/** Keys remembered now (tests, diagnostics). */
	size: () => number;
}

const isEntry = (value: unknown): value is [string, Unanswered] => {
	if (!(Array.isArray(value) && typeof value[0] === "string")) {
		return false;
	}
	const entry = value[1] as Partial<Unanswered> | null;
	return (
		typeof entry?.area === "string" &&
		typeof entry.at === "number" &&
		isIdempotencyKey(entry.key)
	);
};

function readEntries(storage: KeyStorage | undefined): [string, Unanswered][] {
	try {
		const kept: unknown = JSON.parse(storage?.getItem(STORED_AS) ?? "[]");
		return Array.isArray(kept) ? kept.filter(isEntry) : [];
	} catch {
		return [];
	}
}

/** What a request is remembered by: 64 bits of hash, never its text. */
const idOf = (request: string) => `${hash32(request)}.${hash32(`.${request}`)}`;

/** One store of unanswered attempts (one per API client). */
export function createUnansweredKeys(
	now: () => number = Date.now,
	storage?: KeyStorage
): UnansweredKeys {
	const unanswered = new Map(readEntries(storage));
	/** Requests of this page that wait for their answer, per key. */
	const pending = new Map<string, number>();
	/** Keys of components: what they stand for and the key they went out as. */
	const attempts = new Map<string, { context: string; sentAs?: string }>();

	const save = () => {
		try {
			storage?.setItem(STORED_AS, JSON.stringify([...unanswered]));
		} catch {
			// Full or blocked: the keys last as long as the page.
		}
	};
	const forgetWhere = (over: (entry: Unanswered) => boolean) => {
		for (const [id, entry] of unanswered) {
			if (over(entry) && !pending.has(entry.key)) {
				unanswered.delete(id);
			}
		}
	};
	const remembered = (id: string): string | undefined => {
		const known = unanswered.get(id);
		return known && now() - known.at < KEEP_MS ? known.key : undefined;
	};
	const wait = (key: string, change: 1 | -1) => {
		const left = (pending.get(key) ?? 0) + change;
		if (left > 0) {
			pending.set(key, left);
		} else {
			pending.delete(key);
		}
	};
	/**
	 * The attempt got its answer: the next press, in any window, is a new one.
	 * Another window that sent the same key goes on with the key it was given.
	 */
	const answered = (id: string, key: string, by?: string | false) => {
		if (unanswered.get(id)?.key === key) {
			unanswered.delete(id);
		}
		for (const [own, attempt] of attempts) {
			if (attempt.sentAs !== key) {
				continue;
			}
			if (own === by || own === key) {
				attempts.delete(own);
			} else {
				attempt.sentAs = undefined;
			}
		}
	};

	return {
		attemptKey(context) {
			const key = newIdempotencyKey();
			attempts.set(key, { context });
			return key;
		},
		async run({ flight, key: own, method, path }, send) {
			const area = apiArea(path);
			const attempt = own ? attempts.get(own) : undefined;
			const changes = own !== false && !QUIET.test(path.replace(QUERY, ""));
			const succeeded = () => {
				if (changes) {
					forgetWhere((entry) => entry.area === area);
				}
			};
			if (
				flight === null ||
				!REPEATABLE.has(method.toUpperCase()) ||
				(own !== undefined && !attempt)
			) {
				const result = await send();
				succeeded();
				save();
				return result;
			}
			const id = idOf(`${flight}\n${attempt?.context ?? ""}`);
			const key =
				attempt?.sentAs ?? remembered(id) ?? (own || newIdempotencyKey());
			if (attempt) {
				attempt.sentAs = key;
			}
			unanswered.set(id, { area, at: now(), key });
			wait(key, 1);
			save();
			try {
				const result = await send(key);
				answered(id, key, own);
				succeeded();
				return result;
			} catch (error) {
				forgetWhere((entry) => now() - entry.at >= KEEP_MS);
				if (attemptFinished(error)) {
					answered(id, key, own);
				}
				throw error;
			} finally {
				wait(key, -1);
				save();
			}
		},
		size: () => unanswered.size,
	};
}
