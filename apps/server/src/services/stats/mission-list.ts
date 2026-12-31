// The one list of MvM missions (#4160): the record of each mission and, for a
// player, what they have on it. It counts nothing itself: the records are the
// ones of ./mission-records, the player's side is their book (./mission-book)
// and their place on each board (./player-runs).
import { byText, byValue, sortRows } from "@hype/contracts/list-options";
import { playedMapName } from "@hype/contracts/map-names";
import {
	type BookExtraReason,
	type BookMap,
	type BookMine,
	bookTotals,
	type MissionBook,
} from "@hype/contracts/mission-book";
import { shownTier } from "@hype/contracts/mission-difficulty";
import {
	inMissionState,
	MISSION_LIST_FILTERS,
	MISSION_LIST_RECORDS,
	MISSION_STATES,
	type MissionList,
	type MissionListFacet,
	type MissionListFilter,
	type MissionListGroup,
	type MissionListItem,
	type MissionListMap,
	type MissionListMine,
	type MissionListRecord,
	type MissionListRecords,
	type MissionListSort,
	type MissionState,
} from "@hype/contracts/mission-list";
import {
	type MissionRunMode,
	missionRunMode,
} from "@hype/contracts/mission-runs";
import {
	MISSION_TIME_GROUPS,
	type MissionTimeGroup,
	type MissionTimeMission,
	openingGroup,
} from "@hype/contracts/mission-times";
import {
	MISSION_TIERS,
	type MissionTier,
} from "@hype/contracts/staff-map-pools";
import { GameServerModel } from "@hype/db";

import { liveRows } from "../servers/live-state/read";
import { LISTED_SERVERS } from "../servers/servers-live";
import { cached } from "./cache";
import { extraOf, missionBook } from "./mission-book";
import {
	catalogue,
	mapKey,
	missionId,
	missionRecords,
	type Played,
	playedMissions,
} from "./mission-records";
import { isMissionNamed, missionWords } from "./mission-search";
import { type OwnBoard, playerRuns } from "./player-runs";

/** Maps on a page of the list that is grouped by map. */
export const MISSION_LIST_MAPS = 8;
/** Missions on a page of the one list. */
export const MISSION_LIST_ROWS = 24;
const LIVE_CACHE_MS = 15_000;

export interface MissionsWanted {
	group?: MissionListGroup;
	/** Missions a server with a free place has on now. */
	live?: boolean;
	map?: string;
	mode?: MissionRunMode;
	page?: number;
	/** Words in the names of the mission and its map. */
	q?: string;
	records?: MissionListRecords;
	sort?: MissionListSort;
	tier?: MissionTier;
	waves?: number;
	yours?: MissionState;
}

/** A mission before the choices: with what the filters and orders read. */
interface Row {
	extra?: BookExtraReason;
	mine?: BookMine;
	mission: Pick<
		MissionTimeMission,
		"id" | "map" | "name" | "runs" | "tier" | "waves"
	>;
	/** Absent for one that was first played a moment ago. */
	played?: Played;
}

const modeOf = ({ extended, x1000 }: MissionTimeGroup): MissionRunMode =>
	missionRunMode(x1000, extended);

const groupOf = (mode: MissionRunMode): MissionTimeGroup =>
	MISSION_TIME_GROUPS.find((group) => modeOf(group) === mode) ??
	MISSION_TIME_GROUPS[0];

/* ---------------------------------- live ---------------------------------- */

/**
 * The missions that somebody can join now: a listed server has them on, with a
 * free place. The server cuts the map from the popfile's name, as in
 * `liveMissionNames`.
 */
const liveMissionIds = (): Promise<Set<string>> =>
	cached("mission-list:live", LIVE_CACHE_MS, async () => {
		const [rows, listed, known] = await Promise.all([
			liveRows(),
			GameServerModel.distinct("_id", LISTED_SERVERS),
			catalogue(),
		]);
		const open = new Set(listed.map(String));
		return new Set(
			rows.flatMap(({ connecting, players, slots, ...row }) => {
				const { locked, map, mission, serverId } = row;
				// Who is still connecting has a place too, as in the server list.
				const full = slots > 0 && players + connecting >= slots;
				if (locked || full || mission === "" || !open.has(String(serverId))) {
					return [];
				}
				const whole = missionId({ map, popfile: `${mapKey(map)}_${mission}` });
				return known.has(whole) ? whole : missionId({ map, popfile: mission });
			})
		);
	});

/* ---------------------------------- rows ---------------------------------- */

type Book = Omit<MissionBook, "owner">;

