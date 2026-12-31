import type { QueryClient, QueryKey } from "@tanstack/react-query";

/**
 * Reads a collection again when the last of its queued changes is saved. An
 * answer from before a move that still waits would show the old order, and the
 * next move would send that one (#6075). Call it from `onSuccess`: the change
 * that just finished still counts there.
 */
export function readAfterLastChange(
	client: QueryClient,
	{ mutationKey, queryKey }: { mutationKey: QueryKey; queryKey: QueryKey }
): void {
	if (client.isMutating({ mutationKey }) <= 1) {
		client.invalidateQueries({ queryKey });
	}
}
