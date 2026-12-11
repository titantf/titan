// The TF2 maps a scene can stand in, as tools/tf-assets (maps.py) writes
// them: <base>/maps/index.json lists each map's GLB, sky, light and the
// spots a scene can stand on. GLB space is y up, in the class models' units
// (0.0254 m per Hammer unit), so a merc and a map share one space. Paths in
// the index are relative to <base>/maps/. No three.js here.

import { z } from "zod";

import { fetchJsonOnce } from "./assets";
import { hexColorSchema } from "./scene-schema";

export const MAPS_INDEX_VERSION = 1;

const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const relativePath = z
	.string()
	.min(1)
	.max(300)
	.refine(
		(path) =>
			!(path.startsWith("/") || path.includes(":") || path.includes("..")),
		{ message: "Not a path inside maps/" }
	);

export const mapSpotSchema = z.object({
	/** Radians about the upright; 0 looks along +z, as three's rotation.y. */
	facing: z.number(),
	id: z.string().min(1).max(64),
	name: z.string().min(1).max(80),
	/** The spot's floor point in the map's GLB space. */
	position: vec3,
});

export type MapSpot = z.infer<typeof mapSpotSchema>;

export const mapInfoSchema = z.object({
	ambient: hexColorSchema,
	/** Bytes of the GLB, for a loading bar. */
	bytes: z.number().int().nonnegative(),
	/** The GLB, relative to maps/. */
	file: relativePath,
	id: z.string().min(1).max(64),
	/** TF2's baked light (map-light.ts): the lightmap atlas the GLB's second
	 * UV set points into, and the probes mercs and props are lit with
	 * (map-probes.ts). Maps written before it came in have none. */
	light: z.object({ atlas: relativePath, probes: relativePath }).optional(),
	name: z.string().min(1).max(80),
	/** The sky as six faces (+x, -x, +y, -y, +z, -z), or none. */
	sky: z.object({ faces: z.array(relativePath).length(6) }).nullable(),
	spots: z.array(mapSpotSchema).min(1),
	sun: z.object({
		color: hexColorSchema,
		/** The way the sunlight travels, in GLB space. */
		direction: vec3,
	}),
	/** Metres per Hammer unit the GLB was written at (0.0254). */
	unit: z.number().positive().optional(),
});

export type MapInfo = z.infer<typeof mapInfoSchema>;

/** maps/index.json. */
export const mapsIndexSchema = z.object({
	maps: z.array(mapInfoSchema),
	version: z.literal(MAPS_INDEX_VERSION),
});

export type MapsIndex = z.infer<typeof mapsIndexSchema>;

export function mapsIndexUrl(base: string): string {
	return `${base}/maps/index.json`;
}

/** The URL of a file the maps index names, such as a GLB or a sky face. */
export function mapFileUrl(base: string, path: string): string {
	return `${base}/maps/${path}`;
}

/** The URL of a map's GLB. */
export function mapUrl(base: string, info: Pick<MapInfo, "file">): string {
	return mapFileUrl(base, info.file);
}

/** Every map the site has: the index, read once a page; none while there
 * is no index or it does not read. */
export async function fetchMaps(base: string): Promise<MapInfo[]> {
	try {
		const raw = await fetchJsonOnce<unknown>(mapsIndexUrl(base));
		return mapsIndexSchema.parse(raw).maps;
	} catch {
		return [];
	}
}

/** The map and spot a scene names, or why there is none. */
export function findSpot(
	maps: readonly MapInfo[],
	where: { id: string; spot: string }
): { info: MapInfo; spot: MapSpot } | string {
	const info = maps.find((map) => map.id === where.id);
	if (!info) {
		return `The map "${where.id}" is not on this site`;
	}
	const spot = info.spots.find((entry) => entry.id === where.spot);
	if (!spot) {
		return `${info.name} has no spot "${where.spot}"`;
	}
	return { info, spot };
}