/** Every mission with a page, and what the player has on it. */
async function readRows(book: Book | null): Promise<Row[]> {
	const [records, played] = await Promise.all([
		missionRecords(),
		playedMissions(),
	]);
	const own = new Map(
		book?.maps.flatMap(({ map, missions }) =>
			missions.map((mission) => [mission.id, { ...mission, map }] as const)
		)
	);
	const rows = [...records.values()].map((mission): Row => {
		const extra = extraOf(mission);
		const mine = own.get(mission.id)?.mine;
		return {
			...(extra ? { extra } : {}),
			...(mine ? { mine } : {}),
			mission,
			played: played.get(mission.id),
		};
	});
	for (const [id, { extra, mine, ...mission }] of own) {
		if (!records.has(id)) {
			rows.push({ extra, mine, mission: { ...mission, runs: 0 } });
		}
	}
	return rows;
}

/* --------------------------------- filters -------------------------------- */

type Passes = Record<MissionListFilter, (row: Row, value: string) => boolean>;

const passes = (live: ReadonlySet<string>): Passes => ({
	live: ({ mission }) => live.has(mission.id),
	map: ({ mission }, map) => mission.map === map,
	mode: ({ played }, mode) =>
		played?.best[groupOf(mode as MissionRunMode).best] !== undefined,
	records: ({ mission }, records) => mission.runs > 0 === (records === "with"),
	tier: ({ mission }, tier) => shownTier(mission) === tier,
	waves: ({ mission }, waves) => String(mission.waves) === waves,
	yours: (row, state) => inMissionState(row, state as MissionState),
});

/** The choices of each filter, in the order the page lists them. */
const choicesOf = (
	rows: readonly Row[],
	hasPlayer: boolean
): Record<MissionListFilter, readonly string[]> => ({
	live: ["1"],
	map: [...new Set(rows.map(({ mission }) => mission.map))].sort(
		byText(playedMapName)
	),
	mode: MISSION_TIME_GROUPS.map(modeOf),
	records: MISSION_LIST_RECORDS,
	tier: MISSION_TIERS,
	waves: [...new Set(rows.flatMap(({ mission }) => mission.waves ?? []))]
		.sort((a, b) => a - b)
		.map(String),
	yours: hasPlayer ? MISSION_STATES : [],
});

type Picked = Partial<Record<MissionListFilter, string>>;

const pickedOf = (
	{ live, map, mode, records, tier, waves, yours }: MissionsWanted,
	hasPlayer: boolean
): Picked => ({
	...(live ? { live: "1" } : {}),
	...(map ? { map: mapKey(map) } : {}),
	...(mode ? { mode } : {}),
	...(records ? { records } : {}),
	...(tier ? { tier } : {}),
	...(waves === undefined ? {} : { waves: String(waves) }),
	...(yours && hasPlayer ? { yours } : {}),
});

/** Whether a row passes every choice, or every one but one. */
const fits = (row: Row, picked: Picked, tests: Passes, but?: string) =>
	MISSION_LIST_FILTERS.every((filter) => {
		const value = picked[filter];
		return value === undefined || filter === but || tests[filter](row, value);
	});

/** For each filter what its choices would show, the others left as they are. */
function facetsOf(
	rows: readonly Row[],
	picked: Picked,
	tests: Passes,
	choices: Record<MissionListFilter, readonly string[]>
): MissionList["facets"] {
	const facet = (filter: MissionListFilter): MissionListFacet[] => {
		const left = rows.filter((row) => fits(row, picked, tests, filter));
		return choices[filter].flatMap((value) => {
			const count = left.filter((row) => tests[filter](row, value)).length;
			// The one picked stays, to see and to take off.
			return count > 0 || picked[filter] === value ? [{ count, value }] : [];
		});
	};
	return {
		live: facet("live"),
		map: facet("map"),
		mode: facet("mode"),
		records: facet("records"),
		tier: facet("tier"),
		waves: facet("waves"),
		yours: facet("yours"),
	};
}

/* ---------------------------------- items --------------------------------- */

/** The record of one board; without a mode of the board the page opens with. */
function recordOf(
	{ played }: Row,
	mode: MissionRunMode | undefined
): MissionListRecord | undefined {
	if (!played) {
		return;
	}
	const { best, extended, x1000 } = mode
		? groupOf(mode)
		: openingGroup({
				bestSeconds: null,
				extendedBestSeconds: null,
				extendedX1000BestSeconds: null,
				x1000BestSeconds: null,
				...played.best,
			});
	const seconds = played.best[best];
	const at = played.recordAt[best];
	if (typeof seconds !== "number" || !at) {
		return;
	}
	const stars = played.stars[best];
	return {
		...(played.exact.includes(best) ? { exact: true } : {}),
		...(stars === undefined ? {} : { stars }),
		at: at.toISOString(),
		extended,
		seconds,
		x1000,
	};
}

/**
 * The player's side. With a mode their time and place are the ones there; the
 * stars stay the most of all modes, which is what the chests are for.
 */
