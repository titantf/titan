"use client";

import { useEffect } from "react";

import { api } from "@/lib/api-client";

/** Counts one view per page load (server dedupes per viewer per hour). */
export function ViewTracker({ eventId }: { eventId: string }) {
	useEffect(() => {
		api.post(`/api/events/${eventId}/view`).catch(() => undefined);
	}, [eventId]);
	return null;
}
