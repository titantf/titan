import { useMutation, useQueryClient } from "@tanstack/react-query";

import { ApiError, api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import { EMOTES_QUERY_KEY } from "./emote-picker";

/** Deletes one of the viewer's own emotes, and reads the lists again. */
export function useRemoveEmote() {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (id: string) => api.delete(`/api/chat/emotes/${id}`),
		onError: (error) => {
			toast.error(
				error instanceof ApiError && error.code === "DELETE_WINDOW_EXPIRED"
					? "Emotes can no longer be deleted 1 hour after creation."
					: error.message
			);
		},
		// Also after an error: another tab or staff may have deleted it.
		onSettled: () => {
			queryClient.invalidateQueries({ queryKey: EMOTES_QUERY_KEY });
		},
		onSuccess: () => {
			toast.success("Emote deleted.");
		},
	});
}
