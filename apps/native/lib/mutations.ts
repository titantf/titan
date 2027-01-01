// Mutation plumbing shared by `useApiMutation` and the offline replay.
// Platform-free (bun-tested): no react-native / Expo imports.
//
// Every API mutation is keyed `["api-mutation", scope?]` and its variables are
// an `ApiAttempt`: the resolved request, its Idempotency-Key and the account
// that made it. That makes a mutation paused offline and persisted to
// AsyncStorage replayable after a restart (the defaults below supply the
// `mutationFn` a dehydrated mutation lacks), safely (same key → the server
// replays instead of acting twice) and only for the same account.
import type {
	DehydratedState,
	Mutation,
	MutationKey,
	QueryClient,
} from "@tanstack/react-query";

import {
	ApiError,
	attemptFinished,
	type HttpMethod,
	isUnauthorized,
	outcomeUncertain,
} from "./request";

/** Resolved HTTP request of one mutation. */
export interface ApiRequest {
	body?: unknown;
	method: HttpMethod;
	path: string;
}

/** One logical attempt: what every retry, resume and "Try again" reuses. */
export interface ApiAttempt<V = unknown> {
	/** Idempotency-Key shared by every try of this attempt. */
	key: string;
	/** Restored too long after it was made: not sent any more. */
	late?: boolean;
	/** Restored, and it may have reached the server before the app closed. */
	maybeSent?: boolean;
	/** Must count once: see `useApiMutation`'s `once`. */
	once?: boolean;
	req: ApiRequest;
	/** Signed-in account when the action was made (null: signed out). */
	userId: string | null;
	vars: V;
}

export const API_MUTATION_KEY = ["api-mutation"] as const;

/** Mutation key; mutations with the same `scope` run one at a time, in order. */
export function apiMutationKey(scope?: string): MutationKey {
	return scope ? [...API_MUTATION_KEY, scope] : [...API_MUTATION_KEY];
}

/**
 * True when no other mutation of `scope` is still pending (queued or in
 * flight) besides the one settling now: only that last one should write its
 * response into the cache or refetch, or it would overwrite the optimistic
 * edits of the requests still queued behind it.
 */
export function isLastInScope(client: QueryClient, scope?: string): boolean {
	if (!scope) {
		return true;
	}
	return client.isMutating({ mutationKey: apiMutationKey(scope) }) <= 1;
}

/**
 * The server keeps an Idempotency-Key for 24 h; after that it would act again.
 * An action that waited longer for a connection is not sent either.
 */
const KEY_LIFE_MS = 23 * 60 * 60 * 1000;
/** How long a failed `once` action is repeated instead of made anew. */
export const REPEAT_WINDOW_MS = 15 * 60 * 1000;

/** The action counted, but the server no longer has its answer. */
export const isAlreadyDone = (error: unknown): boolean =>
	error instanceof ApiError && error.code === "IDEMPOTENT_REPLAY_UNAVAILABLE";

/**
 * The newest `once` attempt of this account on `path`, when nobody knows yet
 * whether it counted: queued, under way, or failed without an answer. The
 * same action pressed again must be this attempt, not a second one (#2470).
 */
export function findUnconfirmed(
	client: QueryClient,
	path: string,
	userId: string | null,
	now = Date.now()
): ApiAttempt | null {
	let newest: { attempt: ApiAttempt; state: Mutation["state"] } | null = null;
	for (const { state } of client
		.getMutationCache()
		.findAll({ mutationKey: API_MUTATION_KEY })) {
		const attempt = state.variables as ApiAttempt | undefined;
		if (
			attempt?.once &&
			attempt.userId === userId &&
			attempt.req.path === path &&
			state.submittedAt >= (newest?.state.submittedAt ?? 0)
		) {
			newest = { attempt, state };
		}
	}
	if (!newest) {
		return null;
	}
	const { error, status, submittedAt } = newest.state;
	const open =
		status === "pending" ||
		(status === "error" &&
			!attemptFinished(error) &&
			now - submittedAt < REPEAT_WINDOW_MS);
	return open ? newest.attempt : null;
}

/** The same action: the server refuses a key that comes with another body. */
export const sameRequest = (a: ApiRequest, b: ApiRequest): boolean =>
	a.method === b.method &&
	a.path === b.path &&
	JSON.stringify(a.body) === JSON.stringify(b.body);

/**
 * Which mutations are stored with the cache: those waiting for a connection,
 * and `once` actions under way, so a purchase cut off by a closed app still
 * gets its answer after the restart (#2469).
 */
