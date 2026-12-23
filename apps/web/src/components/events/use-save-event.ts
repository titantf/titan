"use client";

import { useMutation } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api-client";
import { toast } from "@/lib/toast";

import {
	changedCoHosts,
	eventRequestBody,
	saveErrorMessage,
} from "./event-form-values";
import type { EventFormValues } from "./types";

interface SaveResult {
	id: string;
	pending: boolean;
}

/**
 * Creates the event (no `eventId`) or saves the edit, then opens it. A player's
 * event waits for a moderator, and the toast says so. The co-hosts are sent
 * only when they are not `savedCoHosts` any more. `zone` is the time zone the
 * form's times were typed in.
 */
export function useSaveEvent(
	eventId: string | undefined,
	zone: string,
	savedCoHosts?: string[]
) {
	const router = useRouter();
	return useMutation({
		mutationFn: (values: EventFormValues) => {
			const body = {
				...eventRequestBody(values, zone),
				coHostIds: changedCoHosts(values.coHostIds, savedCoHosts),
			};
			return eventId
				? api.patch<SaveResult>(`/api/events/${eventId}`, body)
				: api.post<SaveResult>("/api/events", body);
		},
		onError: (error) => {
			toast.error(saveErrorMessage(error));
		},
		onSuccess: (res) => {
			toast.success(
				res.pending
					? "Saved. Your event will be visible once a moderator approves it."
					: "Event saved"
			);
			router.push(`/events/${res.id}`);
			router.refresh();
		},
	});
}
