// Public lists of known cheaters in Team Fortress 2 (#2907): staff see which
// players of ours are on one. A note and nothing more: being listed never
// keeps a player out, never bans anyone, and the player is not told.
//
// Only lists that are free and whose licence allows it are read. Steam's own
// ban data is not: its terms only allow asking about a player who asks for it.
//
// Shared by the API (/api/admin/cheater-lists,
// /api/admin/users/:id/cheater-lists) and the staff console.
import { z } from "zod";

export const CHEATER_LIST_IDS = ["tf2-bot-detector", "milenko"] as const;
export type CheaterListId = (typeof CHEATER_LIST_IDS)[number];

export interface CheaterListSource {
	/** The list itself: JSON with `players: [{ steamid, attributes }]`. */
	fileUrl: string;
	id: CheaterListId;
	licence: string;
	name: string;
	/** The page people can read about the list. */
	pageUrl: string;
	/** The last year anyone added to it. */
	updatedYear: number;
}

export const CHEATER_LISTS: readonly CheaterListSource[] = [
	{
		fileUrl:
			"https://raw.githubusercontent.com/PazerOP/tf2_bot_detector/master/staging/cfg/playerlist.official.json",
		id: "tf2-bot-detector",
		licence: "MIT",
		name: "TF2 Bot Detector",
		pageUrl: "https://github.com/PazerOP/tf2_bot_detector",
		updatedYear: 2022,
	},
	{
		fileUrl:
			"https://raw.githubusercontent.com/incontestableness/milenko-lists/master/playerlist.milenko-cumulative.json",
		id: "milenko",
		licence: "Unlicense",
		name: "Milenko's list",
		pageUrl: "https://github.com/incontestableness/milenko-lists",
		updatedYear: 2021,
	},
];

/** The most players GET /api/admin/cheater-lists names; the counts cover all. */
export const LISTED_PLAYERS_SHOWN = 200;
/** "Played lately" on that page. */
export const LISTED_LATELY_DAYS = 30;

const listId = z.enum(CHEATER_LIST_IDS);

export const listedPlayerSchema = z.object({
	avatar: z.string().nullable(),
	/** Banned on titan.tf now. */
	banned: z.boolean(),
	id: z.string(),
	lastPlayedAt: z.string().nullable(),
	/** The lists that name them. */
	lists: z.array(listId),
	name: z.string(),
	steamId: z.string(),
});
export type ListedPlayer = z.infer<typeof listedPlayerSchema>;

/** GET /api/admin/cheater-lists, who played last first. */
export const listedPlayersResponse = z.object({
	counts: z.object({
		/** Players of ours on a list. */
		listed: z.number().int(),
		/** Of those: banned on titan.tf now. */
		listedBanned: z.number().int(),
		/** Of those: played in the last 30 days. */
		listedLately: z.number().int(),
		/** Of those: played in the last 30 days and not banned. */
		listedLatelyNotBanned: z.number().int(),
		/** Of those: played in the last 30 days and on every list. */
		listedLatelyOnAll: z.number().int(),
		/** Everyone who played in the last 30 days. */
		playersLately: z.number().int(),
	}),
	items: z.array(listedPlayerSchema),
	/** Each list, and how many cheaters it names; null: it could not be read. */
	lists: z.array(
		z.object({ entries: z.number().int().nullable(), id: listId })
	),
});
export type ListedPlayersResponse = z.infer<typeof listedPlayersResponse>;

/** GET /api/admin/users/:id/cheater-lists. */
export const playerCheaterListsResponse = z.object({
	/** Whether each list names the player; null: it could not be read. */
	lists: z.array(z.object({ id: listId, listed: z.boolean().nullable() })),
});
export type PlayerCheaterListsResponse = z.infer<
	typeof playerCheaterListsResponse
>;
