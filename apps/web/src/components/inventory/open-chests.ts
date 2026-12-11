// Opens chests through POST /api/inventory/chests/open in batches the server
// accepts: picked chests by id, or "Unbox N" as the next N in list order (the
// page only holds the chests it has drawn, so it cannot name them all).
import type { ChestOpenRequest } from "@hype/contracts/inventory";
import { api } from "@/lib/api-client";
import type { ChestReel, ChestResult, ItemDef } from "./types";

/** Chests one request opens at most (the server's limit). */
export const CHESTS_PER_REQUEST = 100;

/** Picked chests by id, or the next `count` chests in list order. */
export type ChestPick = { ids: string[] } | { count: number };

export interface OpenedChests {
	all: ChestResult[];
	errors: string[];
	/** Reel tiles of the first chest (none when the roll is skipped). */
	fillers: ItemDef[];
}

interface OpenResponse {
	errors: { message: string }[];
	results: ChestResult[];
}

/** The requests of one pick, in order; `failed` = chests that failed so far. */
function* batches(
	pick: ChestPick,
	failed: () => number
): Generator<ChestOpenRequest> {
	if ("ids" in pick) {
		for (let i = 0; i < pick.ids.length; i += CHESTS_PER_REQUEST) {
			yield { ids: pick.ids.slice(i, i + CHESTS_PER_REQUEST) };
		}
		return;
	}
	for (let left = pick.count; left > 0; left -= CHESTS_PER_REQUEST) {
		// A chest that failed stays at the front of the list, so skip those.
		yield { count: Math.min(left, CHESTS_PER_REQUEST), skip: failed() };
	}
}

/**
 * Opens a pick. `reelChestId` is the chest the reel is drawn for: asked for
 * BEFORE opening, while the chest still exists, and decoration only, so a
 * failure there never stops the opening. A batch that fails after others
 * opened ends the run with what was opened and its error.
 */
export async function openChests(
	pick: ChestPick,
	reelChestId: string | undefined
): Promise<OpenedChests> {
	const reel = reelChestId
		? await api
				.get<ChestReel>(`/api/inventory/chests/${reelChestId}/reel`)
				.catch(() => null)
		: null;
	const all: ChestResult[] = [];
	const errors: string[] = [];
	for (const body of batches(pick, () => errors.length)) {
		let res: OpenResponse;
		try {
			// biome-ignore lint/performance/noAwaitInLoops: batches are opened in order
			res = await api.post<OpenResponse>("/api/inventory/chests/open", body);
		} catch (error) {
			if (all.length === 0) {
				throw error;
			}
			errors.push(error instanceof Error ? error.message : String(error));
			break;
		}
		all.push(...res.results);
		errors.push(...res.errors.map((e) => e.message));
		if (
			"count" in body &&
			res.results.length + res.errors.length < body.count
		) {
			break; // no chests left
		}
	}
	return { all, errors, fillers: reel?.items ?? [] };
}
