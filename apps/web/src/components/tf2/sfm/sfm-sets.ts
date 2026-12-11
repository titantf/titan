// Where a film is shot: a spot in a real TF2 map (from the stage's map
// index), or a studio set, a painted backdrop with its own light. Both are a
// Stand, so the call sheet, the reel and the scene treat them alike.
// No React here.

import type {
	LightId,
	MapInfo,
	SceneBackground,
	SceneMap,
} from "@hype/tf-stage";

export interface Stand {
	/** Behind the merc. A map's sky covers it once the map is in. */
	background: Extract<SceneBackground, { kind: "gradient" }>;
	id: string;
	light: LightId;
	/** The TF2 map and spot, or null for a studio set. */
	map: SceneMap | null;
	/** "2Fort, Bridge" or "Dusk". */
	name: string;
	/** The spot's own name, or the set's: what its tile says. */
	place: string;
	/** A CSS background for the stand's tile and the reel's frames. */
	swatch: string;
}

function studio(
	id: string,
	name: string,
	light: LightId,
	top: string,
	bottom: string
): Stand {
	return {
		background: { bottom, kind: "gradient", top },
		id,
		light,
		map: null,
		name,
		place: name,
		swatch: `linear-gradient(${top}, ${bottom})`,
	};
}

const NOON = studio("noon", "Noon", "noon", "#8fc0df", "#e2c79b");

export const STUDIO: readonly Stand[] = [
	studio("studio", "Studio", "studio", "#5a4636", "#17120f"),
	studio("red", "RED base", "studio", "#c2564a", "#4f1b19"),
	studio("blu", "BLU base", "studio", "#7aa5c0", "#22394a"),
	NOON,
	studio("dusk", "Dusk", "dusk", "#f29a55", "#3d2540"),
	studio("spot", "Spotlight", "spot", "#241b17", "#050403"),
];

/** The spot a film opens on when the site has the map. */
export const OPENING_STAND = "ctf_2fort/bridge";

/** Behind a map spot until the stage has drawn it (the stage while the map
 * loads, the reel's frames): TF2's painted sky over sunlit sandstone and
 * timber, tinted by the map's own ambient light. */
function mapSwatch(info: MapInfo): string {
	return `linear-gradient(172deg, #7fb2d6 0%, ${info.ambient} 38%, #d6b98a 52%, #9a7048 78%, #4a3324 100%)`;
}

/** Every spot of every map, in the index's order. */
export function mapStands(maps: readonly MapInfo[]): Stand[] {
	return maps.flatMap((info) =>
		info.spots.map((spot) => ({
			background: { bottom: "#3d3a36", kind: "gradient", top: info.ambient },
			id: `${info.id}/${spot.id}`,
			light: "map" as const,
			map: { id: info.id, spot: spot.id },
			name: `${info.name}, ${spot.name}`,
			place: spot.name,
			swatch: mapSwatch(info),
		}))
	);
}

/** The stand an id names, else the opening spot, else Noon. */
export function findStand(id: string, maps: readonly MapInfo[]): Stand {
	const all = [...mapStands(maps), ...STUDIO];
	return (
		all.find((stand) => stand.id === id) ??
		all.find((stand) => stand.id === OPENING_STAND) ??
		NOON
	);
}
