import type { MapCovers } from "@hype/contracts/maps";

import { apiGetPublic } from "@/lib/api";
import { optionalRead } from "@/lib/optional-read";

type Covers = ReadonlyMap<string, string>;

/**
 * Every map's picture by lower-case name, for a page that sends the
 * pictures at its top with the HTML (`cover` of `MapPicture`). Null when they
 * cannot be read in time: the browser then reads them itself.
 */
export async function loadMapCovers(): Promise<Covers | null> {
	const read = apiGetPublic<MapCovers>("/api/maps/covers");
	const covers = (await optionalRead(read))?.covers;
	return covers ? new Map(Object.entries(covers)) : null;
}
