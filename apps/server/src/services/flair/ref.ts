// Equipped flair on every player reference. The ids are stored on the Profile
// (`flair`), so the batched profile reads of the player ref builders
// (core/user-cards.ts, social/authors.ts, stats/player-ref.ts) get them with
// the same query: add `FLAIR_PROFILE_FIELD` to the projection and map the row
// through `flairRefOf`. No extra query per row.
import type { FlairLoadout } from "@hype/contracts/flair-catalog";
import { cleanLoadout, isEmptyLoadout } from "@hype/contracts/flair-catalog";

/** Profile field holding the equipped ids (add it to player projections). */
export const FLAIR_PROFILE_FIELD = "flair";

/**
 * Public flair of a profile row: known ids of the right kind only, `null`
 * when nothing is worn (so rows without flair stay as small as before).
 */
export function flairRefOf(
	profile: { flair?: unknown } | null | undefined
): FlairLoadout | null {
	const loadout = cleanLoadout(profile?.flair);
	return isEmptyLoadout(loadout) ? null : loadout;
}
