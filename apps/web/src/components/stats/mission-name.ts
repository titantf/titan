import { prettyMap } from "@/components/servers/rotation-model";
import { fitTitle } from "@/lib/fit-title";

interface NamedMission {
	map: string;
	name: string;
}

// A map's own mission is called like its map (#2093): then the name is
// written once, "Hellburg", not "Hellburg: Hellburg".

/** "Decoy: Doe's Drill", for a list. */
export function mapThenMission({ map, name }: NamedMission): string {
	const mapName = prettyMap(map);
	return mapName === name ? name : `${mapName}: ${name}`;
}

/** "Doe's Drill (Decoy)", in a sentence. */
export function missionWithMap({ map, name }: NamedMission): string {
	const mapName = prettyMap(map);
	return mapName === name ? name : `${name} (${mapName})`;
}

/**
 * The title of a mission's page: "Doe's Drill (Decoy): MvM records". The map
 * is in it because many maps have a mission called "Expert" or "Advanced".
 */
export function missionTitle(
	mission: NamedMission,
	page: "records" | "run"
): string {
	const name = missionWithMap(mission);
	return fitTitle(
		`${name}: MvM ${page}`,
		`${name}: MvM`,
		`${mission.name}: MvM ${page}`
	);
}
