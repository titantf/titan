"use client";

import { useMutation } from "@tanstack/react-query";
import { ApiError, isUnauthorized } from "@/lib/api-client";
import { SIGNED_OUT_MESSAGE, toastSignedOut } from "@/lib/signed-out";
import { toast } from "@/lib/toast";

/** Human message for an API error (validation details flattened). */
export function errorMessage(error: unknown): string {
	if (error instanceof ApiError) {
		if (error.code === "VALIDATION_ERROR") {
			const details = error.details as
				| { fieldErrors?: Record<string, string[]> }
				| undefined;
			const [first] = Object.entries(details?.fieldErrors ?? {});
			if (first) {
				return `${first[0]}: ${first[1]?.[0] ?? "invalid"}`;
			}
			return "One or more fields were not filled in. Please double check your inputs.";
		}
		if (error.status === 401) {
			return SIGNED_OUT_MESSAGE;
		}
		if (error.status === 429) {
			return "You're doing that too often. Try again in a bit.";
		}
		return error.message;
	}
	return "Something went wrong. Please try again.";
}

/** useMutation that toasts errors (and an optional success message). */
export function useSubmit<TBody, TResult>(
	fn: (body: TBody) => Promise<TResult>,
	opts: {
		success?: string | ((r: TResult) => string);
		onSuccess?: (r: TResult) => void | Promise<void>;
	} = {}
) {
	return useMutation({
		mutationFn: fn,
		onError: (error) => {
			if (isUnauthorized(error)) {
				toastSignedOut();
				return;
			}
			toast.error(errorMessage(error));
		},
		onSuccess: async (result) => {
			if (opts.success) {
				toast.success(
					typeof opts.success === "function"
						? opts.success(result)
						: opts.success
				);
			}
			await opts.onSuccess?.(result);
		},
	});
}
