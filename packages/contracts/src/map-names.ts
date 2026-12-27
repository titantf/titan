/**
 * Map names as players say them, for every page, card and message:
 * "mvm_ma_ep6_3_v4" is Machine Attacks Episode 6, "mvm_akure_rc1a" is Akure.
 */
import { splitMapVersion } from "./maps-versions";
import { bareMap } from "./server-rotation-rules";

const MODE_PREFIX = /^(?:arena|cp|ctf|dr|koth|mvm|pl|plr|slender)_(?=.)/i;
/** Any mode prefix, also the ones of community modes ("gg_", "vsh_"). */
const ANY_PREFIX = /^[^_]+_(?=.)/;
/** A version in the middle of a name: "mvm_yiresa_rc1_adv", "pl_lake_b2_night". */
const VERSION = /^(?:a|alpha|b|beta|final|rc|v)\d+[a-z]?$/;
const NUMBER = /^\d+$/;
/** The x3 of "cp_orange_x3" is its name: every Orange map is one of its own. */
const NAME_NUMBER = /^x\d+$/;
const EPISODE = /^ep(\d+(?:b\d?)?)$/;
const LETTER_NUMBER = / ([A-Z]) (\d)/g;
const NAME_PARTS: Record<string, string> = {
	"2fort": "2Fort",
	"2points": "2 Points",
	"2xhighertower": "2X Highertower",
	"5gorge": "5Gorge",
	"30wave": "30 Wave",
	adv: "Advanced",
	bananabay: "Banana Bay",
	bigrock: "Big Rock",
	bigsnow: "Big Snow",
	cactuscanyon: "Cactus Canyon",
	citytower: "City Tower",
	classic3: "Classic 3",
	coaltown: "Coal Town",
	coaltownxma: "Coal Town Xmas",
	containmentbreach: "Containment Breach",
	corridors2: "Corridors 2",
	darkcells: "Dark Cells",
	decoyinvasion: "Decoy Invasion",
	decoyxma: "Decoy Xmas",
	degrootkeep: "DeGroot Keep",
	doublecross: "Double Cross",
	egyptmansion: "Egypt Mansion",
	electricavenue: "Electric Avenue",
	exp: "Expert",
	fiveroundsatfreddys: "Five Rounds at Freddy's",
	fortress2: "Fortress 2",
	freddys: "Freddy's",
	gateinvaders: "Gate Invaders",
	goldrush: "Gold Rush",
	gravelpit: "Gravel Pit",
	int: "Intermediate",
	lastresort: "Last Resort",
	lotofdamage: "Lot of Damage",
	lz: "LZ",
	ma: "Machine Attacks",
	mannworksrainy: "Mannworks Rainy",
	mannworkstakedown: "Mannworks Takedown",
	mannworksxma: "Mannworks Xmas",
	mercenarypark: "Mercenary Park",
	middleofnowhere: "Middle of Nowhere",
	moneybin: "Money Bin",
	mountaincomplex: "Mountain Complex",
	mountainlab: "Mountain Lab",
	newfnaf3: "New FNaF 3",
	newnormandy: "New Normandy",
	noexit: "No Exit",
	nor: "Normal",
	oilrig: "Oil Rig",
	piratesbeach: "Pirates Beach",
	powerplant: "Power Plant",
	processingv1: "Processing",
	rottenburgrainy: "Rottenburg Rainy",
	rustvalley: "Rust Valley",
	scp: "SCP",
	silentsky: "Silent Sky",
	spacecentre: "Space Centre",
	superdespacito2turbo: "Super Despacito 2 Turbo",
	thedust: "The Dust",
	thundermountain: "Thunder Mountain",
	totalwar: "Total War",
	wip: "WIP",
};
const SMALL_WORDS = new Set([
	"and",
	"at",
	"for",
	"in",
	"of",
	"on",
	"the",
	"to",
]);

/** One word of a name; the first one always has its capital. */
export const nameWord = (word: string, first: boolean): string => {
	const small = word.toLowerCase();
	return SMALL_WORDS.has(small) && !first
		? small
		: word.charAt(0).toUpperCase() + word.slice(1);
};

function namePart(part: string, first: boolean): string {
	const small = part.toLowerCase();
	const episode = EPISODE.exec(small)?.[1];
	return episode
		? `Episode ${episode.toUpperCase()}`
		: (NAME_PARTS[small] ?? nameWord(part, first));
}

/** A name without the version at its end, spelled as the mapper did. */
function withoutVersion(map: string): string {
	const name = map.trim();
	const { base, version } = splitMapVersion(name);
	const own = NAME_NUMBER.test(version) ? name : name.slice(0, base.length);
	// A name all in capitals is typed loud, not a spelling.
	return own === own.toUpperCase() ? own.toLowerCase() : own;
}

function inWords(name: string): string {
	const parts = name.split("_").filter(Boolean);
	return (
		parts
			.filter(
				(part, i) =>
					i === 0 ||
					!(
						VERSION.test(part) ||
						// The 3 of "ma_ep6_3_v4" and the 3_1 of "ma_ep1_3_1"
						// belong to the version.
						(NUMBER.test(part) &&
							EPISODE.test(
								parts.slice(0, i).findLast((word) => !NUMBER.test(word)) ?? ""
							))
					)
			)
			.map((part, i) => namePart(part, i === 0))
			.join(" ")
			// "orange_x_7" is Orange X7.
			.replace(LETTER_NUMBER, " $1$2")
	);
}

/** A map's own name in players' words: "mvm_decoy" is "Decoy". */
export const mapName = (map: string): string =>
	inWords(withoutVersion(map).replace(MODE_PREFIX, "")) || map;

/** The map of a server or a run: no mode, no Workshop folder, no version. */
export const playedMapName = (map: string): string =>
	inWords(withoutVersion(bareMap(map)).replace(ANY_PREFIX, "")) || map;

/**
 * The names of a list of maps, by file. Two versions of one map say which is
 * which: "Estate (rc1)" and "Estate (rc3)".
 */
export function mapNames(maps: Iterable<string>): Map<string, string> {
	const names = new Map<string, string>();
	const seen = new Map<string, number>();
	for (const map of new Set(maps)) {
		const name = playedMapName(map);
		names.set(map, name);
		seen.set(name, (seen.get(name) ?? 0) + 1);
	}
	for (const [map, name] of names) {
		const { version } = splitMapVersion(bareMap(map));
		if (version && (seen.get(name) ?? 0) > 1) {
			names.set(map, `${name} (${version.replaceAll("_", " ")})`);
		}
	}
	return names;
}