function mineOf(
	{ mine, mission }: Row,
	mode: MissionRunMode | undefined,
	boards: ReadonlyMap<string, OwnBoard> | undefined
): MissionListMine | undefined {
	if (!mine) {
		return;
	}
	const { best, ...rest } = mine;
	const group = MISSION_TIME_GROUPS.find((one) =>
		mode
			? modeOf(one) === mode
			: one.extended === best?.extended && one.x1000 === best.x1000
	);
	const board = group && boards?.get(`${mission.id}:${group.best}`);
	if (!(mode && group)) {
		return {
			...mine,
			...(board?.rank === undefined ? {} : { rank: board.rank }),
		};
	}
	if (!board) {
		return rest;
	}
	const { rank, ...own } = board;
	return {
		...rest,
		best: { ...own, extended: group.extended, x1000: group.x1000 },
		...(rank === undefined ? {} : { rank }),
	};
}

function toItem(
	row: Row,
	mode: MissionRunMode | undefined,
	boards: ReadonlyMap<string, OwnBoard> | undefined
): MissionListItem {
	const { id, map, name, tier, waves, runs } = row.mission;
	const mine = mineOf(row, mode, boards);
	const record = recordOf(row, mode);
	return {
		...(row.extra ? { extra: row.extra } : {}),
		...(mine ? { mine } : {}),
		...(record ? { record } : {}),
		id,
		map,
		name,
		runs: mode ? (row.played?.runsOf[groupOf(mode).best] ?? 0) : runs,
		tier,
		waves,
	};
}

/* ---------------------------------- order --------------------------------- */

const byName = byText<MissionListItem>(({ name }) => name);

/** One without what the order asks for comes last; equal ones go by name. */
const ORDERS: Record<
	MissionListSort,
	(a: MissionListItem, b: MissionListItem) => number
> = {
	name: byName,
	newest: byValue(({ record }) => record && Date.parse(record.at)),
	next: byValue(({ mine }) => mine?.next?.at?.gap, true),
	rank: byValue(({ mine }) => mine?.rank, true),
	runs: byValue(({ runs }) => runs),
	stars: byValue(({ mine }) => mine?.stars),
	tier: byValue((item) => MISSION_TIERS.indexOf(shownTier(item)), true),
	time: byValue(({ record }) => record?.seconds, true),
	waves: byValue(({ waves }) => waves, true),
};

function paged<T>(all: readonly T[], wanted: number, size: number) {
	const pages = Math.max(1, Math.ceil(all.length / size));
	const page = Math.min(wanted, pages);
	return { page, pages, shown: all.slice((page - 1) * size, page * size) };
}

/** A map stands where its first mission does; by name, by its own name. */
function byMap(items: readonly MissionListItem[], sort: MissionListSort) {
	const maps = [...Map.groupBy(items, ({ map }) => map)];
	return sort === "name"
		? maps.sort(byText(([map]) => playedMapName(map)))
		: maps;
}

const toMap = (map: string, book: BookMap | undefined): MissionListMap => ({
	chest: book?.chest ?? null,
	map,
	...(book ? { totals: bookTotals([book]) } : {}),
});

/**
 * The missions that fit, a page of them. `steamId`: with what that player has;
 * whether the viewer may see it is up to the route.
 */
export async function missionList(
	wanted: MissionsWanted,
	steamId?: string
): Promise<Omit<MissionList, "own"> & { book: Book | null }> {
	const { group = "map", mode, q, sort = "runs" } = wanted;
	const [book, own, running] = await Promise.all([
		steamId ? missionBook(steamId) : null,
		steamId ? playerRuns(steamId) : null,
		liveMissionIds().catch(() => new Set<string>()),
	]);
	const every = await readRows(book);
	const words = missionWords(q ?? "");
	const rows = q
		? every.filter(({ mission }) => isMissionNamed(mission, words))
		: every;
	const tests = passes(running);
	const picked = pickedOf(wanted, book !== null);
	const items = sortRows(
		rows
			.filter((row) => fits(row, picked, tests))
			.map((row) => toItem(row, mode, own?.boards))
			.sort(byName),
		sort,
		ORDERS
	);
	const answer = {
		book,
		facets: facetsOf(rows, picked, tests, choicesOf(every, book !== null)),
		total: items.length,
	};
	if (group === "none") {
		const { page, pages, shown } = paged(
			items,
			wanted.page ?? 1,
			MISSION_LIST_ROWS
		);
		return { ...answer, items: shown, maps: [], page, pages };
	}
	const { page, pages, shown } = paged(
		byMap(items, sort),
		wanted.page ?? 1,
		MISSION_LIST_MAPS
	);
	const books = new Map(book?.maps.map((one) => [one.map, one]));
	return {
		...answer,
		items: shown.flatMap(([, missions]) => missions),
		maps: shown.map(([map]) => toMap(map, books.get(map))),
		page,
		pages,
	};
}
