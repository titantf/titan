"use client";

import { LostConnectionError } from "@hype/contracts/lost-connection";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { creditsToastIcon } from "@/components/core/credits-toast";
import { useInvalidateMe } from "@/hooks/use-me";
import { ApiError, isUnauthorized } from "@/lib/api-client";
import { useAttemptKeys } from "@/lib/attempt-keys";
import { NEWS_KEY } from "@/lib/live/query-keys";
import { SIGNED_OUT_MESSAGE, toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";

export const MARKET_KEY = ["market"] as const;

/** Toast text for an API error (server messages are already user-facing). */
export function errorMessage(error: unknown): string {
	if (error instanceof ApiError) {
		if (error.status === 401) {
			return SIGNED_OUT_MESSAGE;
		}
		if (error.code === "RATE_LIMITED") {
			return "Slow down: too many requests.";
		}
		return error.message;
	}
	return error instanceof LostConnectionError
		? error.message
		: "Something went wrong. Please try again.";
}

/** Idempotency-Key of one market action attempt (see {@link useMarketAction}). */
export interface MarketAttempt {
	idempotencyKey: string;
}

/**
 * Mutation that toasts errors, refreshes balances, market queries and the
 * server-rendered page after it settles — on errors too: after a lost
 * acknowledgement (`OUTCOME_UNKNOWN`, a timeout) the trade may have been
 * accepted, and the card must not keep saying "pending".
 *
 * `fn` gets one Idempotency-Key per attempt (per `vars`: the offer action,
 * the listing id…): clicking again after an unclear failure retries the
 * *same* attempt, so the server replays the first answer instead of failing
 * with NOT_FOUND / SOLD for an action that went through. A success or a
 * final 4xx retires the key.
 *
 * `forget` drops the attempts that got no answer, for when another action
 * undid what they did: the same `vars` are a new action from then on.
 */
export function useMarketAction<TVars, TData>(
	fn: (vars: TVars, attempt: MarketAttempt) => Promise<TData>,
	options: {
		success?: (data: TData, vars: TVars) => string | null;
		/** The success toast is about credits: show the gold coin as its badge. */
		credits?: boolean;
		onSuccess?: (data: TData, vars: TVars) => void;
	} = {}
) {
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const router = useRouter();
	const attempts = useAttemptKeys();
	const scopeOf = (vars: TVars) => JSON.stringify(vars ?? null);
	const refresh = async () => {
		await Promise.all([
			invalidateMe(),
			queryClient.invalidateQueries({ queryKey: MARKET_KEY }),
			// An answered offer or a bumped post loses its "!" at once (#1869).
			queryClient.invalidateQueries({ queryKey: NEWS_KEY }),
		]);
		router.refresh();
	};
	const mutation = useMutation({
		meta: { refreshed: true },
		mutationFn: (vars: TVars) =>
			fn(vars, { idempotencyKey: attempts.keyFor(scopeOf(vars)) }),
		onError: (error, vars) => {
			attempts.settle(scopeOf(vars), error);
			if (isUnauthorized(error)) {
				toastSignedOut();
			} else {
				toast.error(errorMessage(error));
			}
			refresh();
		},
		onSuccess: (data, vars) => {
			attempts.done(scopeOf(vars));
			const text = options.success?.(data, vars);
			if (text) {
				toast.success(
					text,
					options.credits ? { icon: creditsToastIcon } : undefined
				);
			}
			options.onSuccess?.(data, vars);
			refresh();
		},
	});
	return { ...mutation, forget: attempts.clear };
}
