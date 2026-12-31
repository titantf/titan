/**
 * Map names as players say them, for every page, card and message:
 * "mvm_ma_ep6_3_v4" is Machine Attacks Episode 6, "mvm_akure_rc1a" is Akure.
 */
import { splitMapVersion } from "./maps-versions";
import { bareMap } from "./server-rotation-rules";

const MODE_PREFIX = /^(?:arena|cp|ctf|dr|koth|mvm|pl|plr|slender)_(?=.)/i;
/**
 * What stands before the name of a map: its mode, also a community one ("gg",
 * "vsh"), or the game it comes from ("sm64"). Any other first word is the
 * map's own: "bowl_alley_rc1" is Bowl Alley, "xmas_party_b5" is Xmas Party.
 */
const PREFIXES =
	"2koth|ach|achievement|arena|ba|bhop|boss|br|cm|cp|ctf" +
	"|db|de|dm|dr|ff2|fw|gg|gm|hgss|jail|jb" +
	"|jump|koth|kr|mge|mre|mvm|oot3d|pass|pd|ph|pk" +
	"|pkmn|pl|plr|rd|rj|rp|sa2b|saxton|sb|sd|sf2" +
	"|slender|sm64|stt|surf|szf|tc|tf|tfdb|tfkart|tow|tr" +
	"|trade|vip|vsh|ww|ze|zf|zi|zm|zom|zs";
const ANY_PREFIX = new RegExp(`^(?:${PREFIXES})_(?=.)`, "i");
/**
 * A Deathrun map for the Saxton Hale plugin. Its twin is "dr_bank_v11_vsh", so
 * "vsh_dr_bank_v12a" reads the same: Bank VSH, next to the Bank of "dr_bank".
 */
