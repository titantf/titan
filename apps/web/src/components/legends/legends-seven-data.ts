import type { ItemPick, TfClass } from "@hype/tf-stage";

/**
 * The 7 Legends of the season event, as the trailer names them: seven of
 * Titan's best known players. Each is drawn by the site's own 3D stage
 * (@hype/tf-stage, the TF2 models) in their real loadout: the weapons on
 * the event roster and the cosmetics their class has equipped in TF2 (read
 * from Steam's Web API, 12 Dec 2026; Lecubon's Soldier from 30 Nov, the
 * last time that class had any on). Poot Man is the Heavy of the SFM art made of them.
 * Jun is their Medic (Jia Wei, 12 Dec 2026), in the Medic loadout from the same read.
 * Eightsheer is their Pyro, in the look of the SFM art made of them (Steam,
 * 30 Nov 2026: the cosmetics and the Purple Energy unusual) with the weapons
 * the 12 Dec read has on that class.
 * The posters are those same stage renders, cut out and saved once
 * (public/legends/seven), so the wall of seven costs no WebGL.
 * Each has a power in the fight, the same as the titan-legends plugin scripts
 * (contract LEGEND_POWERS, docs/game/LEGENDS.md).
 */
export interface SevenItem {
	/** The weapon or cosmetic in plain words, for the loadout list. */
	name: string;
	pick: ItemPick;
}

export interface SevenLegend {
	cls: TfClass;
	cosmetics: readonly SevenItem[];
	/** The weapon slot in the merc's hands on the stage. */
	held: "primary" | "secondary" | "melee";
	id: string;
	name: string;
	numeral: string;
	/** Their cut-out on the poster: the same 3D render, saved as a picture. */
	poster: string;
	/** Their twist in the fight, in plain words. */
	power: { name: string; text: string };
	/** One real line about them (legacy site data, as the trailer says it). */
	stat: string;
	/** The stat in a few words, for the poster's stamp. */
	tag: string;
	team: "red" | "blu";
	/** The unusual effect over their head, by TF2's particle id. */
	unusual?: number;
	weapons: readonly SevenItem[];
}

/** TF2 paint colours by name, as 0xRRGGBB. */
const PAINT = {
	aDistinctiveLackOfHue: 0x14_14_14,
	aDeepCommitmentToPurple: 0x7d_40_71,
	extraordinaryAbundanceOfTinge: 0xe6_e6_e6,
	indubitablyGreen: 0x72_9e_42,
	limeGreen: 0x32_cd_32,
	mannCoOrange: 0xcf_73_36,
} as const;

/** TF2's unusual effect 10, the pink glow on Eightsheer's hat. */
const UNUSUAL_PURPLE_ENERGY = 10;

const item = (
	name: string,
	defindex: number,
	extra?: Omit<ItemPick, "defindex">
): SevenItem => ({
	name,
	pick: { defindex, ...extra },
});

