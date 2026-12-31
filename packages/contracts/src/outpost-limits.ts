// The Outpost's numbers in one place, the same for titan items (trade posts)
// and TF2 items (listings), counted apart for each kind. No zod here, so
// client bundles can read it.

/** Open listings of one kind a player can have at a time. */
export const OUTPOST_MAX_OPEN = 30;
/** The same for a Titan+ member. */
export const OUTPOST_MAX_OPEN_PLUS = 60;
/** One bump per listing in this many minutes, by hand or by auto-bump. */
export const OUTPOST_BUMP_MINUTES = 30;

/** Open listings of one kind a player can have, with or without Titan+. */
export const maxOpenListings = (plus: boolean): number =>
	plus ? OUTPOST_MAX_OPEN_PLUS : OUTPOST_MAX_OPEN;

/**
 * The auto-bump switch of an own open listing when it is on. paused: their
 * Titan+ ended; it goes on by itself once they have Titan+ again. stopped: its
 * items are missing or can't be traded; it goes on once they are back.
 */
export const AUTO_BUMP_STATES = ["on", "paused", "stopped"] as const;
export type AutoBumpState = (typeof AUTO_BUMP_STATES)[number];
