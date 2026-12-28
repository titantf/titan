// Trading Card Series 4: Titan EX (#1053), in its own file next to the other
// sets in card-series.ts, which releases it with them.
import type { CardDef } from "./card-series";
import { BANNER, exCard, ORIGINAL } from "./card-series-4-card";
import { SERIES_4_LATE_CARDS } from "./card-series-4-late";

/**
 * Legacy id ranges of Series 4 (#1053), first and last of each. 3861-3872
 * are Series 6 and 3901-3954 are kept for another set.
 */
export const SERIES_4_RANGES = [
	[3873, 3900],
	[3955, 3989],
] as const;

/** Shipped in AstralFaif's Main Menu Backgrounds mod, as one map's background. */
const menuScene = (map: string): string =>
	`It shipped as the ${map} background of their Main Menu Backgrounds mod, ported into TF2 by myst in 2021.`;

/** One of the scenes of the "This is Titan" reel on titan.tf's front page. */
const REEL = `It plays in the "This is Titan" reel on titan.tf's front page.`;

/**
 * Series 4: Titan EX (#1053), AstralFaif's own Titan scenes made in Source
 * Filmmaker: the four of their Main Menu Backgrounds mod and "Meanwhile at
 * titan HQ" from the front page, their In the Park and EX renders and scenes
 * from the old front page's banners, their full-size originals that were never
 * banners, and the "This is Titan" reel scenes no other card uses (the
 * reel's Engineer, Scout, Heavy and Sniper are Series 1, its Veterans is
 * Gravel Pit Night). A premium set, so nothing below Rare:
 * one-player and small scenes are Rare, the big crowd scenes Epic and titan
 * HQ, the one scene that is titan's own and not in the mod, Legendary.
 */
