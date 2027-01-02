// Voice packs: sound items whose lines differ per class, or that pick one of
// several lines at random. The game reads them from its voice table
// (game/tf/addons/sourcemod/scripting/titan-effects/voice.sp); this is the
// same table, so the site plays exactly the files the game plays. Keep the
// two in step: voice-packs.test.ts checks every row of voice.sp is here.
// Items not listed play "<folder>/<function>.mp3" (lib/item-sounds.ts).

/** TF2's class numbers (TFClassType), in the order of the class menu. */
const CLASS_ORDER = [1, 3, 7, 4, 6, 9, 5, 2, 8] as const;

const CLASS_NAMES: Readonly<Record<number, string>> = {
	1: "Scout",
	2: "Sniper",
	3: "Soldier",
	4: "Demoman",
	5: "Medic",
	6: "Heavy",
	7: "Pyro",
	8: "Spy",
	9: "Engineer",
};

/** The folder of the death cries. */
const DEATH_CRIES = 15;

/**
 * Rows per pack, keyed "<folder>/<item function>": class (0 = any class),
 * file name in the folder with %i or %02i for the line number, and how many
 * lines there are.
 */
type PackRow = readonly [cls: number, file: string, lines: number];

const nine = (
	dir: string,
	files: Readonly<Record<number, string>>,
	lines: Readonly<Record<number, number>>
): PackRow[] =>
	CLASS_ORDER.flatMap((cls) => {
		const file = files[cls];
		return file ? [[cls, `${dir}/${file}`, lines[cls] ?? 1] as const] : [];
	});

// TF2 class numbers, for the rows below.
const [SCOUT, SNIPER, SOLDIER, DEMO, MEDIC, HEAVY, PYRO, SPY, ENGI] = [
	1, 2, 3, 4, 5, 6, 7, 8, 9,
];

