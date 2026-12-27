import type { MapCovers } from "@hype/contracts/maps";

import { apiGetPublicOrNull } from "@/lib/api";

type Covers = ReadonlyMap<string, string>;

/**
 * Every map's picture by lower-case name, for a page that sends the
 * pictures at its top with the HTML (`cover` of `MapPicture`). Null when they
 * cannot be read: the browser then reads them itself.
 */
export async function loadMapCovers(): Promise<Covers | null> {
	const read = apiGetPublicOrNull<MapCovers>("/api/maps/covers");
	const covers = (await read.catch(() => null))?.covers;
	return covers ? new Map(Object.entries(covers)) : null;
}
