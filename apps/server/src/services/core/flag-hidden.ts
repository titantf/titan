// What a switched-off feature leaves out of the shared lists: the activity
// feed's posts (`hiddenPostKinds`, through `displayablePostFilter()` and
// `isDisplayablePost()`) and the home page's latest activity
// (`hiddenActivityFilter`). Rows stay stored; they show again as soon as
// the flag is switched back on (within the flag cache, FLAGS_CACHE_MS).
import type { PostKind } from "@hype/db";

import { getFlags } from "./flags";

/** Community challenge posts, shown only while `challenges` is on. */
const CHALLENGE_POST_KINDS: readonly PostKind[] = [
	"community_challenge_started",
	"community_challenge_completed",
];

/** Community challenge activity rows (`challenges.community.*`). */
const CHALLENGE_ACTIVITY_TYPES: readonly string[] = [
	"challenges.community.started",
	"challenges.community.completed",
	"challenges.community.reward",
];

/** Post kinds the feeds leave out with the flags as they are now. */
export async function hiddenPostKinds(): Promise<PostKind[]> {
	const flags = await getFlags();
	return flags.challenges ? [] : [...CHALLENGE_POST_KINDS];
}

/** Activity types the home page leaves out with the flags as they are now. */
export async function hiddenActivityTypes(): Promise<string[]> {
	const flags = await getFlags();
	return flags.challenges ? [] : [...CHALLENGE_ACTIVITY_TYPES];
}

/** `{ type: { $nin } }` for an activity query, or nothing to add. */
export async function hiddenActivityFilter(): Promise<Record<string, unknown>> {
	const types = await hiddenActivityTypes();
	return types.length > 0 ? { type: { $nin: types } } : {};
}
