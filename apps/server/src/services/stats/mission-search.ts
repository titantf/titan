// The words typed to find an MvM mission (#1893, #4160): the same rule for the
// missions and for their runs.
import { playedMapName } from "@hype/contracts/map-names";
import { hasAllWords, searchWords } from "@hype/contracts/search-words";

/** What nobody types, or types in another way: "Doe's", "Mann-euvers". */
const MARKS = /['’-]/g;

/** Text to search in or for; a map's `_` counts as a space. */
const plain = (text: string) => text.replaceAll("_", " ").replace(MARKS, "");

export const missionWords = (q: string): string[] => searchWords(plain(q));

/**
 * Whether every word is in what the pages call the mission and its map, or in
 * the names of their files: "coal town" and "coaltown" are the same map.
 */
export const isMissionNamed = (
	{ id, map, name }: { id: string; map: string; name: string },
	words: readonly string[]
): boolean =>
	words.length > 0 &&
	hasAllWords(plain([name, playedMapName(map), map, id].join(" ")), words);
