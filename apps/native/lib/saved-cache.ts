// How the query cache is written to the phone and read back.
// Platform-free (bun-tested); `query-client.ts` wires AsyncStorage.
import type { PersistedClient } from "@tanstack/react-query-persist-client";

import { resumeInFlight } from "./mutations";

/**
 * Android reads a stored value back through a window of 2 MB and fails on a
 * longer one, and then the whole cache is thrown away with the actions that
 * wait in it. Well below that, as a letter can take more than one byte.
 */
const MAX_SAVED_LENGTH = 1_000_000;

/** The cache as text; what was loaded longest ago is left out when too long. */
export function writeCache(
	client: PersistedClient,
	maxLength = MAX_SAVED_LENGTH
): string {
	const text = JSON.stringify(client);
	if (text.length <= maxLength) {
		return text;
	}
	const { clientState } = client;
	const bare = { ...client, clientState: { ...clientState, queries: [] } };
	let room = maxLength - JSON.stringify(bare).length;
	const queries = [...clientState.queries]
		.sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
		.filter((query) => {
			const size = JSON.stringify(query).length + 1;
			if (size > room) {
				return false;
			}
			room -= size;
			return true;
		});
	return JSON.stringify({ ...bare, clientState: { ...clientState, queries } });
}

/**
 * The stored cache. TanStack throws one away that is older than `maxAge` or
 * was written by another version of the app (`buster`): the loaded data goes,
 * but the actions that wait in it were promised to the player, so they stay.
 */
export function readCache(
	text: string,
	{ buster, maxAge }: { buster: string; maxAge: number },
	now = Date.now()
): PersistedClient {
	const stored = resumeInFlight(JSON.parse(text) as PersistedClient, now);
	const { mutations } = stored.clientState;
	const usable = stored.buster === buster && now - stored.timestamp <= maxAge;
	return usable || mutations.length === 0
		? stored
		: { buster, clientState: { mutations, queries: [] }, timestamp: now };
}
