// "Challenge now" (#1894): the servers a request can get, from the same live
// state, map pools and mission pools the rest of the site reads.
import { EventModel } from "@hype/db";

import { VISIBLE } from "../../events/access";
import { DAY_MS, effectiveEnd } from "../../events/schedule";
import { serverModes } from "../../game/challenges-contracts/game-fit";
import { buildHopList } from "../../game/server-admin/hop";
import { raidServerOf } from "../../legends/raid-schedule";
import { cached } from "../../stats/cache";
import { queuePlaces, stillComing } from "../kept-seats";
import { getServerViews, type ServerView } from "../live";
import { ownSteamIds } from "../live-state/read";
import { loadLive } from "../live-state/store";
import { isWorkshopMap } from "../map-pools/workshop-names";
import {
	allMissionPools,
	allMissions,
	layersOf,
} from "../mission-pools/lookup";
import { playedMissions } from "../mission-pools/resolve";
import { serverStates } from "../mission-pools/states";
import { loadRotations } from "../rotations";
import { listedServerSponsors } from "../sponsored/listed";
import type { ChallengeServer } from "./rules";

export interface WorldServer extends ChallengeServer {
	pingUrl: string;
	region: string;
}
export type World = ReadonlyMap<string, WorldServer>;

/** An event or raid this soon already keeps its server as it is. */
export const EVENT_SOON_MS = 60 * 60_000;
const PLAYS_TTL_MS = 30_000;

const MVM_TAG = "mvm";
const MVM_MAP = /^(mvm|ma)_/i;
const MACHINE_ATTACKS_MAP = /^(mvm_ma|mvm_machine_attacks|ma)_/i;

/**
 * The mode a map runs: on the MvM servers each map's config picks one of the
 * three (`sm_servertype`), elsewhere the server's own modes.
 */
export function modesAt(tags: readonly string[], map: string): string[] {
	if (!tags.some((tag) => tag.toLowerCase() === MVM_TAG)) {
		return serverModes(tags, map).map((mode) => mode.name);
	}
	let name = "Attack on Teufort";
	if (MACHINE_ATTACKS_MAP.test(map)) {
		name = "Machine Attacks";
	} else if (MVM_MAP.test(map)) {
		name = "MvM";
	}
	return [name];
}

interface Plays {
	/** Missions by map, lower case. */
	missions: ReadonlyMap<string, readonly string[]>;
	/** Maps where robots cannot walk: there is nothing to play there. */
	noNav: ReadonlySet<string>;
}

/** The missions each MvM server plays, without the ones it does not have. */
async function readPlays(ids: readonly string[]): Promise<Map<string, Plays>> {
	const [states, known, pools] = await Promise.all([
		serverStates(ids),
		allMissions(),
		allMissionPools(),
	]);
	return new Map(
		ids.map((id): [string, Plays] => {
			const state = states.get(id);
			const missing = new Set(
				state?.load?.missing.map((name) => name.toLowerCase())
			);
			const missions = new Map<string, string[]>();
			const layers = layersOf(pools, id, state?.templateId ?? null);
			for (const { map, name } of playedMissions(known, layers)) {
				const key = map.toLowerCase();
				const list = missions.get(key) ?? [];
				if (!missing.has(name.toLowerCase())) {
					list.push(name);
				}
				missions.set(key, list);
			}
			return [id, { missions, noNav: new Set(state?.load?.noNav) }];
		})
	);
}

/** Servers with an event or raid now or within `EVENT_SOON_MS`. */
async function busyServers(
	views: readonly ServerView[],
	now: Date
): Promise<Set<string>> {
	const events = await EventModel.find({
		...VISIBLE,
		$or: [
			{ endAt: { $gte: now } },
			// All day ones, and those without an end.
			{ startAt: { $gte: new Date(now.getTime() - DAY_MS) } },
		],
		serverIp: { $ne: "" },
		startAt: { $lte: new Date(now.getTime() + EVENT_SOON_MS) },
	})
		.select("endAt serverIp startAt")
		.lean();
	const rows = views.map(({ address, serverId }) => ({
		address,
		name: serverId,
	}));
	return new Set(
		events
			.filter((event) => effectiveEnd(event).getTime() >= now.getTime())
			.flatMap((event) => {
				const ip = event.serverIp.trim();
				const one = raidServerOf(ip, rows);
				// A host without a port can mean any server on it: all are left alone.
				return one
					? [one.name]
					: rows
							.filter((row) => row.address.split(":")[0] === ip)
							.map((row) => row.name);
			})
	);
}

/** Every listed server that is up, open to all and plays something. */
export async function loadWorld(now: Date): Promise<World> {
	const [{ views }, live, rotations, places] = await Promise.all([
		getServerViews(now.getTime(), false),
		loadLive(),
		loadRotations(),
		queuePlaces(now),
	]);
	const open = views.filter(
		({ state, tags }) => state && !state.locked && !tags.includes("idle")
	);
	const mvm = open
		.filter(({ tags }) => tags.includes(MVM_TAG))
		.map((view) => view.serverId)
		.sort();
	const [plays, busy, sponsors] = await Promise.all([
		cached(`servers:challenge:${mvm.join()}`, PLAYS_TTL_MS, () =>
			readPlays(mvm)
		),
		busyServers(open, now),
		listedServerSponsors(
			open.map((view) => view.serverId),
			now.getTime()
		),
	]);
	const names = new Map(
		buildHopList(views, "").servers.map((s) => [s.id, s.name])
	);
	const world = new Map<string, WorldServer>();
	for (const { connectUrl, pingUrl, region, serverId, state, tags } of open) {
		const doc = live.get(serverId);
		// A sponsored server is its sponsor's.
		if (!(state && doc) || sponsors.get(serverId)) {
			continue;
		}
		const playing = new Set(ownSteamIds(doc, now).steamIds);
		const coming = stillComing(places, serverId, playing).length;
		const free =
			state.slots - state.players - state.connecting - (state.reserved ?? 0);
		const its = plays.get(serverId);
		const pool = rotations
			.get(serverId)
			?.groups.flatMap((group) => group.maps) ?? [state.map];
		const maps = [...new Set(pool)].filter(
			(map) => !(isWorkshopMap(map) || its?.noNav.has(map.toLowerCase()))
		);
		const missions = new Map(
			its
				? maps
						.filter((map) => MVM_MAP.test(map))
						.map((map) => {
							const key = map.toLowerCase();
							return [key, its.missions.get(key) ?? []] as const;
						})
				: []
		);
		world.set(serverId, {
			busy: busy.has(serverId),
			connectUrl,
			empty:
				state.players === 0 &&
				state.connecting === 0 &&
				playing.size === 0 &&
				coming === 0,
			// Who loads in may be one of them: that is one seat, not two.
			free: free - Math.max(0, coming - state.connecting),
			full: free <= 0 && state.connecting === 0,
			id: serverId,
			map: state.map,
			maps,
			mission: state.mission,
			missions,
			modesOn: (map) => modesAt(tags, map),
			name: names.get(serverId) ?? state.hostname,
			pingUrl,
			playing,
			region,
		});
	}
	return world;
}
