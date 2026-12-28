"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { errorMessage } from "@/components/support/use-submit";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

/** A 401 here is an expired link: the API's own message says what to do. */
export const banAppealError = (error: unknown): string =>
	error instanceof ApiError && error.status === 401
		? error.message
		: errorMessage(error);

/**
 * Sends an appeal or a reply from the ban page, then reads the page again so
 * it shows the conversation.
 */
export function useBanAppealSubmit<TBody, TResult>(
	path: string,
	onSent: (result: TResult) => void
) {
	const router = useRouter();
	return useMutation({
		mutationFn: (body: TBody) => api.post<TResult>(path, body),
		onError: (error) => {
			toast.error(banAppealError(error));
		},
		onSuccess: (result) => {
			onSent(result);
			router.refresh();
		},
	});
}
