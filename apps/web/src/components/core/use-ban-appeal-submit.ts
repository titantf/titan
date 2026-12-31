"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { errorMessage } from "@/components/support/use-submit";
import { ApiError, api } from "@/lib/api-client";
import { sendAttempt, useAttemptKeys } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

/** A 401 here is an expired link: the API's own message says what to do. */
export const banAppealError = (error: unknown): string =>
	error instanceof ApiError && error.status === 401
		? error.message
		: errorMessage(error);

/**
 * Sends an appeal or a reply from the ban page, then reads the page again so
 * it shows the conversation. The same text sent again after a lost answer has
 * the same key, so it is not posted twice (#5332). An appeal that staff closed
 * in the meantime is read again too: the page then shows it as decided.
 */
export function useBanAppealSubmit<TBody, TResult>(
	path: string,
	onSent: (result: TResult, sent: TBody) => void
) {
	const router = useRouter();
	const keys = useAttemptKeys();
	return useMutation({
		mutationFn: (body: TBody) =>
			sendAttempt(keys, body, (init) => api.post<TResult>(path, body, init)),
		onError: (error) => {
			toast.error(banAppealError(error));
			if (error instanceof ApiError && error.code === "APPEAL_CLOSED") {
				router.refresh();
			}
		},
		onSuccess: (result, sent) => {
			onSent(result, sent);
			router.refresh();
		},
	});
}
