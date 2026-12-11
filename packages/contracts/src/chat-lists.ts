/**
 * Sort and filter choices of the chat lists (LFG parties, couples, emotes),
 * shared by the server routes and the site controls. Zod-free: client
 * components import it.
 */
import type { ListOption } from "./list-options";

/* ---------------------------------- LFG ---------------------------------- */

export const LFG_SORTS = ["newest", "oldest", "players"] as const;
export type LfgSort = (typeof LFG_SORTS)[number];
export const LFG_SORT_OPTIONS: readonly ListOption<LfgSort>[] = [
	{ label: "Newest", value: "newest" },
	{ label: "Oldest", value: "oldest" },
	{ label: "Most players", value: "players" },
];

/** The tag groups of the party form (`?mode=`): a party with any tag of it. */
export const LFG_MODES = ["casual", "competitive", "mvm", "community"] as const;
export type LfgMode = (typeof LFG_MODES)[number];
export const LFG_MODE_OPTIONS: readonly ListOption<LfgMode>[] = [
	{ label: "Casual", value: "casual" },
	{ label: "Competitive", value: "competitive" },
	{ label: "Mann vs Machine", value: "mvm" },
	{ label: "Community", value: "community" },
];

/** `?voice=`: parties that require voice chat, or that do not. */
export const LFG_VOICES = ["required", "none"] as const;
export type LfgVoice = (typeof LFG_VOICES)[number];
export const LFG_VOICE_OPTIONS: readonly ListOption<LfgVoice>[] = [
	{ label: "Voice required", value: "required" },
	{ label: "No voice", value: "none" },
];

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
