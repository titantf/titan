/**
 * Who wants to play what on the website (#1922, #2202), the parts without a
 * page: what the one button does, the lines beside it, the list's filter and
 * which notifications carry a Join button. Pure (bun-tested).
 */
import type {
	InterestedList,
	InterestedState,
} from "@hype/contracts/interested";
import {
	INTERESTED_JOIN_PARAM,
	INTERESTED_MINUTES,
	INTERESTED_MS,
	INTERESTED_NOTICE,
	type InterestedTarget,
	PICK_KINDS,
	type PickKind,
	parseInterested,
} from "@hype/contracts/interested-limits";

import { countLabel } from "@/lib/format";

import { prettyMap } from "../rotation-model";

/** How often an open page asks who wants to play. */
export const INTERESTED_POLL_MS = 15_000;
const MINUTE_MS = 60_000;
/** Empty places drawn beside the faces in the list. */
const PLACES = 3;

type Counted = Pick<InterestedState, "count" | "needed">;

/** Enough players want it: everybody who pressed got the notice. */
export const isEnough = ({ count, needed }: Counted): boolean =>
	count >= needed;

/**
 * What the one button is. want: nobody yet. too: others do. party: a party
 * for it has room. in: the player is on it; the press takes them off, or opens
 * their party. join: enough players. here: they are playing it.
 */
export type WantAct = "here" | "in" | "join" | "party" | "too" | "want";

export function wantAct({
	count,
	needed,
	on,
	party,
}: Pick<InterestedState, "count" | "needed" | "on" | "party">): WantAct {
	if (on === "playing") {
		return "here";
	}
	if (on !== null && on !== "pick") {
		return "in";
	}
	const enough = isEnough({ count, needed });
	// Who pressed waits for the game; anybody else can take the party's place.
	if (on === "pick" && enough) {
		return "join";
	}
	if (party) {
		return "party";
	}
	if (enough) {
		return "join";
	}
	if (on === "pick") {
		return "in";
	}
	return count > 0 ? "too" : "want";
}

/**
 * "2 more needed", beside the faces. Who is playing it already needs nobody:
 * for them it says who else waits for a game.
 */
export function needLine({
	count,
	needed,
	on = null,
}: Counted & Partial<Pick<InterestedState, "on">>): string {
	if (on === "playing") {
		return count === 0
			? "Nobody else is waiting"
			: `${countLabel(count, "player")} waiting to play`;
	}
	if (count >= needed) {
		return "Enough players";
	}
	return count === 0
		? `${countLabel(needed, "player")} needed`
		: `${needed - count} more needed`;
}

/** How it works before the press, and what happens next after it. */
export function helpLine(
	{
		count,
		mine,
		needed,
		until,
	}: Pick<InterestedState, "count" | "mine" | "needed" | "until">,
	now: number
): string {
	const enough = isEnough({ count, needed });
	if (!(mine && until)) {
		return enough
			? "Enough players for a game. Press Join now to play with them."
			: `At ${needed} players, everybody on the list gets a notice with a Join button.`;
	}
	const left = Math.ceil((new Date(until).getTime() - now) / MINUTE_MS);
	const minutes = Math.min(INTERESTED_MINUTES, Math.max(1, left));
	const ends = `Your place ends in ${countLabel(minutes, "minute")}, or when you join or leave a server.`;
	return enough ? ends : `You get a notice at ${needed} players. ${ends}`;
}

/** The players the list does not name. */
export function unnamedLine({
	count,
	hidden,
	people,
}: Pick<InterestedState, "count" | "hidden" | "people">): string | null {
	const more = count - hidden - people.length;
	const parts = [
		more > 0 ? `${more} more` : null,
		hidden > 0 ? countLabel(hidden, "private profile") : null,
	].filter(Boolean);
	return parts.length > 0 ? `And ${parts.join(" and ")}.` : null;
}

/** The hint of the "+2" that stands for players who are not named. */
export const hiddenHint = (hidden: number): string | undefined =>
	hidden > 0 ? `${hidden} with a private profile` : undefined;

/** The empty places after the faces, by number. */
export const emptyPlaces = ({ count, needed }: Counted): number[] =>
	Array.from(
		{ length: Math.min(PLACES, Math.max(0, needed - count)) },
		(_, place) => place
	);

