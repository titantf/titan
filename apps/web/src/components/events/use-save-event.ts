"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useInvalidateMe } from "@/hooks/use-me";
import { api } from "@/lib/api-client";
import { useAttemptKey } from "@/lib/attempt-keys";
import { toast } from "@/lib/toast";

import {
	changedCoHosts,
	eventRequestBody,
	saveErrorMessage,
} from "./event-form-values";
import type { EventForEdit, EventFormValues } from "./types";
import { EVENT_FEE_KEY } from "./use-event-fee";

interface SaveResult {
	id: string;
	pending: boolean;
}

/**
 * Creates the event (no `eventId`) or saves the edit, then opens it. A player's
 * event waits for a moderator, and the toast says so. `saved` is the event as
 * the edit found it: its co-hosts are sent only when they changed. `zone` is
 * the time zone the form's times were typed in. `gems` is the price the form
 * shows for a new event: the server refuses any other price instead of
 * charging it. `busy` also once it is saved, until its page shows: a second
 * press would create, and charge, a second event.
 */
export function useSaveEvent(
	eventId: string | undefined,
	zone: string,
	saved?: EventForEdit,
	gems = 0
) {
	const router = useRouter();
	const queryClient = useQueryClient();
	const invalidateMe = useInvalidateMe();
	const attempt = useAttemptKey();
	const save = useMutation({
		mutationFn: (values: EventFormValues) => {
			const body = {
				...eventRequestBody(values, zone, saved),
				coHostIds: changedCoHosts(values.coHostIds, saved?.coHostIds),
			};
			if (eventId) {
				return api.patch<SaveResult>(`/api/events/${eventId}`, body);
			}
			// Trying again after a lost answer must not pay twice.
			const create = { ...body, gems };
			return api.post<SaveResult>("/api/events", create, {
				idempotencyKey: attempt.keyFor(create),
			});
		},
		onError: (error) => {
			toast.error(saveErrorMessage(error));
			if (!eventId) {
				attempt.settle(error);
				// The price or the balance may not be what the form shows.
				queryClient.invalidateQueries({ queryKey: EVENT_FEE_KEY });
				invalidateMe();
			}
		},
		onSuccess: (res) => {
			if (!eventId) {
				attempt.reset();
				invalidateMe();
			}
			toast.success(
				res.pending
					? "Saved. Your event will be visible once a moderator approves it."
					: "Event saved"
			);
			router.push(`/events/${res.id}`);
			router.refresh();
		},
	});
	return {
		busy: save.isPending || save.isSuccess,
		error: save.error,
		mutate: save.mutate,
	};
}
