import {
	type QueryKey,
	useMutation,
	useQueryClient,
} from "@tanstack/react-query";
import { useToast } from "heroui-native/toast";
import { useEffect, useRef } from "react";
import { AccessibilityInfo } from "react-native";

import { useOnline } from "@/components/offline-banner";
import { announceOnIos } from "@/lib/announce";
import { apiFetch, newIdempotencyKey } from "@/lib/api";
import { mutationErrorCopy } from "@/lib/mutation-toast";
import {
	type ApiAttempt,
	type ApiRequest,
	apiMutationKey,
	findUnconfirmed,
	isLastInScope,
	sameRequest,
} from "@/lib/mutations";
import { PAUSED_MUTATION_LABEL, shouldAnnouncePaused } from "@/lib/offline";
import { sessionGate } from "@/lib/session-store";

export type { ApiRequest } from "@/lib/mutations";

export interface ApiMutationOptions<V, D, C> {
	/**
	 * Query keys to refetch after the mutation settles (success or failure).
	 * With a `scope`, only the last mutation of a burst refetches.
	 */
	invalidate?: (vars: V, data: D | undefined) => QueryKey[];
	/**
	 * For actions that must count once (purchases, sales, trades, posts).
	 * While nobody knows if the last one counted, the same request again is
	 * that one again (same Idempotency-Key); and one cut off by a closed app
	 * reports its result after the restart.
	 */
	once?: boolean;
	/** Roll back optimistic changes (receives what `onMutate` returned). */
	onError?: (error: Error, vars: V, context: C | undefined) => void;
	/** Optimistic update: snapshot + edit the cache, return the snapshot. */
	onMutate?: (vars: V) => Promise<C> | C;
	/**
	 * Cache bookkeeping after success. Runs even when the screen is gone —
	 * navigate from `mutate(vars, { onSuccess })` instead. `latest` is false
	 * while later mutations of the same `scope` are still queued: do not
	 * write this response over their optimistic edits then.
	 */
	onSuccess?: (data: D, vars: V, info: { latest: boolean }) => void;
	request: (vars: V) => ApiRequest;
	/**
	 * Mutations with the same scope run one at a time, in order (TanStack
	 * mutation scopes) — for edits of one target that must not race (prefs,
	 * a favourite toggle, daily claims).
	 */
	scope?: string;
	/** Toast text on success (omit for none). */
	successMessage?: (data: D, vars: V) => string | null;
}

export interface MutateCallbacks<D> {
	/**
	 * For navigation: called at the answer, before the refetch of `invalidate`,
	 * and only while the calling screen is still mounted. A "Try again" that
	 * succeeds calls it too.
	 */
	onSuccess?: (data: D) => void;
}

/**
 * Mutation through `apiFetch`. Each `mutate()` creates one attempt (request +
 * Idempotency-Key + account); automatic retries, the offline resume (also
 * after a restart, see lib/mutations.ts) and the toast's "Try again" reuse
 * it, so a retry after a lost response is replayed by the server instead of
 * acting twice. Errors are toasted with the server message.
 */
