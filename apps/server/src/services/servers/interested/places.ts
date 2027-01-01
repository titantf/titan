// What a target is right now (titantf/titan#1922, #2202), from the same live
// state the server list, the queue and "Challenge now" read: its name, the
// servers that have it on, and what "Challenge now" is asked for when none
// has.
import {
	INTERESTED_JOIN_PARAM,
	INTERESTED_NEEDED,
	type InterestedTarget,
	interestedKey,
	MVM_TEAM,
} from "@hype/contracts/interested";
import {
	namedModes,
	type PlaceTarget,
	ruleTarget,
	type Place as Spot,
} from "@hype/contracts/law-fit";
import { mapNames, missionWithMap } from "@hype/contracts/map-names";
import {
	type MissionTimeMission,
	openingGroup,
} from "@hype/contracts/mission-times";
import {
	isTeamTarget,
	PARTY_MAX,
	partySize,
} from "@hype/contracts/party-limits";
import {
	MACHINE_ATTACKS,
	playlistKey,
	playlistOwnName,
} from "@hype/contracts/playlists";

import { cached } from "../../stats/cache";
import {
	missionId,
	missionNamed,
	missionRecords,
} from "../../stats/mission-records";
import {
	type ChallengeServer,
	canRun,
	isOn,
	placeNow,
	placesOf,
	runsNow,
	type Servers,
} from "../challenge-now/rules";
import { loadWorld } from "../challenge-now/world";
import type { ServerView } from "../live";
import { loadQueueWorld, mostSeats } from "../queue/world";
import { findContract, type WantedContract } from "./contracts";

/** A list of players asks about the same servers: they are read this often. */
const TTL_MS = 5000;
/** Everybody's list and every party ask for the same few targets. */
const PLACE_TTL_MS = 3000;
/** A page that only shows a place may show it as it was this long ago. */
const SHOWN_STALE_MS = 30_000;

export type JoinServer = Pick<
	ChallengeServer,
	"connectUrl" | "free" | "id" | "name" | "playing"
>;

export interface Place {
	/** Its page on the website. */
	href: string;
	/** The map whose picture stands for it: where most players are now. */
	map: string;
	/** Players that start it: everybody gets the notice at this many. */
	needed: number;
	/** A line under the name: the time to beat, a mission's map; else "". */
	note: string;
	/** What "Challenge now" is asked for; null: it cannot start this. */
	play: PlaceTarget | null;
	/** Where it is on now. */
	servers: readonly JoinServer[];
	/** The most players of a party for it. */
	size: number;
	title: string;
	/** A contract that counts nearly everywhere: any server will do. */
	wide: boolean;
}

/** The playlist of a server on the website (web: playlist-model.ts). */
export function playlistOf({
	state,
	tags,
}: Pick<ServerView, "tags"> & {
	state: Pick<NonNullable<ServerView["state"]>, "hostname" | "mission"> | null;
}): string {
	const own = tags.map((tag) => tag.toLowerCase());
	const mission = (state?.mission ?? "").toLowerCase();
	const attacks =
		own.includes("machineattacks") ||
		(!own.includes("mvm") && mission.includes("machineattacks"));
	return attacks ? MACHINE_ATTACKS : playlistOwnName(state?.hostname ?? "");
}

/** The servers a player can queue for, each with the file name of its map. */
export const openServers = (now: Date) =>
	cached("servers:interested:open", TTL_MS, async () => {
		const { servers: queue, views } = await loadQueueWorld(now);
		const servers = new Map(
			views.flatMap(({ serverId, state }) => {
				const server = queue.get(serverId);
				return server && state
					? [[serverId, { ...server, map: state.map }] as const]
					: [];
			})
		);
		return { servers, views };
	});

/** The servers that can change to something, with what each can run. */
export const openWorld = (now: Date) =>
	cached("servers:interested:world", TTL_MS, () => loadWorld(now));

/** The link of a notice: the Play page takes the player there from it. */
export const joinHref = (key: string) =>
	`/servers?${INTERESTED_JOIN_PARAM}=${encodeURIComponent(key)}`;

const pad = (n: number) => String(n).padStart(2, "0");

/** "9:41" or "1:02:09". */
export function clockText(time: number): string {
	const all = Math.floor(time);
	const hours = Math.floor(all / 3600);
	const minutes = Math.floor(all / 60) % 60;
	const seconds = pad(all % 60);
	return hours > 0
		? `${hours}:${pad(minutes)}:${seconds}`
		: `${minutes}:${seconds}`;
}