export const SEVEN: readonly SevenLegend[] = [
	{
		cls: "medic",
		cosmetics: [
			item("Night Ward", 31_177, { paint: PAINT.aDeepCommitmentToPurple }),
			item("Medical Monarch", 30_750, { paint: PAINT.indubitablyGreen }),
			item("El Fiestibrero", 31_241, { paint: PAINT.limeGreen }),
		],
		held: "secondary",
		id: "jun",
		name: "Jun",
		numeral: "I",
		poster: "/legends/seven/jun.webp",
		power: {
			name: "Kritzkrieg",
			text: "Heals every robot nearby, and every 15 s pops a Kritzkrieg: 6 s of crits for the whole group.",
		},
		stat: "Admin since 2019. 4,243 hours on Titan.",
		tag: "4,243 hours",
		team: "red",
		weapons: [
			item("Blutsauger", 36),
			item("Kritzkrieg", 35),
			item("Ubersaw", 37),
		],
	},
	{
		cls: "heavy",
		cosmetics: [
			item("Pugilist's Protector", 246),
			item("Killer Exclusive", 538),
		],
		held: "melee",
		id: "poot-man",
		name: "Poot Man",
		numeral: "II",
		poster: "/legends/seven/poot-man.webp",
		power: {
			name: "Brawl",
			text: "Fists up: every 12 s charges in faster and harder to hurt for 4 s, and every kill with the Gloves brings crits.",
		},
		stat: "64,791 chat lines. The most on Titan.",
		tag: "64,791 chat lines",
		team: "blu",
		weapons: [item("Killing Gloves of Boxing", 43)],
	},
	{
		cls: "soldier",
		cosmetics: [
			item("Voodoo-Cursed Soldier Soul", 5618),
			item("Larval Lid", 30_294),
			item("Grub Grenades", 30_221),
		],
		held: "primary",
		id: "lecubon",
		name: "Lecubon",
		numeral: "III",
		poster: "/legends/seven/lecubon.webp",
		power: {
			name: "Barrage",
			text: "Every rocket comes with two more. Robots nearby share the Battalion's Backup, and below half health comes a speed boost.",
		},
		stat: "270,767 kills. The most on Titan.",
		tag: "270,767 kills",
		team: "red",
		weapons: [
			item("Beggar's Bazooka", 730),
			item("Battalion's Backup", 226),
			item("Escape Plan", 775),
		],
	},
	{
		cls: "pyro",
		cosmetics: [
			item("Sub Zero Suit", 30_305),
			item("Scariest Mask EVER", 31_219, { style: 1 }),
			item("Salty Dog", 611, { paint: PAINT.aDistinctiveLackOfHue }),
		],
		held: "primary",
		id: "eightsheer",
		name: "Eightsheer",
		numeral: "IV",
		poster: "/legends/seven/eightsheer.webp",
		power: {
			name: "Airblast",
			text: "Every 10 s a blast of air throws everyone near back and sets them alight, and burning players take mini-crits.",
		},
		stat: "Admin since 2020. 1,950 hours on Titan.",
		tag: "1,950 hours",
		team: "red",
		unusual: UNUSUAL_PURPLE_ENERGY,
		weapons: [
			item("Degreaser", 215),
			item("Panic Attack", 1153),
			item("Powerjack", 214),
		],
	},
	{
		cls: "sniper",
		cosmetics: [
			item("Sir Hootsalot", 917, { style: 1 }),
			item("Dead of Night", 30_309, { style: 1 }),
			item("Head Prize", 30_838, {
				paint: PAINT.extraordinaryAbundanceOfTinge,
			}),
		],
		held: "primary",
		id: "leeroy",
		name: "Leeroy",
		numeral: "V",
		poster: "/legends/seven/leeroy.webp",
		power: {
			name: "Arrow Volley",
			text: "Draws the bow twice as fast, and every 10 s looses 4 s of mini-crit arrows from behind the robots.",
		},
		stat: "On staff since February 2019.",
		tag: "Staff since 2019",
		team: "blu",
		weapons: [item("Fortified Compound", 1092)],
	},
	{
		cls: "engineer",
		cosmetics: [
			item("Party Hat", 537),
			item("Joe-on-the-Go", 30_403),
			item("Trash Toter", 30_086, { paint: 0x42_4f_3b }),
		],
		held: "primary",
		id: "dude",
		name: "dude",
		numeral: "VI",
		poster: "/legends/seven/dude.webp",
		power: {
			name: "Revenge Crits",
			text: "Keeps a sentry up. When it falls, the Frontier Justice stores 3 revenge crits, and a new sentry goes up 20 s later.",
		},
		stat: "70 forum threads. The most on Titan.",
		tag: "70 threads",
		team: "red",
		weapons: [item("Frontier Justice", 141)],
	},
	{
		cls: "spy",
		cosmetics: [
			item("Spirit of Giving", 655),
			item("Skull Island Topper", 941),
			item("Dead of Night", 30_309, { paint: PAINT.mannCoOrange }),
		],
		held: "secondary",
		id: "fk456",
		name: "fk456",
		numeral: "VII",
		poster: "/legends/seven/fk456.webp",
		power: {
			name: "Cloak",
			text: "Goes invisible for 4 s every 12 s, and walks away from every kill disguised as the victim.",
		},
		stat: "147,520 kills.",
		tag: "147,520 kills",
		team: "blu",
		weapons: [
			item("Your Eternal Reward", 225),
			item("Enforcer", 460),
			item("Cloak and Dagger", 60),
		],
	},
];