export function useApiMutation<V = void, D = unknown, C = unknown>(
	options: ApiMutationOptions<V, D, C>
) {
	const queryClient = useQueryClient();
	const { toast } = useToast();
	const last = useRef<ApiAttempt<V> | null>(null);
	// TanStack calls its own per-call callbacks only after `onSettled`, so a
	// screen would stay open for as long as the lists take to load again.
	const atAnswer = useRef<{ key: string; run: (data: D) => void } | null>(null);
	const mounted = useRef(false);
	useEffect(() => {
		mounted.current = true;
		return () => {
			mounted.current = false;
		};
	}, []);
	const { scope } = options;

	const mutation = useMutation<D, Error, ApiAttempt<V>, C | undefined>({
		mutationFn: (attempt) =>
			apiFetch<D>(attempt.req.path, {
				body: attempt.req.body,
				idempotencyKey: attempt.key,
				method: attempt.req.method,
			}),
		mutationKey: apiMutationKey(scope),
		onError: (error, attempt, context) => {
			options.onError?.(error, attempt.vars, context);
			const copy = mutationErrorCopy(error);
			AccessibilityInfo.announceForAccessibility(copy.announcement);
			let toastId = "";
			toastId = toast.show({
				actionLabel: copy.actionLabel,
				description: copy.description,
				label: copy.label,
				onActionPress: copy.actionLabel
					? ({ hide }) => {
							// Only this toast, and the attempt that failed —
							// not whatever ran last.
							hide(toastId);
							mutation.mutate(attempt);
						}
					: undefined,
				variant: "danger",
			});
		},
		onMutate: async ({ vars }) =>
			options.onMutate ? await options.onMutate(vars) : undefined,
		onSettled: async (data, _error, { vars }) => {
			if (!isLastInScope(queryClient, scope)) {
				return;
			}
			const keys = options.invalidate?.(vars, data) ?? [];
			await Promise.all(
				keys.map((queryKey) => queryClient.invalidateQueries({ queryKey }))
			);
		},
		onSuccess: (data, { key, vars }) => {
			options.onSuccess?.(data, vars, {
				latest: isLastInScope(queryClient, scope),
			});
			const message = options.successMessage?.(data, vars);
			if (message) {
				announceOnIos(message);
				toast.show({ label: message, variant: "success" });
			}
			const answered = atAnswer.current;
			if (answered?.key === key) {
				atAnswer.current = null;
				if (mounted.current) {
					answered.run(data);
				}
			}
		},
		...(scope ? { scope: { id: scope } } : {}),
	});

	// Offline: the mutation is paused (queued) and neither fails nor
	// succeeds until the connection is back — say so once per attempt
	// instead of leaving only the optimistic edit (native-offline-no-feedback).
	const online = useOnline();
	const pausedSeen = useRef(new Set<string>());
	const { isPaused } = mutation;
	const attemptKey = mutation.variables?.key;
	useEffect(() => {
		if (
			!shouldAnnouncePaused(
				{ isPaused, online },
				attemptKey,
				pausedSeen.current
			)
		) {
			return;
		}
		AccessibilityInfo.announceForAccessibility(PAUSED_MUTATION_LABEL);
		toast.show({ label: PAUSED_MUTATION_LABEL });
	}, [attemptKey, isPaused, online, toast]);

	const userIdNow = () => sessionGate.getState().verifiedUserId ?? null;
	const attemptFor = (vars: V): ApiAttempt<V> => {
		const req = options.request(vars);
		const userId = userIdNow();
		const open = options.once
			? findUnconfirmed(queryClient, req.path, userId)
			: null;
		const attempt: ApiAttempt<V> = {
			key: open && sameRequest(open.req, req) ? open.key : newIdempotencyKey(),
			...(options.once ? { once: true } : {}),
			req,
			userId,
			vars,
		};
		last.current = attempt;
		return attempt;
	};

	return {
		error: mutation.error,
		/** Queued offline; sent when the connection is back. */
		isPaused: mutation.isPaused,
		isPending: mutation.isPending,
		/** New action: fresh Idempotency-Key (see `once` for the exception). */
		mutate: (vars: V, callbacks?: MutateCallbacks<D>) => {
			const attempt = attemptFor(vars);
			const run = callbacks?.onSuccess;
			atAnswer.current = run ? { key: attempt.key, run } : null;
			mutation.mutate(attempt);
		},
		mutateAsync: (vars: V) => mutation.mutateAsync(attemptFor(vars)),
		/** The last attempt again (same key) — for a screen-level "Try again". */
		retry: () => {
			if (last.current) {
				mutation.mutate(last.current);
			}
		},
		/** What the last `once` action on `path` was, while its result is unknown. */
		unconfirmed: (path: string): V | null => {
			const open = findUnconfirmed(queryClient, path, userIdNow());
			return open ? (open.vars as V) : null;
		},
		variables: mutation.variables?.vars,
	};
}
