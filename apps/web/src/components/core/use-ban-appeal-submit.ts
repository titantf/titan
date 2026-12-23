"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { errorMessage } from "@/components/support/use-submit";
import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

/**
 * Sends an appeal or a reply from the ban page, then reads the page again so
 * it shows the conversation. A 401 here is an expired link, not a session that
 * ended: the API's own message says what to do.
 */
export function useBanAppealSubmit<TBody, TResult>(
	path: string,
	onSent: (result: TResult) => void
) {
	const router = useRouter();
	return useMutation({
		mutationFn: (body: TBody) => api.post<TResult>(path, body),
		onError: (error) => {
			toast.error(
				error instanceof ApiError && error.status === 401
					? error.message
					: errorMessage(error)
			);
		},
		onSuccess: (result) => {
			onSent(result);
			router.refresh();
		},
	});
}