const sizesOf = (target: InterestedTarget) => ({
	// A playlist fills up like any server: its team comes together there.
	needed:
		isTeamTarget(target) && target.kind !== "mode"
			? MVM_TEAM
			: INTERESTED_NEEDED,
	size: partySize(target),
});

/** Every place of ours that counts for it, as it is on or could be. */
const spotsOf = (world: Servers, play: PlaceTarget): Spot[] =>
	[...world.values()].flatMap((server) => [
		...(runsNow(server, play) ? [placeNow(server)] : []),
		...placesOf(server, play),
	]);

const busiest = <T extends JoinServer>(servers: readonly T[]): T | undefined =>
	[...servers].sort((a, b) => b.playing.size - a.playing.size)[0];

/** The map of the busiest server that has it on, else the first it is on. */
function pictureOf(world: Servers, play: PlaceTarget): string {
	const on = busiest(
		[...world.values()].filter((server) => runsNow(server, play))
	);
	return (on ? placeNow(on).map : spotsOf(world, play)[0]?.map) ?? "";
}

/** One map, with any mission and in any mode. */
export const onMap = (map: string): PlaceTarget => ({
	gamemodes: { any: [], none: [] },
	kind: "rule",
	maps: { any: [{ match: "exact", pattern: map }], none: [] },
});

/** The maps our servers can change to, by their name in lower case. */
export function mapsOf(world: Servers): Map<string, string> {
	const maps = new Map<string, string>();
	for (const server of world.values()) {
		for (const map of [placeNow(server).map, ...server.maps]) {
			const key = map.toLowerCase();
			maps.set(key, maps.get(key) ?? map);
		}
	}
	return maps;
}

/** Any map, with any mission and in any mode. */
const ANYWHERE: PlaceTarget = {
	gamemodes: { any: [], none: [] },
	kind: "rule",
	maps: { any: [], none: [] },
};

/**
 * The maps `canRun` says yes to, by their name in lower case. In one go: to
 * ask it for every map compares each with all maps of all servers.
 */
export const playableMaps = (world: Servers): Set<string> =>
	new Set(spotsOf(world, ANYWHERE).map(({ map }) => map.toLowerCase()));

async function mapPlace(
	target: Extract<InterestedTarget, { kind: "map" }>,
	now: Date
): Promise<Place | null> {
	const world = await openWorld(now);
	const maps = mapsOf(world);
	const map = maps.get(target.map);
	if (!map) {
		return null;
	}
	const play = onMap(map);
	return canRun(world, play)
		? {
				...sizesOf(target),
				href: `/maps/${encodeURIComponent(map)}`,
				map,
				note: "",
				play,
				servers: [...world.values()].filter((server) => runsNow(server, play)),
				title: mapNames(maps.values()).get(map) ?? map,
				wide: false,
			}
		: null;
}

/** The time to beat, in the group its page opens with; null without one. */
export function recordNote(
	found: MissionTimeMission | undefined
): string | null {
	const group = found && openingGroup(found);
	const seconds = found && group && found[group.best];
	if (!(group && seconds)) {
		return null;
	}
	const how = group.best === "bestSeconds" ? "" : `, ${group.label}`;
	return `${clockText(seconds)} to beat${how}`;
}

async function missionPlace(
	target: Extract<InterestedTarget, { kind: "mission" | "record" }>,
	now: Date
): Promise<Place | null> {
	const { kind, map, mission } = target;
	const world = await openWorld(now);
	const play = { kind: "mission", map, mission } as const;
	if (!canRun(world, play)) {
		return null;
	}
	const [{ id, name }, records] = await Promise.all([
		missionNamed({ map, popfile: mission }),
		kind === "record" ? missionRecords() : null,
	]);
	const record = recordNote(records?.get(missionId({ map, popfile: mission })));
	if (kind === "record" && !record) {
		return null;
	}
	return {
		...sizesOf(target),
		href: `/missions/${encodeURIComponent(id)}`,
		map,
		note: record ?? mapNames(mapsOf(world).values()).get(map) ?? "",
		play,
		servers: [...world.values()].filter((server) => isOn(server, map, mission)),
		title: missionWithMap({ map, name }),
		wide: false,
	};
}

const wideOf = (filters: WantedContract["filters"]): PlaceTarget | null => {
	const any = filters.find(
		({ gamemodes, maps }) =>
			(maps?.any ?? []).length === 0 && namedModes(gamemodes?.any).length === 0
	);
	return any
		? {
				gamemodes: { any: [], none: [...(any.gamemodes?.none ?? [])] },
				kind: "rule",
				maps: { any: [], none: [] },
			}
		: null;
};