const VSH_DEATHRUN = /^vsh_dr_(.+)$/i;
/** A version in the middle of a name: "mvm_yiresa_rc1_adv", "pl_lake_b2_night". */
const VERSION = /^(?:a|alpha|b|beta|final|rc|v)\d+(?:[a-z]\d*)?$/;
const NUMBER = /^\d+$/;
/** The x3 of "cp_orange_x3" is its name: every Orange map is one of its own. */
const NAME_NUMBER = /^x\d+$/;
const EPISODE = /^ep(\d+(?:b\d?)?)$/;
const LETTER_NUMBER = / ([A-Z]) (\d)/g;
/** A number typed onto a word: "surf_kitsune2" is Kitsune 2. */
const WORD_NUMBER = /^([a-z]{3,})(\d{1,2})$/i;
const NAME_PARTS: Record<string, string> = {
	"2fort": "2Fort",
	"2fortdesk": "2Fort Desk",
	"2points": "2 Points",
	"2xhighertower": "2X Highertower",
	"4halls": "4 Halls",
	"4way": "4 Way",
	"5gorge": "5Gorge",
	"30wave": "30 Wave",
	"3d": "3D",
	"5cp": "5CP",
	adv: "Advanced",
	bananabay: "Banana Bay",
	bigcity: "Big City",
	bigrock: "Big Rock",
	bigsnow: "Big Snow",
	cactuscanyon: "Cactus Canyon",
	citytower: "City Tower",
	coaltown: "Coal Town",
	coaltownxma: "Coal Town Xmas",
	containmentbreach: "Containment Breach",
	cp: "CP",
	darkcells: "Dark Cells",
	deadfortress: "Dead Fortress",
	decoyinvasion: "Decoy Invasion",
	decoyxma: "Decoy Xmas",
	degrootkeep: "DeGroot Keep",
	doublecross: "Double Cross",
	egyptmansion: "Egypt Mansion",
	electricavenue: "Electric Avenue",
	exp: "Expert",
	fiveroundsatfreddys: "Five Rounds at Freddy's",
	freddys: "Freddy's",
	gateinvaders: "Gate Invaders",
	goldenrodcity: "Goldenrod City",
	goldrush: "Gold Rush",
	gravelpit: "Gravel Pit",
	hongkong4: "Hong Kong 4",
	hoovydam: "Hoovy Dam",
	int: "Intermediate",
	jsa: "JSA",
	koipond: "Koi Pond",
	l6f: "Left 6 Fortress",
	lastresort: "Last Resort",
	lotofdamage: "Lot of Damage",
	lz: "LZ",
	ma: "Machine Attacks",
	mannco: "Mann Co.",
	manncohq: "Mann Co. HQ",
	mannworksrainy: "Mannworks Rainy",
	mannworkstakedown: "Mannworks Takedown",
	mannworksxma: "Mannworks Xmas",
	maplehill: "Maple Hill",
	mercenarypark: "Mercenary Park",
	middleofnowhere: "Middle of Nowhere",
	moneybin: "Money Bin",
	mountaincomplex: "Mountain Complex",
	mountainlab: "Mountain Lab",
	mvm: "MvM",
	newfnaf3: "New FNaF 3",
	newnormandy: "New Normandy",
	newyork: "New York",
	noexit: "No Exit",
	nor: "Normal",
	oilrig: "Oil Rig",
	piratesbeach: "Pirates Beach",
	powerplant: "Power Plant",
	processingv1: "Processing",
	rocketfactory: "Rocket Factory",
	rottenburgrainy: "Rottenburg Rainy",
	rr18: "RR18",
	rustvalley: "Rust Valley",
	scp: "SCP",
	shiverpeak: "Shiver Peak",
	silentsky: "Silent Sky",
	skyacademy: "Sky Academy",
	snowwharf: "Snow Wharf",
	sootopoliscity: "Sootopolis City",
	spacecentre: "Space Centre",
	spacestation: "Space Station",
	sunsetvalley: "Sunset Valley",
	superdespacito2turbo: "Super Despacito 2 Turbo",
	thedust: "The Dust",
	tf2: "TF2",
	tf2ware: "TF2Ware",
	thundermountain: "Thunder Mountain",
	tinyrock: "Tiny Rock",
	titantf: "titan.tf",
	totalwar: "Total War",
	vsh: "VSH",
	vshfit: "VSH Fit",
	wip: "WIP",
};
/** Maps whose name their file does not spell. */
const OWN_NAMES: Record<string, string> = {
	koth_king: "Kong King",
	slender_de_dust2: "Dust 2",
	slender_scp_087_b: "SCP-087-B",
};
/** The II of "chapter_ii". A single letter is a capital already. */
const ROMAN = /^(?:i{2,3}|iv|vi{1,3}|ix)$/;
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
	if (ROMAN.test(small)) {
		return small.toUpperCase();
	}
	return SMALL_WORDS.has(small) && !first
		? small
		: word.charAt(0).toUpperCase() + word.slice(1);
};

function namePart(part: string, first: boolean): string {
	const small = part.toLowerCase();
	const episode = EPISODE.exec(small)?.[1];
	return episode
		? `Episode ${episode.toUpperCase()}`
		: (NAME_PARTS[small] ??
				nameWord(part.replace(WORD_NUMBER, "$1 $2"), first));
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
export const mapName = (map: string): string => {
	const file = withoutVersion(map);
	return (
		OWN_NAMES[file.toLowerCase()] ??
		(inWords(file.replace(MODE_PREFIX, "")) || map)
	);
};

/** The map of a server or a run: no mode, no Workshop folder, no version. */
export const playedMapName = (map: string): string => {
	const file = withoutVersion(bareMap(map));
	return (
		OWN_NAMES[file.toLowerCase()] ??
		(inWords(file.replace(VSH_DEATHRUN, "dr_$1_vsh").replace(ANY_PREFIX, "")) ||
			map)
	);
};

/**
 * A mission with its map, "Expert (Decoy)": many maps have a mission called
 * Expert. A mission with the name of its map stays as it is.
 */
export function missionWithMap({
	map,
	name,
}: {
	map: string;
	name: string;
}): string {
	const on = playedMapName(map);
	return on === "" || on === name ? name : `${name} (${on})`;
}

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
