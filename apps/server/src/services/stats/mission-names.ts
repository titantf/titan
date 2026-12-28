// What the pages call an MvM mission: from the name the servers' lists give it,
// or from its popfile when no list knows it.
import { nameWord, playedMapName } from "@hype/contracts/map-names";
import { MISSION_TIER_WORDS } from "@hype/contracts/mission-difficulty";
import { MVM_CHALLENGE_PACKS } from "@hype/game-contract";

const EPISODES: readonly { maps: readonly string[]; name: string }[] =
	Object.values(MVM_CHALLENGE_PACKS.ma.missions);
const OWN_MISSION = /_default$/;

/** A Machine Attacks episode's own mission is only called "Default". */
export const episodeName = (map: string, id: string): string | undefined =>
	OWN_MISSION.test(id)
		? EPISODES.find(({ maps }) => maps.some((own) => map.startsWith(own)))?.name
		: undefined;

/**
 * A map's own mission has no name but "Default", or the one of its map's file:
 * it is called like the map.
 */
const OWN_NAME = /^default$/i;

/** A name of the servers' lists, as a title: "Symphony of Space Machines". */
export const listedName = (map: string, label: string): string =>
	OWN_NAME.test(label.trim())
		? playedMapName(map)
		: label
				.split(" ")
				.map((word, i) => nameWord(word, i === 0))
				.join(" ");

/** A name for a mission no list knows, from its popfile. */
export function nameFromFile(map: string, id: string): string {
	if (id === map) {
		return playedMapName(map);
	}
	const rest = id.startsWith(`${map}_`) ? id.slice(map.length + 1) : id;
	const words = rest.split("_").filter(Boolean);
	const own =
		words.length > 1 && MISSION_TIER_WORDS.has(words[0] ?? "")
			? words.slice(1)
			: words;
	return listedName(map, own.join(" "));
}
