import type {
	EventDetail,
	EventItem,
	LiveAndSoon,
	RsvpResponse,
	RsvpResult,
} from "@hype/contracts/events";
import { useQueryClient } from "@tanstack/react-query";

import { applyRsvp } from "@/lib/events";
import { keys, paths } from "@/lib/query-keys";

import { rollback, snapshot } from "./optimistic";
import { useApiMutation } from "./use-api-mutation";

interface Vars {
	id: string;
	response: RsvpResponse | null;
}

/** Set or clear my RSVP; counters update optimistically everywhere the event is cached. */
export function useRsvp() {
	const queryClient = useQueryClient();
	return useApiMutation<Vars, RsvpResult, Awaited<ReturnType<typeof snapshot>>>(
		{
			invalidate: ({ id }) => [
				keys.event(id),
				keys.events(),
				keys.eventsRange(),
			],
			onError: (_error, _vars, saved) => rollback(queryClient, saved),
			onMutate: async ({ id, response }) => {
				const saved = await snapshot(queryClient, [
					keys.event(id),
					keys.events(),
					keys.eventsRange(),
				]);
				const edit = (e: EventItem) =>
					e.id === id ? applyRsvp(e, response) : e;
				queryClient.setQueryData<EventDetail>(keys.event(id), (data) =>
					data ? { ...data, event: applyRsvp(data.event, response) } : data
				);
				queryClient.setQueriesData<LiveAndSoon>(
					{ queryKey: keys.events() },
					(data) =>
						data
							? {
									...data,
									live: data.live.map(edit),
									soon: data.soon.map(edit),
								}
							: data
				);
				queryClient.setQueriesData<{ items: EventItem[] }>(
					{ queryKey: keys.eventsRange() },
					(data) => (data ? { ...data, items: data.items.map(edit) } : data)
				);
				return saved;
			},
			request: ({ id, response }) => ({
				body: { response },
				method: "PUT",
				path: paths.eventRsvp(id),
			}),
		}
	);
}
