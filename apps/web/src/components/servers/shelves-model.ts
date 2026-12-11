/**
 * The lobby's shelves: the rows of server cards a player browses sideways,
 * each only when it has servers, in the order the page shows them. Pure
 * (bun-tested in shelves-model.test.ts); the page passes rows already
 * narrowed to the picked place and region.
 */
import { countLabel } from "@/lib/format";
import type { Row, SortKey } from "./browser-model";
import { NO_FILTERS, visibleRows } from "./browser-model";
import type { ModeKey } from "./modes";
import { MODES } from "./modes";
import {
	isAlmostFull,
	isOnline,
	needsPlayers,
	playersToStart,
	seated,
} from "./server-status";

export type ShelfKey =
	| "jump"
	| "popular"
	| "almostFull"
	| "seeding"
	| `mode-${ModeKey}`
	| "close"
	| "quiet";

export interface Shelf {
	key: ShelfKey;
	/** One line under the title: why these servers. */
	note: string;
	rows: Row[];
	title: string;
}

/** Cards a shelf holds before it stops (the dense list has every server). */
export const SHELF_MAX = 12;

const joinable = (row: Row) =>
	(row.occupancy === "open" || row.occupancy === "quiet") &&
	!row.server.state?.locked;
/** One of the dense list's own orders (browser-model), "best for you" by default. */
const ordered = (rows: readonly Row[], sort: SortKey = "best") =>
	visibleRows(rows, { ...NO_FILTERS, sort });

/**
 * Jump back in: the server you are on now, then your favourites in the order
 * you saved them (newest first), the ones that are up before the ones that
 * are not. The API knows favourites and where you play right now; it keeps
 * no history of the servers you played on before.
 */
export function jumpBackIn(
	rows: readonly Row[],
	favorites: readonly string[],
	playingOn: string | null
): Row[] {
	const byId = new Map(rows.map((r) => [r.server.serverId, r]));
	const ids = [...new Set([playingOn, ...favorites])].filter(
		(id): id is string => Boolean(id)
	);
	const picked = ids.flatMap((id) => byId.get(id) ?? []);
	return [...picked.filter(isOnline), ...picked.filter((r) => !isOnline(r))];
}

/** Online servers by mode, busiest mode first; MvM only when people play it. */
export function modeGroups(
	rows: readonly Row[]
): { key: ModeKey; label: string; players: number; rows: Row[] }[] {
	const groups = MODES.map((mode) => {
		const of = rows.filter((r) => isOnline(r) && r.mode.key === mode.key);
		return {
			key: mode.key,
			label: mode.label,
			players: of.reduce((n, r) => n + seated(r), 0),
			rows: of,
		};
	}).filter((g) => g.rows.length > 0 && (g.key !== "mvm" || g.players > 0));
	return groups.sort((a, b) => b.players - a.players);
}

export function lobbyShelves(
	rows: readonly Row[],
	{
		favorites = [],
		playingOn = null,
	}: { favorites?: readonly string[]; playingOn?: string | null } = {}
): Shelf[] {
	const up = rows.filter(isOnline);
	const shelves: Shelf[] = [
		{
			key: "jump",
			note: "Your favourites and where you are playing",
			rows: jumpBackIn(rows, favorites, playingOn),
			title: "Jump back in",
		},
		{
			key: "popular",
			note: "Most people on them right now",
			rows: ordered(
				up.filter((r) => r.humans > 0),
				"players"
			),
			title: "Popular right now",
		},
		{
			key: "almostFull",
			note: "Get in before the last seats go",
			rows: ordered(
				up.filter((r) => isAlmostFull(r) && !r.server.state?.locked),
				"players"
			).sort((a, b) => a.slots - seated(a) - (b.slots - seated(b))),
			title: "Almost full",
		},
		{
			key: "seeding",
			note: "A few more players start the game, with 50% more XP while it fills",
			rows: up
				.filter(needsPlayers)
				.sort((a, b) => playersToStart(a) - playersToStart(b)),
			title: "Needs players",
		},
	];
	const groups = modeGroups(up);
	// One mode only: its shelf would repeat "Popular right now".
	if (groups.length > 1) {
		for (const g of groups) {
			shelves.push({
				key: `mode-${g.key}`,
				note:
					g.players > 0
						? `${g.players} playing`
						: `${countLabel(g.rows.length, "server")}, nobody on yet`,
				rows: ordered(g.rows),
				title: g.label,
			});
		}
	}
	shelves.push(
		{
			key: "close",
			note: "Lowest ping from your connection",
			rows: ordered(
				up.filter((r) => joinable(r) && r.ping.state === "ok"),
				"ping"
			),
			title: "Close to you",
		},
		{
			key: "quiet",
			note: "Up and empty: start one with friends",
			rows: ordered(up.filter((r) => r.occupancy === "quiet" && joinable(r))),
			title: "Quiet",
		}
	);
	return shelves
		.map((s) => ({ ...s, rows: s.rows.slice(0, SHELF_MAX) }))
		.filter((s) => s.rows.length > 0);
}
