// Who wants to play what (titantf/titan#1922, #2202): a player says they would
// play on a server, in a playlist, on a map or an MvM mission, for a contract
// or to beat a record if enough others would. Who waits in the queue for it
// and the members of parties that play it count too. At `needed` players
// everybody who pressed gets one notice with a Join button.
//
// GET  /api/servers/interested?target=       -> InterestedState (public)
// GET  /api/servers/interested/list          -> InterestedList (public)
// POST /api/servers/interested               { target } -> InterestedState
// POST /api/servers/interested/leave         { target } -> InterestedState
// GET  /api/servers/interested/join?target=  -> InterestedJoin (where to go now)
// GET  /api/servers/interested/targets       -> PickTargets (what can be picked)
//      ?for=tiles: only what the tiles of an empty list can show
import { z } from "zod";

import { challengeTargetSchema } from "./challenge-now";
import { flairLoadoutSchema } from "./flair";
import {
	INTERESTED_PEOPLE_MAX,
	INTERESTED_TARGET_MAX,
	PICK_KINDS,
	parseInterested,
} from "./interested-limits";
import { openPartySchema } from "./party";

export * from "./interested-limits";

export const interestedInputSchema = z.object({
	target: z
		.string()
		.max(INTERESTED_TARGET_MAX)
		.refine((key) => parseInterested(key) !== null, "Unknown target"),
});
export type InterestedInput = z.infer<typeof interestedInputSchema>;

export const interestedPersonSchema = z.object({
	avatar: z.string(),
	flair: flairLoadoutSchema.nullable(),
	name: z.string(),
	steamId: z.string(),
});
export type InterestedPerson = z.infer<typeof interestedPersonSchema>;

export const interestedStateSchema = z.object({
	/** False while no server of ours can run it: there is nothing to press. */
	available: z.boolean(),
	/**
	 * Everybody who wants to play it now, each once: who pressed, who waits in
	 * the queue for it, and the members of its parties.
	 */
	count: z.number().int().nonnegative(),
	/** How many of `count` have a private profile: they are never named. */
	hidden: z.number().int().nonnegative(),
	/** Its page on the website; "" when not available. */
	href: z.string(),
	kind: z.enum(["server", ...PICK_KINDS]),
	/** The map whose picture stands for it; "" when there is none. */
	map: z.string(),
	/** Whether the player asking pressed the button themselves. */
	mine: z.boolean(),
	/** With this many players everybody gets the notice. */
	needed: z.number().int().positive(),
	/** A line under the name: the time to beat, a mission's map; else "". */
	note: z.string(),
	/**
	 * How the player asking takes part. pick: they pressed. party: their party
	 * plays it. queue: they wait for a place on a server with it. challenge:
	 * they asked "Challenge now" for it. playing: they are on a server that has
	 * it on. null: not at all.
	 */
	on: z.enum(["pick", "party", "queue", "challenge", "playing"]).nullable(),
	/** A party for it with a free place that the player asking can join. */
	party: openPartySchema.nullable(),
	/** Public profiles alone, who came first first. */
	people: z.array(interestedPersonSchema).max(INTERESTED_PEOPLE_MAX),
	target: z.string(),
	/** Its name; "" when not available. */
	title: z.string(),
	/** ISO time the player's own interest ends; null when `mine` is false. */
	until: z.string().nullable(),
});
export type InterestedState = z.infer<typeof interestedStateSchema>;

export const interestedListSchema = z.object({
	/** What the player asking takes part in, then the fewest still needed. */
	items: z.array(interestedStateSchema),
});
export type InterestedList = z.infer<typeof interestedListSchema>;

export const interestedJoinSchema = z.object({
	/** steam://connect link for `ready`, else "". */
	connectUrl: z.string(),
	/** What to ask "Challenge now" for in `start`, else null. */
	play: challengeTargetSchema.nullable(),
	/** The server of `ready`, else "". */
	server: z.string(),
	/**
	 * ready: go to `server`. starting: another interested player asked for a
	 * server with this. start: no server has it on, "Challenge now" gets one.
	 * full: every server is full. none: nothing to join, or the player is on
	 * it already.
	 */
	state: z.enum(["ready", "starting", "start", "full", "none"]),
	/** The name of what they join; "" for `none`. */
	title: z.string(),
});
export type InterestedJoin = z.infer<typeof interestedJoinSchema>;

/** Something of ours to play, for the pickers and the empty list (#2202). */
export const pickTargetSchema = z.object({
	/** An `interestedKey`. */
	key: z.string(),
	kind: z.enum(PICK_KINDS),
	/** The map whose picture stands for it; "" when there is none. */
	map: z.string(),
	/** A line under the name: the time to beat, a mission's map; else "". */
	note: z.string(),
	title: z.string(),
});
export type PickTarget = z.infer<typeof pickTargetSchema>;

export const pickTargetsSchema = z.object({
	/**
	 * By kind, as in `PICK_KINDS`: the playlists with the most players first,
	 * the records with the most runs first, the rest by name.
	 */
	items: z.array(pickTargetSchema),
	/** Keys of `items` to show while nobody wants anything, one of each kind. */
	tips: z.array(z.string()),
});
export type PickTargets = z.infer<typeof pickTargetsSchema>;

export const pickTargetsQuerySchema = z.object({
	/**
	 * tiles: only `tips` and the first `PICK_TILES` of each kind, for a page
	 * that shows no more. Left out: everything, some 2,400 items.
	 */
	for: z.enum(["tiles"]).optional(),
});