export function shouldPersistMutation({ options, state }: Mutation): boolean {
	if (options.mutationKey?.[0] !== API_MUTATION_KEY[0]) {
		return false;
	}
	const attempt = state.variables as ApiAttempt | undefined;
	return state.isPaused || (state.status === "pending" && !!attempt?.once);
}

/**
 * A stored cache as the app reads it back: actions that were under way are
 * paused, so they resume with the queued ones (same key, so the server
 * repeats its answer). One older than its key is marked: sending it now could
 * count twice, so its replay only tells the player.
 */
export function resumeInFlight<T extends { clientState: DehydratedState }>(
	stored: T,
	now = Date.now()
): T {
	const mutations = stored.clientState.mutations.map((mutation) => {
		const { state } = mutation;
		const attempt = state.variables as ApiAttempt;
		const sent = !state.isPaused || state.failureCount > 0;
		const variables: ApiAttempt = {
			...attempt,
			...(sent ? { maybeSent: true } : {}),
			...(now - state.submittedAt < KEY_LIFE_MS ? {} : { late: true }),
		};
		return { ...mutation, state: { ...state, isPaused: true, variables } };
	});
	return { ...stored, clientState: { ...stored.clientState, mutations } };
}

/** A replayed mutation made by another account (or while signed out) is dropped. */
export class ReplayDroppedError extends Error {
	constructor() {
		super("Dropped an offline action made by another account");
		this.name = "ReplayDroppedError";
	}
}

/** A replayed mutation of this account that the app did not send. */
export class ReplayNotSentError extends Error {
	constructor(reason: string) {
		super(reason);
		this.name = "ReplayNotSentError";
	}
}

/** What happened to a mutation restored after a restart and replayed. */
export interface ReplayOutcome {
	/** Human description of the action (from the stored request). */
	action: string;
	/** Server/client message on failure. */
	error?: string;
	/** The text it carried is back in the box it was written in. */
	kept?: boolean;
	/** What a used item gave, in the server's words. */
	message?: string;
	ok: boolean;
	/** No answer again: it may have counted. */
	unconfirmed?: boolean;
}

const ITEM_USE = /^\/api\/inventory\/items\/[^/]+\/use$/;