export const VOICE_PACKS: Readonly<Record<string, readonly PackRow[]>> = {
	"7/101": [[0, "101_%i.mp3", 2]],
	"7/1405": [[0, "1405_0%i.mp3", 4]],
	"7/102": nine(
		"102",
		{
			[SCOUT]: "scout0%i.mp3",
			[SOLDIER]: "soldier.mp3",
			[PYRO]: "pyro0%i.mp3",
			[DEMO]: "demo.mp3",
			[HEAVY]: "heavy0%i.mp3",
			[ENGI]: "engi.mp3",
			[MEDIC]: "medic.mp3",
			[SNIPER]: "sniper.mp3",
			[SPY]: "spy0%i.mp3",
		},
		{ [SCOUT]: 2, [PYRO]: 2, [HEAVY]: 2, [SPY]: 2 }
	),
	"7/750": nine(
		"750",
		{
			[SCOUT]: "scout0%i.wav",
			[SOLDIER]: "soldier0%i.wav",
			[PYRO]: "pyro.wav",
			[DEMO]: "demo0%i.wav",
			[HEAVY]: "heavy0%i.wav",
			[ENGI]: "engi0%i.wav",
			[MEDIC]: "medic0%i.wav",
			[SNIPER]: "sniper0%i.wav",
			[SPY]: "spy0%i.wav",
		},
		{
			[SCOUT]: 3,
			[SOLDIER]: 3,
			[DEMO]: 3,
			[HEAVY]: 2,
			[ENGI]: 3,
			[MEDIC]: 3,
			[SNIPER]: 2,
			[SPY]: 3,
		}
	),
	"7/751": nine(
		"751",
		{
			[SCOUT]: "scout0%i.mp3",
			[SOLDIER]: "soldier0%i.mp3",
			[PYRO]: "pyro0%i.mp3",
			[DEMO]: "demo0%i.mp3",
			[HEAVY]: "heavy0%i.mp3",
			[ENGI]: "engi_0%i.mp3",
			[MEDIC]: "medic0%i.mp3",
			[SNIPER]: "sniper0%i.mp3",
			[SPY]: "spy0%i.mp3",
		},
		{
			[SCOUT]: 6,
			[SOLDIER]: 6,
			[PYRO]: 6,
			[DEMO]: 4,
			[HEAVY]: 3,
			[ENGI]: 7,
			[MEDIC]: 8,
			[SNIPER]: 4,
			[SPY]: 5,
		}
	),
	"7/752": nine(
		"752",
		{
			[SCOUT]: "scout.mp3",
			[SOLDIER]: "soldier.mp3",
			[PYRO]: "pyro.mp3",
			[DEMO]: "demo.mp3",
			[ENGI]: "engie.mp3",
			[MEDIC]: "medic.mp3",
			[SNIPER]: "sniper.mp3",
			[SPY]: "spy.mp3",
		},
		{}
	),
	"7/753": nine(
		"753",
		{
			[SCOUT]: "scout0%i.mp3",
			[SOLDIER]: "soldier0%i.mp3",
			[PYRO]: "pyro0%i.mp3",
			[DEMO]: "demo0%i.mp3",
			[HEAVY]: "heavy0%i.mp3",
			[ENGI]: "engi0%i.mp3",
			[MEDIC]: "medic0%i.mp3",
			[SNIPER]: "sniper0%i.mp3",
			[SPY]: "spy0%i.mp3",
		},
		{
			[SCOUT]: 3,
			[SOLDIER]: 4,
			[PYRO]: 3,
			[DEMO]: 5,
			[HEAVY]: 3,
			[ENGI]: 6,
			[MEDIC]: 4,
			[SNIPER]: 4,
			[SPY]: 3,
		}
	),
	"7/1407": nine(
		"1407",
		{
			[SCOUT]: "scout0%i.mp3",
			[SOLDIER]: "soldier0%i.mp3",
			[PYRO]: "pyro0%i.mp3",
			[DEMO]: "demo0%i.mp3",
			[HEAVY]: "heavy0%i.mp3",
			[ENGI]: "engie0%i.mp3",
			[MEDIC]: "medic0%i.mp3",
			[SNIPER]: "sniper0%i.mp3",
			[SPY]: "spy0%i.mp3",
		},
		{
			[SCOUT]: 3,
			[SOLDIER]: 2,
			[PYRO]: 2,
			[DEMO]: 2,
			[HEAVY]: 3,
			[ENGI]: 2,
			[MEDIC]: 2,
			[SNIPER]: 3,
			[SPY]: 2,
		}
	),
	"7/2037": nine(
		"2037",
		{
			[SCOUT]: "scout0%i.mp3",
			[SOLDIER]: "soldier0%i.mp3",
			[PYRO]: "pyro03.mp3",
			[DEMO]: "demo0%i.mp3",
			[HEAVY]: "heavy0%i.mp3",
			[ENGI]: "engie0%i.mp3",
			[MEDIC]: "medic0%i.mp3",
			[SNIPER]: "sniper0%i.mp3",
			[SPY]: "spy0%i.mp3",
		},
		{
			[SCOUT]: 3,
			[SOLDIER]: 3,
			[DEMO]: 3,
			[HEAVY]: 3,
			[ENGI]: 3,
			[MEDIC]: 3,
			[SNIPER]: 2,
			[SPY]: 3,
		}
	),
	"7/3495": nine(
		"3495",
		{
			[SCOUT]: "scout%i.mp3",
			[SOLDIER]: "soldier%i.mp3",
			[PYRO]: "pyro%i.mp3",
			[DEMO]: "demo%i.mp3",
			[HEAVY]: "heavy%i.mp3",
			[ENGI]: "engi%i.mp3",
			[MEDIC]: "med%i.mp3",
			[SNIPER]: "sniper%i.mp3",
			[SPY]: "spy%i.mp3",
		},
		{
			[SCOUT]: 3,
			[SOLDIER]: 3,
			[PYRO]: 3,
			[DEMO]: 3,
			[HEAVY]: 3,
			[ENGI]: 3,
			[MEDIC]: 3,
			[SNIPER]: 3,
			[SPY]: 3,
		}
	),
	"7/3496": nine(
		"3496",
		{
			[SCOUT]: "scout%i.mp3",
			[SOLDIER]: "soldier%i.mp3",
			[PYRO]: "pyro1.mp3",
			[DEMO]: "demoman%i.mp3",
			[HEAVY]: "heavy%i.mp3",
			[ENGI]: "engineer%i.mp3",
			[MEDIC]: "medic%i.mp3",
			[SNIPER]: "sniper%i.mp3",
			[SPY]: "spy%i.mp3",
		},
		{
			[SCOUT]: 3,
			[SOLDIER]: 3,
			[DEMO]: 3,
			[HEAVY]: 3,
			[ENGI]: 3,
			[MEDIC]: 3,
			[SNIPER]: 2,
			[SPY]: 3,
		}
	),
	"6/1400": nine(
		"1400",
		{
			[SCOUT]: "scout0%i.mp3",
			[SOLDIER]: "soldier0%i.mp3",
			[PYRO]: "pyro0%i.mp3",
			[DEMO]: "demo0%i.mp3",
			[HEAVY]: "heavy0%i.mp3",
			[ENGI]: "engie0%i.mp3",
			[MEDIC]: "medic0%i.mp3",
			[SNIPER]: "sniper0%i.mp3",
			[SPY]: "spy0%i.mp3",
		},
		{
			[SCOUT]: 4,
			[SOLDIER]: 3,
			[PYRO]: 2,
			[DEMO]: 2,
			[HEAVY]: 4,
			[ENGI]: 4,
			[MEDIC]: 5,
			[SNIPER]: 4,
			[SPY]: 3,
		}
	),
	"6/1399": nine(
		"1399",
		{
			[SCOUT]: "scout.mp3",
			[SOLDIER]: "soldier.mp3",
			[PYRO]: "pyro.mp3",
			[DEMO]: "demo.mp3",
			[HEAVY]: "heavy.mp3",
			[ENGI]: "engie.mp3",
			[MEDIC]: "medic.mp3",
			[SNIPER]: "sniper.mp3",
			[SPY]: "spy.mp3",
		},
		{}
	),
	"6/1888": nine(
		"1888",
		{
			[SCOUT]: "scout.mp3",
			[SOLDIER]: "soldier.mp3",
			[PYRO]: "pyro.mp3",
			[DEMO]: "demo.mp3",
			[HEAVY]: "heavy.mp3",
			[ENGI]: "engie.mp3",
			[MEDIC]: "medic.mp3",
			[SNIPER]: "sniper.mp3",
			[SPY]: "spy.mp3",
		},
		{}
	),
	"6/1889": [[0, "1889/%i.mp3", 7]],
	"6/2085": [[0, "2085/trager%02i.mp3", 11]],
	"15/reversed": nine(
		"reversed",
		{
			[SCOUT]: "scout.mp3",
			[SOLDIER]: "soldier.mp3",
			[PYRO]: "pyro.mp3",
			[DEMO]: "demo.mp3",
			[HEAVY]: "heavy.mp3",
			[ENGI]: "engie.mp3",
			[MEDIC]: "medic.mp3",
			[SNIPER]: "sniper.mp3",
			[SPY]: "spy.mp3",
		},
		{}
	),
	"15/1395": nine(
		"1395",
		{
			[SCOUT]: "scout0%i.mp3",
			[SOLDIER]: "soldier0%i.mp3",
			[PYRO]: "pyro0%i.mp3",
			[DEMO]: "demo0%i.mp3",
			[HEAVY]: "heavy0%i.mp3",
			[ENGI]: "engie0%i.mp3",
			[MEDIC]: "medic0%i.mp3",
			[SNIPER]: "sniper0%i.mp3",
			[SPY]: "spy0%i.mp3",
		},
		{
			[SCOUT]: 3,
			[SOLDIER]: 4,
			[PYRO]: 3,
			[DEMO]: 5,
			[HEAVY]: 3,
			[ENGI]: 6,
			[MEDIC]: 4,
			[SNIPER]: 5,
			[SPY]: 3,
		}
	),
};

