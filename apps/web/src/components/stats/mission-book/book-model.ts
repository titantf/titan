// The search, filter and sort of the MvM Book (#4074), and which of its
// missions a server plays now. Pure: tested in book-model.test.ts.
import {
	BOOK_MOST_STARS,
	BOOK_STARS,
	type BookMap,
	type BookMission,
	bookTotals,
	type MissionBookTotals,
} from "@hype/contracts/mission-book";
import { bareMap } from "@hype/contracts/server-rotation-rules";
import { defineList, oneOf } from "@hype/ui/lib/list-memory";

import { pickJoinServer } from "@/components/map-db/detail/view-model";
import type { ServerView } from "@/components/servers/types";

export const BOOK_STATES = [
	"unfinished",
	"stars",
	"chests",
	"complete",
] as const;
export type BookState = (typeof BOOK_STATES)[number];

export const BOOK_STATE_NAMES: Readonly<Record<BookState, string>> = {
	chests: "Chests missing",
	complete: "Complete",
	stars: "Not 5 stars yet",
	unfinished: "Not finished",
};

export const BOOK_SORTS = ["map", "next", "done", "chest"] as const;
export type BookSort = (typeof BOOK_SORTS)[number];

export const BOOK_SORT_NAMES: Readonly<Record<BookSort, string>> = {
	chest: "Closest to the map chest",
	done: "Most finished first",
	map: "Map (A to Z)",
	next: "Closest to the next star",
};

interface BookChoices {
	sort: BookSort;
	state: BookState | "";
}

const bookList = (key: string, notKept: "state"[]) =>
	defineList<BookChoices>(
		key,
		{ sort: oneOf(BOOK_SORTS, "map"), state: oneOf(["", ...BOOK_STATES], "") },
		{ notKept }
	);

/** What your own book keeps for the next visit (#1623). */
export const MVM_BOOK_LIST = bookList("mvm-book", []);
/** On a profile only the sort is kept, as in the Collection Book. */
export const PROFILE_MVM_BOOK_LIST = bookList("profile-mvm-book", ["state"]);

export interface BookQuery extends BookChoices {
	search: string;
}

/** Finished with 5 stars and all four star chests. */
export const isComplete = ({ mine }: Pick<BookMission, "mine">): boolean =>
	mine?.finished === true &&
	mine.stars >= BOOK_MOST_STARS &&
	mine.paid.length >= BOOK_STARS.length;

/** A mission that does not count shows only without a filter. */
export function inState(
	{ extra, mine }: Pick<BookMission, "extra" | "mine">,
	state: BookState | ""
): boolean {
	if (state === "") {
		return true;
	}
	if (extra) {
		return false;
	}
	if (state === "unfinished") {
		return !mine?.finished;
	}
	if (state === "stars") {
		return (mine?.stars ?? 0) < BOOK_MOST_STARS;
	}
	return state === "complete"
		? isComplete({ mine })
		: (mine?.paid.length ?? 0) < BOOK_STARS.length;
}

/** How many missions each filter shows. */
export const stateCounts = (maps: readonly BookMap[]) =>
	BOOK_STATES.map((value) => ({
		count: maps.reduce(
			(sum, { missions }) =>
				sum + missions.filter((mission) => inState(mission, value)).length,
			0
		),
		value,
	}));

export interface ShownMap {
	book: BookMap;
	/** What the search and the filter leave of it. */
	missions: readonly BookMission[];
	name: string;
	/** Of the whole map. */
	totals: MissionBookTotals;
}

/** By its name, or by its file, typed with or without the lines. */
const says = (file: string, name: string, wanted: string): boolean =>
	[file, file.replaceAll("_", " "), name.toLowerCase()].some((text) =>
		text.includes(wanted)
	);

const gapOf = ({ mine }: BookMission): number =>
	mine?.next?.at?.gap ?? Number.POSITIVE_INFINITY;

/** The map's first mission to the next star; the shown ones are in order. */
const closest = ({ missions }: ShownMap): number =>
	Math.min(...missions.map(gapOf));

const finishedShare = ({ totals: { missions } }: ShownMap): number =>
	missions.of > 0 ? missions.done / missions.of : 0;

const chestLeft = ({ book: { chest } }: ShownMap): number =>
	chest && !chest.earned ? chest.left : Number.POSITIVE_INFINITY;

/** Lowest first; two without a number are equal. */
const low = (a: number, b: number): number => (a === b ? 0 : a - b);

const ORDERS: Record<BookSort, (a: ShownMap, b: ShownMap) => number> = {
	chest: (a, b) => low(chestLeft(a), chestLeft(b)),
	done: (a, b) =>
		finishedShare(b) - finishedShare(a) ||
		b.totals.starChests.done - a.totals.starChests.done,
	map: () => 0,
	next: (a, b) => low(closest(a), closest(b)),
};

const names = new Intl.Collator("en", { numeric: true });

/** The maps with a mission that passes, in order. */
export function bookMaps(
	maps: readonly BookMap[],
	{ search, sort, state }: BookQuery,
	nameOf: (map: string) => string
): ShownMap[] {
	const wanted = search.trim().toLowerCase();
	const shown = maps.flatMap((book): ShownMap[] => {
		const name = nameOf(book.map);
		const whole = wanted === "" || says(book.map, name, wanted);
		const missions = book.missions.filter(
			(mission) =>
				inState(mission, state) &&
				(whole || says(mission.id, mission.name, wanted))
		);
		if (missions.length === 0) {
			return [];
		}
		if (sort === "next") {
			missions.sort((a, b) => low(gapOf(a), gapOf(b)));
		}
		return [{ book, missions, name, totals: bookTotals([book]) }];
	});
	const order = ORDERS[sort];
	return shown.sort((a, b) => order(a, b) || names.compare(a.name, b.name));
}

/**
 * Whether a server plays this mission. The game cuts a long map name off, and
 * its map can have the mission's name in it: `mvm_a_adv_b`, mission `adv_b`.
 */
function plays(
	{ state }: Pick<ServerView, "state">,
	map: string,
	id: string
): boolean {
	const mission = state?.mission.toLowerCase();
	if (!(state && mission)) {
		return false;
	}
	const running = bareMap(state.map).toLowerCase();
	return (
		(id === mission || id === `${map}_${mission}`) &&
		(running === map || (running !== "" && id.startsWith(running)))
	);
}

/** The server to join for each mission that is played now. */
export function liveMissions(
	maps: readonly BookMap[],
	servers: readonly ServerView[]
): ReadonlyMap<string, ServerView> {
	const running = servers.filter(({ tags }) => tags.includes("mvm"));
	const live = new Map<string, ServerView>();
	for (const { map, missions } of running.length > 0 ? maps : []) {
		for (const { id } of missions) {
			const server = pickJoinServer(
				running.filter((one) => plays(one, map, id))
			);
			if (server) {
				live.set(id, server);
			}
		}
	}
	return live;
}