/** Path patterns of replayable actions → the words a toast uses for them. */
const ACTION_NAMES: [RegExp, string][] = [
	[/^\/api\/market\/listings\/[^/]+\/buy$/, "Market purchase"],
	[/^\/api\/market\/listings/, "Market listing"],
	[/^\/api\/market\/mysteryboxes/, "bundle action"],
	[/^\/api\/market\/trades\/[^/]+\/(accept|decline|cancel)$/, "trade $1"],
	[/^\/api\/market\/trades/, "trade offer"],
	[/^\/api\/commerce\//, "shop purchase"],
	[/^\/api\/casino\/lottery\//, "lottery ticket purchase"],
	[/^\/api\/casino\/giveaways\//, "giveaway entry"],
	[/^\/api\/inventory\/items\/[^/]+\/sell$/, "item sale"],
	[ITEM_USE, "item use"],
	[/^\/api\/progression\/dailies\//, "daily reward claim"],
	[/^\/api\/forum\/threads$/, "forum thread"],
	[/^\/api\/forum\/threads\/[^/]+\/comments$/, "forum reply"],
	[/^\/api\/forum\//, "forum action"],
	[/^\/api\/social\//, "post"],
	[/^\/api\/chat\//, "chat message"],
	[/^\/api\/core\/notifications/, "notification update"],
	[/^\/api\/core\/settings/, "settings change"],
	[/^\/api\/servers\/[^/]+\/favorite$/, "favourite"],
	[/^\/api\/events\//, "event RSVP"],
];

/** "trade accept", "Market purchase", … for a stored request. */
export function describeReplay(req: ApiRequest | undefined): string {
	const path = req?.path.split("?")[0] ?? "";
	for (const [pattern, name] of ACTION_NAMES) {
		const match = pattern.exec(path);
		if (match) {
			return name.replace("$1", match[1] ?? "");
		}
	}
	return "saved action";
}

/** Toast text for a replay outcome (the user left the screen hours ago). */
export function replayCopy(outcome: ReplayOutcome): string {
	if (outcome.ok) {
		const done = `Your ${outcome.action} went through.`;
		return outcome.message ? `${done} ${outcome.message}` : done;
	}
	if (outcome.unconfirmed) {
		const check = `Couldn't confirm your ${outcome.action}. Check if it went through before you try again.`;
		return outcome.kept ? `${check} Your text is saved.` : check;
	}
	const failed = outcome.kept ? "failed and your text is saved" : "failed";
	return `Your ${outcome.action} ${failed}: ${outcome.error ?? "Something went wrong"}`;
}

/** The server's words on what a used item gave: nothing else in the app says it. */
function usedItemMessage(
	req: ApiRequest | undefined,
	data: unknown
): string | undefined {
	if (!(req && ITEM_USE.test(req.path))) {
		return;
	}
	const message = (data as { message?: unknown } | null | undefined)?.message;
	return typeof message === "string" && message ? message : undefined;
}

type ReplayListener = (outcome: ReplayOutcome) => void;
const replayListeners = new Set<ReplayListener>();
/** Outcomes reported before the UI subscribed (replays run at start-up). */
const replayBacklog: ReplayOutcome[] = [];
const MAX_REPLAY_BACKLOG = 10;

function emitReplay(outcome: ReplayOutcome) {
	if (replayListeners.size === 0) {
		replayBacklog.push(outcome);
		replayBacklog.splice(0, replayBacklog.length - MAX_REPLAY_BACKLOG);
		return;
	}
	for (const listener of replayListeners) {
		listener(outcome);
	}
}

/**
 * Subscribe to the outcomes of restored mutations (the app shell toasts
 * them): a restored mutation has no screen and no hook callbacks, so without
 * this a failed replay — an economy action up to a day later — was silent.
 * Outcomes reported before the first subscriber are delivered on subscribe.
 */
export function onReplayOutcome(listener: ReplayListener): () => void {
	replayListeners.add(listener);
	for (const outcome of replayBacklog.splice(0)) {
		listener(outcome);
	}
	return () => {
		replayListeners.delete(listener);
	};
}

export interface ReplayDeps {
	/**
	 * Account whose session is active and owns the cache, once known (TanStack
	 * may resume restored mutations on reconnect before the session loaded).
	 * Null while signed out.
	 */
	currentUserId: () => Promise<string | null>;
	/** Puts the text of a post that failed back in its box, when it has one. */
	keepText?: (req: ApiRequest, userId: string) => Promise<boolean>;
	/** Send the request with the attempt's Idempotency-Key. */
	send: (req: ApiRequest, idempotencyKey: string) => Promise<unknown>;
}

/** Why an action that waited for a connection was not sent. */
const SIGNED_OUT = "You were signed out";

/**
 * Give every `["api-mutation", …]` mutation a `mutationFn` built from its
 * attempt, so mutations restored from AsyncStorage can run (live hook
 * mutations override these defaults with their own callbacks). A restored
 * mutation from another account, or older than a day, is refused;
 * whatever happens, every query is refetched afterwards so persisted
 * optimistic edits are corrected.
 */
export function registerMutationReplay(
	client: QueryClient,
	deps: ReplayDeps
): void {
	client.setMutationDefaults(API_MUTATION_KEY, {
		mutationFn: async (attempt: unknown) => {
			const a = attempt as ApiAttempt | undefined;
			const userId = await deps.currentUserId();
			if (!a?.req || a.userId === null) {
				throw new ReplayDroppedError();
			}
			if (userId === null) {
				throw new ReplayNotSentError(SIGNED_OUT);
			}
			if (a.userId !== userId) {
				throw new ReplayDroppedError();
			}
			if (a.late) {
				throw new ReplayNotSentError(
					"It waited more than a day for a connection, so it was not sent"
				);
			}
			try {
				return await deps.send(a.req, a.key);
			} catch (error) {
				// The app still held the session, the server had ended it (#6439).
				throw isUnauthorized(error)
					? new ReplayNotSentError(SIGNED_OUT)
					: error;
			}
		},
		onError: async (error: Error, attempt: unknown) => {
			const made = attempt as ApiAttempt | undefined;
			const action = describeReplay(made?.req);
			if (isAlreadyDone(error)) {
				emitReplay({ action, ok: true });
				return;
			}
			const dropped = error instanceof ReplayDroppedError;
			const unconfirmed =
				error instanceof ReplayNotSentError
					? made?.maybeSent === true
					: !dropped && outcomeUncertain(error);
			const kept =
				!dropped && made?.userId
					? await deps.keepText?.(made.req, made.userId)
					: false;
			emitReplay({
				action,
				error: error.message,
				ok: false,
				...(kept ? { kept } : {}),
				...(unconfirmed ? { unconfirmed } : {}),
			});
		},
		onSettled: () => client.invalidateQueries(),
		onSuccess: (data: unknown, attempt: unknown) => {
			const req = (attempt as ApiAttempt | undefined)?.req;
			const message = usedItemMessage(req, data);
			emitReplay({
				action: describeReplay(req),
				ok: true,
				...(message ? { message } : {}),
			});
		},
	});
}
