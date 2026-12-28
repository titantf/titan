import type { QueryClient } from "@tanstack/react-query";

import { GIVEAWAYS_KEY } from "@/lib/live/query-keys";

/** The ended giveaways of the lobby; read once, unlike the active ones. */
export const GIVEAWAYS_ENDED_KEY = [...GIVEAWAYS_KEY, "ended"] as const;

/**
 * Reads the ended giveaways again when one of the active ones is gone from
 * the new list: it was drawn, and it belongs under "Ended" now (#4522). A new
 * giveaway or a new entry leaves the ended list alone.
 */
export function refreshEndedGiveaways(
	client: QueryClient,
	before: readonly { id: string }[] | undefined,
	now: readonly { id: string }[] | undefined
): void {
	if (!(before && now)) {
		return;
	}
	const open = new Set(now.map((giveaway) => giveaway.id));
	if (before.some((giveaway) => !open.has(giveaway.id))) {
		client.invalidateQueries({ queryKey: GIVEAWAYS_ENDED_KEY });
	}
}
