/**
 * Sort and filter choices of the chat lists (couples, emotes),
 * shared by the server routes and the site controls. Zod-free: client
 * components import it.
 */
import type { ListOption } from "./list-options";

/* -------------------------------- couples -------------------------------- */

/** Ranks always stay the place on the score board, whatever the order. */
export const COUPLE_SORTS = ["rank", "newest", "oldest"] as const;
export type CoupleSort = (typeof COUPLE_SORTS)[number];
export const COUPLE_SORT_OPTIONS: readonly ListOption<CoupleSort>[] = [
	{ label: "Rank", value: "rank" },
	{ label: "Newest couples", value: "newest" },
	{ label: "Together longest", value: "oldest" },
];

/* --------------------------------- emotes -------------------------------- */

export const EMOTE_SORTS = ["popular", "newest", "oldest", "name"] as const;
export type EmoteSort = (typeof EMOTE_SORTS)[number];
export const EMOTE_SORT_OPTIONS: readonly ListOption<EmoteSort>[] = [
	{ label: "Most favourited", value: "popular" },
	{ label: "Newest", value: "newest" },
	{ label: "Oldest", value: "oldest" },
	{ label: "Name A to Z", value: "name" },
];
