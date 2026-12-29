"use client";

// What every card of the Mission Maker reads about the mission as a whole
// (#1303): its checks, what in it needs Rafmod, the templates its robots can
// use and the spawn points it names, so a card far down needs no long line of props.

import type { RafmodUse } from "@hype/contracts/mvm/rafmod-use";
import { withUnknownKeys } from "@hype/contracts/mvm/unknown-keys";
import { useQuery } from "@tanstack/react-query";
import { createContext, useContext, useMemo } from "react";

import type { KvNode } from "@/lib/mvm/keyvalues";
import { type Mission, newMission } from "@/lib/mvm/mission";
import {
	type Check,
	checkMission,
	errorsFirst,
} from "@/lib/mvm/mission-checks";
import { loadMapPlaces, placeChecks } from "@/lib/mvm/names/name-checks";
import { usesOf } from "@/lib/mvm/rafmod-need";

/** The spawn points most maps have, by the name mappers give them. */
const USUAL_POINTS = [
	"spawnbot",
	"spawnbot_left",
	"spawnbot_right",
	"spawnbot_flank",
	"spawnbot_giant",
	"spawnbot_invasion",
	"spawnbot_lower",
	"spawnbot_upper",
	"spawnbot_mission_sniper",
	"spawnbot_mission_spy",
	"spawnbot_mission_sentrybuster",
] as const;

interface MissionScene {
	checks: readonly Check[];
	mission: Mission;
	/** Every use of something only Rafmod reads, with its place. */
	rafmod: readonly RafmodUse[];
	spawnPoints: readonly string[];
	templates: readonly KvNode[];
}

const Scene = createContext<MissionScene>({
	checks: [],
	mission: newMission(),
	rafmod: [],
	spawnPoints: USUAL_POINTS,
	templates: [],
});

export const MissionSceneProvider = Scene.Provider;

export const useMissionScene = () => useContext(Scene);

export function useSceneOf(mission: Mission): MissionScene {
	const { map } = mission;
	const { data: places } = useQuery({
		queryFn: () => loadMapPlaces(map),
		queryKey: ["mvm", "places", map],
		staleTime: Number.POSITIVE_INFINITY,
		// Sets cannot be merged with an older answer.
		structuralSharing: false,
	});
	return useMemo(() => {
		const named = [
			...mission.waves.flatMap((wave) => wave.spawns),
			...mission.missions,
		].flatMap(({ where }) => where);
		return {
			checks: errorsFirst([
				...withUnknownKeys(mission, checkMission(mission)),
				...(places ? placeChecks(mission, places) : []),
			]),
			mission,
			rafmod: usesOf(mission),
			spawnPoints: [...new Set([...USUAL_POINTS, ...named])],
			templates: mission.templates,
		};
	}, [mission, places]);
}