/** The line under the name: "Mission on Decoy", "Record, 32:10 to beat". */
export function kindLine({
	kind,
	map,
	note,
	title = "",
}: Pick<InterestedState, "kind" | "map" | "note"> & {
	title?: string;
}): string {
	switch (kind) {
		case "contract":
			return note || "Contract";
		case "map":
			return "Map";
		case "mission": {
			const on = note || prettyMap(map);
			// "Expert (Decoy)" says its map already.
			return title.endsWith(`(${on})`) ? "Mission" : `Mission on ${on}`;
		}
		case "mode":
			return "Playlist";
		case "record":
			return note ? `Record, ${note}` : "Record";
		default:
			return "Server";
	}
}

/** A filter kept on this device or in a link; null: everything. */
export const readKind = (text: string | null | undefined): PickKind | null =>
	PICK_KINDS.find((kind) => kind === text) ?? null;

/** The filter's chips: the kinds somebody wants, and the one that is on. */
export function kindChips(
	{ items }: InterestedList,
	on: PickKind | null
): { count: number; kind: PickKind }[] {
	return PICK_KINDS.map((kind) => ({
		count: items.filter((item) => item.kind === kind).length,
		kind,
	})).filter(({ count, kind }) => count > 0 || kind === on);
}

/** Something nobody wants yet, as the list has it. */
export const nobodyYet = (
	target: Pick<InterestedState, "map" | "needed" | "note" | "target" | "title">,
	kind: PickKind
): InterestedState => ({
	...target,
	available: true,
	count: 0,
	hidden: 0,
	href: "",
	kind,
	mine: false,
	on: null,
	party: null,
	people: [],
	until: null,
});

export interface Want {
	on: boolean;
	state: InterestedState;
	/** Who presses: their own face goes with the press. */
	steamId: string | null;
}

/**
 * The answer with the player in or out; the server's own names them. Who takes
 * part in another way too (in the queue, through a party) stays counted.
 */
export function withInterest(
	state: InterestedState,
	{ on, steamId }: Pick<Want, "on" | "steamId">
): InterestedState {
	if (state.mine === on) {
		return state;
	}
	if (on) {
		return {
			...state,
			count: state.on === null ? state.count + 1 : state.count,
			mine: true,
			on: state.on ?? "pick",
			until: new Date(Date.now() + INTERESTED_MS).toISOString(),
		};
	}
	const out = { ...state, mine: false, until: null };
	if (state.on !== "pick") {
		return out;
	}
	const people = state.people.filter((player) => player.steamId !== steamId);
	const named = people.length < state.people.length;
	return {
		...out,
		count: Math.max(0, state.count - 1),
		// Not there yet: their press is not answered.
		hidden: Math.min(
			named ? state.hidden : Math.max(0, state.hidden - 1),
			Math.max(0, state.count - 1)
		),
		on: null,
		people,
	};
}

/** The list with one row as it is now; nobody left: the row goes. */
export function withRow(
	list: InterestedList,
	row: InterestedState
): InterestedList {
	const gone = !row.available || (row.count === 0 && row.party === null);
	const known = list.items.some((item) => item.target === row.target);
	if (row.kind === "server" || !(known || !gone)) {
		return list;
	}
	const items = known ? list.items : [row, ...list.items];
	return {
		...list,
		items: items.flatMap((item) => {
			if (item.target !== row.target) {
				return [item];
			}
			return gone ? [] : [row];
		}),
	};
}

/** The list right after the press. */
export function withWant(list: InterestedList, want: Want): InterestedList {
	const row =
		list.items.find((item) => item.target === want.state.target) ?? want.state;
	return withRow(list, withInterest(row, want));
}

interface Notice {
	createdAt: string;
	href: string | null;
	type: string;
}

/** What an "Enough players" notification is about, else null. */
export function noticeTarget({
	href,
	type,
}: Pick<Notice, "href" | "type">): InterestedTarget | null {
	if (type !== INTERESTED_NOTICE) {
		return null;
	}
	const query = new URLSearchParams(href?.split("?")[1]);
	return parseInterested(query.get(INTERESTED_JOIN_PARAM) ?? "");
}

/** An hour later the others are gone: the row is plain history. */
export const isFresh = (
	{ createdAt }: Pick<Notice, "createdAt">,
	now: number
): boolean => now - new Date(createdAt).getTime() < INTERESTED_MS;

/** The playlist a link opens the Play page on, else null. */
export function linkedPlaylist(
	params: Pick<URLSearchParams, "get">
): string | null {
	const target = parseInterested(params.get(INTERESTED_JOIN_PARAM) ?? "");
	return target?.kind === "mode" ? target.playlist : params.get("playlist");
}
