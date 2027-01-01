"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { useMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { ME_QUERY_KEY, NOTIFICATIONS_KEY } from "@/lib/live/query-keys";

/**
 * On the player's own ticket: the answers on the page are read, so the bell no
 * longer counts them. `at` is when the server read the ticket; an answer after
 * it stays unread. Draws nothing.
 */
export function TicketSeen({ at, number }: { at: string; number: number }) {
	const queryClient = useQueryClient();
	const { data: me } = useMe();
	const unread = (me?.unreadNotifications ?? 0) > 0;
	// A failure changes nothing for the player: the bell just keeps its count.
	const { mutate } = useMutation({
		mutationFn: () => api.post(`/api/support/tickets/${number}/read`, { at }),
		onSuccess: () => {
			queryClient.invalidateQueries({ queryKey: NOTIFICATIONS_KEY });
			queryClient.invalidateQueries({ queryKey: ME_QUERY_KEY });
		},
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: a newer read of the page is sent again
	useEffect(() => {
		if (unread) {
			mutate();
		}
	}, [at, mutate, number, unread]);
	return null;
}