export const SERIES_4_CARDS: CardDef[] = [
	exCard(
		3873,
		"the-start",
		"The Start",
		"AstralFaif's Titan SFM scene of Titan players from both teams lined up in a white light, their darker EX selves looming in black and white above them.",
		BANNER,
		"Epic"
	),
	exCard(
		3874,
		"meet-the-team",
		"Meet the Team",
		"AstralFaif's Titan SFM scene of a mercenary in a pinstripe suit and a Santa hat, legs crossed on a sofa before a bookcase, Titan players on either side.",
		ORIGINAL,
		"Epic"
	),
	exCard(
		3875,
		"celebrations",
		"Celebrations",
		"AstralFaif's Titan SFM scene of a Titan Christmas party: players in Santa hats and a knitted jumper crowd together, mugs in hand.",
		BANNER,
		"Epic"
	),
	exCard(
		3876,
		"ex-traordinaires",
		"EX-traordinaires",
		"AstralFaif's Titan SFM scene of the EX characters massed in pink and blue light behind two big letters, EX.",
		ORIGINAL,
		"Epic"
	),
	exCard(
		3877,
		"vs-titan",
		"Vs Titan",
		"AstralFaif's Titan SFM scene of a Scout in a Santa hat and headset pointing the way above a crowd of Titan players, a BAN hammer up front.",
		BANNER,
		"Epic"
	),
	exCard(
		3878,
		"in-the-park",
		"In the Park",
		"AstralFaif's Titan SFM scene of their In the Park players together under a willow: a RED Spy with a husky on his shoulder, a Demoman and a mercenary in BLU.",
		BANNER,
		"Rare"
	),
	exCard(
		3879,
		"headquarters-cafeteria",
		"HQ Cafeteria",
		"AstralFaif's Titan SFM scene of the Titan HQ cafeteria: a grinning Heavy in a press hat and sunglasses, BLU players behind him.",
		BANNER,
		"Rare"
	),
	exCard(
		3880,
		"ex-trio",
		"EX Trio",
		"AstralFaif's Titan SFM scene of three EX characters side by side on blue: a long red coat, a pinstripe suit and a BLU Sniper's scarf.",
		BANNER,
		"Rare"
	),
	exCard(
		3881,
		"movie-night",
		"Movie Night",
		"AstralFaif's Titan SFM scene of a full cinema: Titan players in 3D glasses and Santa hats, popcorn in hand, watching the big screen.",
		menuScene("2Fort"),
		"Epic"
	),
	exCard(
		3882,
		"gravel-pit-night",
		"Gravel Pit Night",
		"AstralFaif's Titan SFM scene of Titan players out on the street at night under the moon, with a megaphone, a banjo and a Santa hat up front.",
		menuScene("Gravel Pit"),
		"Rare"
	),
	exCard(
		3883,
		"the-long-table",
		"The Long Table",
		"AstralFaif's Titan SFM scene of Titan players at a long dinner table, a Scout in a Santa hat at its head.",
		menuScene("Upward"),
		"Epic"
	),
	exCard(
		3884,
		"control-room",
		"Control Room",
		"AstralFaif's Titan SFM scene of a Scout in a Santa hat lounging in a chair before a wall of screens.",
		menuScene("Mann vs. Machine"),
		"Rare"
	),
	exCard(
		3885,
		"titan-hq",
		"Titan HQ",
		'AstralFaif\'s Titan SFM scene "Meanwhile at Titan HQ": two mercenaries at a desk with a chessboard, a calculator and a megaphone.',
		"It hangs on titan.tf's front page.",
		"Legendary"
	),
	exCard(
		3886,
		"hibiki-ex",
		"Hibiki EX",
		"AstralFaif's Titan SFM render Hibiki EX, from their In the Park set: a mercenary in a steel visor helmet and plated armour gives a thumbs-up by the speakers of a lit dance floor.",
		BANNER,
		"Rare"
	),
	exCard(
		3887,
		"faith-ex",
		"Faith EX",
		"AstralFaif's Titan SFM render Faith EX, from their In the Park set: a mercenary in a flowered cap and headset, pen in hand, in a neon-lit park at night.",
		BANNER,
		"Rare"
	),
	exCard(
		3888,
		"fk-ex",
		"fk456 EX",
		"AstralFaif's Titan SFM render fk456 EX, from their In the Park set: a RED Spy in a beret, a dog in tactical gear at his side, on a cobbled seafront at sunset.",
		BANNER,
		"Rare"
	),
	exCard(
		3889,
		"lecubon-itp-ex",
		"Lecubon ITP EX",
		"AstralFaif's Titan SFM render Lecubon ITP EX, from their In the Park set: a RED Soldier in a skull beret, rifle in hand, in a dark park at dusk.",
		BANNER,
		"Rare"
	),
	exCard(
		3890,
		"lecubon-ex",
		"Lecubon EX",
		"AstralFaif's Titan SFM render Lecubon EX: a mercenary in a flying helmet and a long red coat stands in the flames.",
		BANNER,
		"Rare"
	),
	exCard(
		3891,
		"jun-ex-reboot",
		"Jun EX Reboot",
		"AstralFaif's Titan SFM render Jun EX Reboot: a RED Pyro in a medic's helmet and a long red coat by a sunlit window.",
		BANNER,
		"Rare"
	),
	exCard(
		3892,
		"leeroy-ex",
		"Leeroy EX",
		"AstralFaif's Titan SFM render Leeroy EX: a BLU Sniper in a fedora, gas mask and scarf, mug in hand, against a sunset sky.",
		BANNER,
		"Rare"
	),
	exCard(
		3893,
		"myst-ex",
		"Myst EX",
		"AstralFaif's Titan SFM render Myst EX: a mercenary in a pinstripe suit, sunglasses and a Santa hat holds up a pistol wrapped in fairy lights under a full moon.",
		BANNER,
		"Rare"
	),
	exCard(
		3894,
		"camo-ex",
		"Camo EX",
		"AstralFaif's Titan SFM render Camo EX: a RED Sniper in a cowboy hat, glasses and scarf, rifle in hand, in a supply shop.",
		BANNER,
		"Rare"
	),
	exCard(
		3895,
		"green-ex",
		"Green EX",
		"AstralFaif's Titan SFM render Green EX: a BLU Spy in a fedora and a buttoned blue tunic, hands folded, in an office with a world map.",
		BANNER,
		"Rare"
	),
	exCard(
		3896,
		"poot-man-ex",
		"Poot Man EX",
		"AstralFaif's Titan SFM render Poot Man EX: a boxer in a Mann Co. headguard and big red gloves, an ammo belt across his chest, in the ring.",
		BANNER,
		"Rare"
	),
	exCard(
		3897,
		"poot-man-ex-ii",
		"Poot Man EX II",
		"AstralFaif's Titan SFM render Poot Man EX II: the boxer again, in gold gloves, ringside under an Upgrades sign.",
		BANNER,
		"Rare"
	),
	exCard(
		3898,
		"grim-ex",
		"Grim EX",
		"AstralFaif's Titan SFM render Grim EX: a BLU Pyro in a fedora and gas mask, hand on chin, in a kitchen with a checkered counter.",
		`${REEL} It was also a banner on the old one.`,
		"Rare"
	),
	exCard(
		3899,
		"the-crown",
		"The Crown",
		"AstralFaif's Titan SFM render of a RED Demoman in a gold crown and a bomb vest, a grenade launcher wrapped in fairy lights on his shoulder.",
		BANNER,
		"Rare"
	),
	exCard(
		3900,
		"red-coat",
		"Red Coat",
		"AstralFaif's Titan SFM render of a mercenary in a long red coat, a medic's cross helmet and a steel face mask.",
		BANNER,
		"Rare"
	),
	exCard(
		3955,
		"snowy-owl",
		"Snowy Owl",
		"AstralFaif's Titan SFM render of a BLU Sniper in a feathered hat and scarf, a snowy owl on his shoulder and a bow in hand.",
		BANNER,
		"Rare"
	),
	exCard(
		3956,
		"bleachers",
		"The Bleachers",
		"AstralFaif's Titan SFM scene of a crowd of Titan players in RED, Santa hats among them, sitting and sprawling across the stadium stands.",
		`${REEL} It was also a banner on the old one.`,
		"Epic"
	),
	exCard(
		3957,
		"halloween",
		"Halloween",
		"AstralFaif's Titan SFM scene of Titan players in Halloween gear before a sea of fire, a pumpkin-headed skeleton and a giant eyeball looming behind.",
		`${REEL} It was also a banner on the old one.`,
		"Epic"
	),
	exCard(
		3958,
		"winter-trio",
		"Winter Trio",
		"AstralFaif's Titan SFM scene of three Titan players under a pink, starry sky, the one in the middle in a Santa hat and headset, reaching out.",
		`${REEL} It was also a banner on the old one.`,
		"Rare"
	),
	exCard(
		3959,
		"ammo-crate",
		"Ammo Crate",
		"AstralFaif's Titan SFM scene of Titan players in winter coats and odd hats lined up together, one standing on a Big Arms Ammunition crate.",
		`${REEL} It was also a banner on the old one.`,
		"Epic"
	),
	exCard(
		3960,
		"excitement-scrapped",
		"EXcitement Scrapped",
		"AstralFaif's Titan SFM scene of a crowd of Titan players around a glowing dome, a crowned Soldier and a mercenary in sunglasses and a Santa hat up front.",
		`${REEL} It was also a banner on the old one.`,
		"Epic"
	),
	exCard(
		3961,
		"the-line-up",
		"The Line-Up",
		"AstralFaif's Titan SFM scene of a crowd of RED Titan players posing against a bare wall, guns up.",
		REEL,
		"Epic"
	),
	exCard(
		3962,
		"fireplace",
		"Fireplace",
		"AstralFaif's Titan SFM scene of a Christmas tree, presents and stockings by a roaring fireplace.",
		REEL,
		"Rare"
	),
	exCard(
		3963,
		"noticeboard",
		"Noticeboard",
		"AstralFaif's Titan SFM scene of a Heavy studying the posters on a corkboard, a Movie Night flyer among them.",
		REEL,
		"Rare"
	),
	...SERIES_4_LATE_CARDS,
];
