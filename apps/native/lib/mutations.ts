// Mutation plumbing shared by `useApiMutation` and the offline replay.
// Platform-free (bun-tested): no react-native / Expo imports.
//
// Every API mutation is keyed `["api-mutation", scope?]` and its variables are
// an `ApiAttempt`: the resolved request, its Idempotency-Key and the account
// that made it. That makes a mutation paused offline and persisted to
// AsyncStorage replayable after a restart (the defaults below supply the
// `mutationFn` a dehydrated mutation lacks), safely (same key → the server
// replays instead of acting twice) and only for the same account.
import type { MutationKey, QueryClient } from "@tanstack/react-query";

import type { HttpMethod } from "./request";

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

/** A replayed mutation made by another account (or while signed out) is dropped. */
export class ReplayDroppedError extends Error {
	constructor() {
		super("Dropped an offline action made by another account");
		this.name = "ReplayDroppedError";
	}
}

/** What happened to a mutation restored after a restart and replayed. */
export interface ReplayOutcome {
	/** Human description of the action (from the stored request). */
	action: string;
	/** Server/client message on failure. */
	error?: string;
	ok: boolean;
}

/** Path patterns of replayable actions → the words a toast uses for them. */
const ACTION_NAMES: [RegExp, string][] = [
	[/^\/api\/market\/listings\/[^/]+\/buy$/u, "Marketplace purchase"],
	[/^\/api\/market\/listings/u, "Marketplace listing"],
	[/^\/api\/market\/mysteryboxes/u, "mystery box action"],
	[
		/^\/api\/market\/trades\/[^/]+\/(?<action>accept|decline|cancel)$/u,
		"trade $1",
	],
	[/^\/api\/market\/trades/u, "trade offer"],
	[/^\/api\/commerce\//u, "shop purchase"],
	[/^\/api\/forum\//u, "forum action"],
	[/^\/api\/social\//u, "post"],
	[/^\/api\/chat\//u, "chat message"],
	[/^\/api\/core\/notifications/u, "notification update"],
	[/^\/api\/core\/settings/u, "settings change"],
	[/^\/api\/servers\/[^/]+\/favorite$/u, "favourite"],
	[/^\/api\/events\//u, "event RSVP"],
];

/** "trade accept", "Marketplace purchase", … for a stored request. */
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
	return outcome.ok
		? `Your offline ${outcome.action} went through.`
		: `Your offline ${outcome.action} failed: ${outcome.error ?? "Something went wrong"}`;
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
	/** Send the request with the attempt's Idempotency-Key. */
	send: (req: ApiRequest, idempotencyKey: string) => Promise<unknown>;
}

/**
 * Give every `["api-mutation", …]` mutation a `mutationFn` built from its
 * attempt, so mutations restored from AsyncStorage can run (live hook
 * mutations override these defaults with their own callbacks). A restored
 * mutation from another account is refused; whatever happens, every query is
 * refetched afterwards so persisted optimistic edits are corrected.
 */
export function registerMutationReplay(
	client: QueryClient,
	deps: ReplayDeps
): void {
	client.setMutationDefaults(API_MUTATION_KEY, {
		mutationFn: async (attempt: unknown) => {
			const a = attempt as ApiAttempt | undefined;
			const userId = await deps.currentUserId();
			if (!(a?.req && a.userId !== null && a.userId === userId)) {
				throw new ReplayDroppedError();
			}
			return deps.send(a.req, a.key);
		},
		onError: (error: Error, attempt: unknown) => {
			emitReplay({
				action: describeReplay((attempt as ApiAttempt | undefined)?.req),
				error: error.message,
				ok: false,
			});
		},
		onSettled: () => client.invalidateQueries(),
		onSuccess: (_data: unknown, attempt: unknown) => {
			emitReplay({
				action: describeReplay((attempt as ApiAttempt | undefined)?.req),
				ok: true,
			});
		},
	});
}
