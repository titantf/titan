// The account's side of the seen "New" badges (store.ts has the browser's).
// The viewer payload (`GET /api/core/viewer`) carries `seenBadges`, the ids
// this account has opened, and `PUT /api/core/seen-badges { ids }` adds to it
// and answers the whole list. An API that does not send the list yet is read
// as "no account list": the browser's list is then the only one, and nothing
// is sent. React-free (store.test.ts).

import { joinedSince } from "@hype/contracts/new-marks";

import { cleanSeen } from "./store";

/** `PUT` here with `{ ids }` → `{ seenBadges }`, signed in only. */
export const SEEN_BADGES_PATH = "/api/core/seen-badges";

export interface SeenBadgesAnswer {
	seenBadges: string[];
}

/**
 * The account's seen badges from the viewer payload: `null` when signed out,
 * or when the API does not send the list.
 */
export function accountSeen(me: unknown): string[] | null {
	if (!me || typeof me !== "object") {
		return null;
	}
	const { seenBadges } = me as { seenBadges?: unknown };
	return Array.isArray(seenBadges) ? cleanSeen(seenBadges) : null;
}

/** The viewer payload with the account's list replaced (after a save). */
export function withAccountSeen<T>(me: T, seenBadges: unknown): T {
	return me && typeof me === "object"
		? { ...me, seenBadges: cleanSeen(seenBadges) }
		: me;
}

/**
 * When the viewer's account was made: only what came later is new to them.
 * An account from the old site has no date: it is older than anything here,
 * so it is here since 0. `null` when signed out, and then nothing is new.
 */
export function hereSince(me: unknown): number | null {
	const { profile } = (me ?? {}) as {
		profile?: { createdAt?: string | null } | null;
	};
	return profile ? joinedSince(profile.createdAt) : null;
}

/**
 * Whether badge `id` shows: not opened in this browser and not on this
 * account.
 */
export const showsNewBadge = (
	id: string,
	seenHere: boolean,
	account: readonly string[] | null
): boolean => !(seenHere || account?.includes(id));
