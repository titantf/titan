"use client";

import type {
	EventItem,
	LiveAndSoon,
	RsvpResponse,
	RsvpResult,
} from "@hype/contracts/events";
import { useMutation, useQueryClient } from "@tanstack/react-query";

import type { Shared } from "@/components/workshop/shared-choice";
import { api, errorMessage } from "@/lib/api-client";
import { EVENTS_LIVE_KEY, EVENTS_RANGE_KEY } from "@/lib/live/query-keys";
import { toast } from "@/lib/toast";

const KEYS = [EVENTS_LIVE_KEY, EVENTS_RANGE_KEY];
/** The tables of the viewer's own events (event-table.tsx). */
const TABLES_KEY = ["events", "table"];

/** The answer that an event's own page shows (rsvp-buttons.tsx). */
export const eventAnswerKey = (eventId: string) => ["event-answer", eventId];

/**
 * The viewer's answer to an event, given from a list of events or from its page
 * (`PUT /api/events/:id/rsvp`; `null` takes it back). Both cached lists change
 * at once, then are read again, and so are the tables of their own events. The
 * event's page, which the router keeps for Back as it was drawn, shows it too.
 * `onSaved` gets the answer that the server kept.
 */
export function useEventAnswer(
	eventId: string,
	onSaved?: (response: RsvpResponse | null) => void
) {
	const queryClient = useQueryClient();
	return useMutation({
		mutationFn: (response: RsvpResponse | null) =>
			api.put<RsvpResult>(`/api/events/${eventId}/rsvp`, { response }),
		onError: (error) => toast.error(errorMessage(error)),
		onMutate: async (response) => {
			await Promise.all(
				KEYS.map((queryKey) => queryClient.cancelQueries({ queryKey }))
			);
			const set = (e: EventItem) =>
				e.id === eventId ? { ...e, myRsvp: response } : e;
			queryClient.setQueryData<LiveAndSoon>(EVENTS_LIVE_KEY, (d) =>
				d ? { ...d, live: d.live.map(set), soon: d.soon.map(set) } : d
			);
			queryClient.setQueriesData<{ items: EventItem[] }>(
				{ queryKey: EVENTS_RANGE_KEY },
				(d) => (d ? { items: d.items.map(set) } : d)
			);
		},
		onSettled: () =>
			Promise.all(
				[...KEYS, TABLES_KEY].map((queryKey) =>
					queryClient.invalidateQueries({ queryKey })
				)
			),
		onSuccess: (saved) => {
			queryClient.setQueryData<Shared<RsvpResponse | null>>(
				eventAnswerKey(eventId),
				(now) => (now ? { ...now, state: saved.response } : now)
			);
			onSaved?.(saved.response);
		},
	});
}