/** Where a contract counts, from its first task that some server can run. */
export function contractPlace(
	{ filters, href, note, serverId, title }: WantedContract,
	world: Servers
): Place | null {
	const names = { href, note, title };
	const only = serverId === null ? null : world.get(serverId);
	if (only !== null) {
		return only
			? {
					...names,
					map: placeNow(only).map,
					needed: INTERESTED_NEEDED,
					play: null,
					servers: [only],
					size: PARTY_MAX,
					wide: false,
				}
			: null;
	}
	const certain = filters
		.flatMap((filter) => ruleTarget(filter) ?? [])
		.find((target) => canRun(world, target));
	const play = certain ?? wideOf(filters);
	if (!(play && canRun(world, play))) {
		return null;
	}
	const robots =
		certain !== undefined &&
		spotsOf(world, play).every(({ map }) =>
			isTeamTarget({ kind: "map", map: map.toLowerCase() })
		);
	return {
		...names,
		map: pictureOf(world, play),
		needed: robots ? MVM_TEAM : INTERESTED_NEEDED,
		play,
		servers: [...world.values()].filter((server) => runsNow(server, play)),
		size: robots ? MVM_TEAM : PARTY_MAX,
		wide: certain === undefined,
	};
}

async function serverPlace(
	target: Extract<InterestedTarget, { kind: "server" }>,
	now: Date
): Promise<Place | null> {
	const { servers } = await openServers(now);
	const server = servers.get(target.serverId);
	return server
		? {
				...sizesOf(target),
				href: `/servers/${server.id}`,
				map: server.map,
				note: "",
				play: null,
				servers: [server],
				title: server.name,
				wide: false,
			}
		: null;
}

async function playlistPlace(
	target: Extract<InterestedTarget, { kind: "mode" }>,
	now: Date
): Promise<Place | null> {
	const { servers, views } = await openServers(now);
	const names = views
		.filter((view) => servers.has(view.serverId))
		.map((view) => ({ id: view.serverId, name: playlistOf(view) }))
		.filter(({ name }) => playlistKey(name) === target.playlist);
	const [first] = names;
	const on = names.flatMap(({ id }) => servers.get(id) ?? []);
	return first
		? {
				...sizesOf(target),
				href: `/servers?playlist=${target.playlist}`,
				map: [...on].sort((a, b) => b.people - a.people)[0]?.map ?? "",
				note: "",
				play: null,
				servers: on,
				title: first.name,
				wide: false,
			}
		: null;
}

/** A party for one server is never larger than what that server can seat. */
export const seatedOn = (place: Place, seats: number): Place => ({
	...place,
	size: Math.min(place.size, seats),
});

const onServer = async (
	place: Place | null,
	serverId: string | null
): Promise<Place | null> =>
	place && serverId ? seatedOn(place, await mostSeats([serverId])) : place;

async function readPlace(
	target: InterestedTarget,
	now: Date
): Promise<Place | null> {
	switch (target.kind) {
		case "server":
			return await onServer(await serverPlace(target, now), target.serverId);
		case "mode":
			return await playlistPlace(target, now);
		case "map":
			return await mapPlace(target, now);
		case "contract": {
			const [contract, world] = await Promise.all([
				findContract(target.contractId, now),
				openWorld(now),
			]);
			return (
				contract &&
				(await onServer(contractPlace(contract, world), contract.serverId))
			);
		}
		default:
			return await missionPlace(target, now);
	}
}

/** What a target is now, or null when none of our servers has or can run it. */
export const findPlace = (
	target: InterestedTarget,
	now: Date
): Promise<Place | null> =>
	cached(
		`servers:interested:place:${interestedKey(target)}`,
		PLACE_TTL_MS,
		() => readPlace(target, now)
	);

/**
 * The same for a page that only shows it: the last answer comes at once while
 * the place is read again. To work one out can read every server, mission and
 * mission pool, and an open party asks every few seconds (#4614). Whoever goes
 * there is sent by `findPlace`.
 */
export const shownPlace = (
	target: InterestedTarget,
	now: Date
): Promise<Place | null> =>
	cached(
		`servers:interested:shown:${interestedKey(target)}`,
		PLACE_TTL_MS,
		() => findPlace(target, now),
		SHOWN_STALE_MS
	);

/**
 * Whether the player plays it right now. A contract that counts nearly
 * everywhere is never "on": they can always want company for it.
 */
export const isPlaying = (
	{ servers, wide }: Pick<Place, "servers" | "wide">,
	steamId: string
): boolean => !wide && servers.some((server) => server.playing.has(steamId));
