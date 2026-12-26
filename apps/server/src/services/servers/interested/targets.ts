// Everything a player or a party can pick to play (titantf/titan#2202): the
// playlists that are up, the maps and missions our servers can run, the open
// contracts and the records of those missions.
import type {
	InterestedTarget,
	PickKind,
	PickTarget,
	PickTargets,
} from "@hype/contracts/interested";
import {
	interestedKey,
	parseInterested,
} from "@hype/contracts/interested-limits";
import { mapNames } from "@hype/contracts/map-names";
import { playlistKey } from "@hype/contracts/playlists";

import { cached } from "../../stats/cache";
import {
	missionId,
	missionNamed,
	missionRecords,
} from "../../stats/mission-records";
import {
	type ChallengeServer,
	canRun,
	type Servers,
} from "../challenge-now/rules";
import { openContracts } from "./contracts";
import {
	contractPlace,
	mapsOf,
	onMap,
	openServers,
	openWorld,
	playlistOf,
	recordOf,
} from "./places";

/** What a picker shows may be this old. */
const TTL_MS = 30_000;
const DAY_MS = 24 * 60 * 60_000;

/** Every mission a server can run, once: a map can be on many servers. */
export function missionsOf(
	servers: Iterable<Pick<ChallengeServer, "missions">>
): { map: string; mission: string }[] {
	const found = new Map<string, { map: string; mission: string }>();
	for (const { missions } of servers) {
		for (const [map, names] of missions) {
			for (const mission of names) {
				const key = interestedKey({ kind: "mission", map, mission });
				if (parseInterested(key)) {
					found.set(key, { map, mission });
				}
			}
		}
	}
	return [...found.values()];
}

async function playlists(now: Date): Promise<PickTarget[]> {
	const { servers, views } = await openServers(now);
	const found = new Map<string, PickTarget & { people: number; top: number }>();
	for (const view of views) {
		const server = servers.get(view.serverId);
		if (!server) {
			continue;
		}
		const title = playlistOf(view);
		const key = interestedKey({ kind: "mode", playlist: playlistKey(title) });
		const old = found.get(key);
		const { map, people } = server;
		const busier = !old || people > old.top;
		found.set(key, {
			key,
			kind: "mode",
			map: busier ? map : old.map,
			note: "",
			people: (old?.people ?? 0) + people,
			title: old?.title ?? title,
			top: busier ? people : old.top,
		});
	}
	return [...found.values()]
		.filter(({ key }) => parseInterested(key) !== null)
		.sort((a, b) => b.people - a.people || a.title.localeCompare(b.title))
		.map(({ key, kind, map, title }) => ({ key, kind, map, note: "", title }));
}

const byTitle = (a: PickTarget, b: PickTarget) =>
	a.title.localeCompare(b.title) || a.map.localeCompare(b.map);

function mapTargets(world: Servers): PickTarget[] {
	const maps = [...mapsOf(world)];
	const titles = mapNames(maps.map(([, map]) => map));
	return maps
		.filter(
			([name, map]) =>
				parseInterested(interestedKey({ kind: "map", map: name })) !== null &&
				canRun(world, onMap(map))
		)
		.map(
			([name, map]): PickTarget => ({
				key: interestedKey({ kind: "map", map: name }),
				kind: "map",
				map,
				note: "",
				title: titles.get(map) ?? map,
			})
		)
		.sort(byTitle);
}

/** The missions by name, and those with a time to beat, most played first. */
async function missionTargets(
	world: Servers
): Promise<{ missions: PickTarget[]; records: PickTarget[] }> {
	const played = await missionRecords();
	const titles = mapNames(mapsOf(world).values());
	const found = await Promise.all(
		missionsOf(world.values()).map(async ({ map, mission }) => {
			const [{ name }, record] = await Promise.all([
				missionNamed({ map, popfile: mission }),
				recordOf(map, mission),
			]);
			return {
				map,
				mission,
				note: titles.get(map) ?? "",
				record,
				runs: played.get(missionId({ map, popfile: mission }))?.runs ?? 0,
				title: name,
			};
		})
	);
	const missions = found
		.map(
			({ map, mission, note, title }): PickTarget => ({
				key: interestedKey({ kind: "mission", map, mission }),
				kind: "mission",
				map,
				note,
				title,
			})
		)
		.sort(byTitle);
	const records = found
		.sort((a, b) => b.runs - a.runs || a.title.localeCompare(b.title))
		.flatMap(({ map, mission, record, title }): PickTarget[] =>
			record
				? [
						{
							key: interestedKey({ kind: "record", map, mission }),
							kind: "record",
							map,
							note: record,
							title,
						},
					]
				: []
		);
	return { missions, records };
}

/** The group contracts, the community's goal, then the market. */
async function contractTargets(
	world: Servers,
	now: Date
): Promise<PickTarget[]> {
	return [...(await openContracts(now))].flatMap(
		([contractId, contract]): PickTarget[] => {
			const target: InterestedTarget = { contractId, kind: "contract" };
			const place = contractPlace(contract, world);
			return place
				? [
						{
							key: interestedKey(target),
							kind: "contract",
							map: place.map,
							note: place.note,
							title: place.title,
						},
					]
				: [];
		}
	);
}

/** One of each kind for an empty list, other maps and missions every day. */
export function tipsOf(items: readonly PickTarget[], now: Date): string[] {
	const day = Math.floor(now.getTime() / DAY_MS);
	const pick = (kind: PickKind, daily: boolean) => {
		const list = items.filter((item) => item.kind === kind);
		return list[daily ? day % list.length : 0]?.key ?? [];
	};
	return [
		pick("mode", false),
		pick("mission", true),
		pick("contract", false),
		pick("map", true),
		pick("record", false),
	].flat();
}

/**
 * By kind: the playlists with the most players first, the records with the
 * most runs first, the rest by name.
 */
export const pickTargets = (now = new Date()): Promise<PickTargets> =>
	cached("servers:interested:targets", TTL_MS, async () => {
		const world = await openWorld(now);
		const [modes, { missions, records }, contracts] = await Promise.all([
			playlists(now),
			missionTargets(world),
			contractTargets(world, now),
		]);
		const items = [
			...modes,
			...mapTargets(world),
			...missions,
			...contracts,
			...records,
		];
		return { items, tips: tipsOf(items, now) };
	});