/** One class's lines (or, for packs any class plays, all of them). */
export interface SoundClipGroup {
	/** Paths inside the item's sound folder, e.g. "750/scout01.wav". */
	files: string[];
	/** "Scout", "Soldier"..., or "Lines" when every class plays them. */
	label: string;
}

const lineFile = (format: string, line: number): string =>
	format
		.replace("%02i", String(line).padStart(2, "0"))
		.replace("%i", String(line));

/** The Sniper's 2nd death cry never plays in game and has no file (voice.sp). */
const neverPlays = (folder: number, cls: number, line: number): boolean =>
	folder === DEATH_CRIES && cls === SNIPER && line === 2;

/** The pack of an item, as groups of lines, or null when it is no pack. */
export function voicePack(folder: number, fn: string): SoundClipGroup[] | null {
	const rows = VOICE_PACKS[`${folder}/${fn}`];
	if (!rows) {
		return null;
	}
	return rows.map(([cls, format, lines]) => ({
		files: Array.from({ length: lines }, (_, i) => i + 1)
			.filter((line) => !neverPlays(folder, cls, line))
			.map((line) => lineFile(format, line)),
		label: cls === 0 ? "Lines" : (CLASS_NAMES[cls] ?? "Lines"),
	}));
}

/** Every file of every pack in a folder (the sound route serves only these). */
const PACK_FILES: ReadonlyMap<number, ReadonlySet<string>> = (() => {
	const byFolder = new Map<number, Set<string>>();
	for (const key of Object.keys(VOICE_PACKS)) {
		const [folderText, fn] = key.split("/");
		const folder = Number(folderText);
		const set = byFolder.get(folder) ?? new Set<string>();
		for (const group of voicePack(folder, fn ?? "") ?? []) {
			for (const file of group.files) {
				set.add(file);
			}
		}
		byFolder.set(folder, set);
	}
	return byFolder;
})();

/** Whether `path` (inside `folder`) is a file of a voice pack. */
export const isPackFile = (folder: number, path: string): boolean =>
	PACK_FILES.get(folder)?.has(path) ?? false;
