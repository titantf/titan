// The genes of a pet (#1608). Every gene has one value that shows and two
// hidden ones, all small whole numbers rolled by the server when it hatches.
// Genes never change on a copy.
//
// A gene a copy does not have reads as 0, and every 0 means "nothing special"
// (size aside, where it means the normal size). So a new gene, a new colour or
// a new perk needs no change to stored pets, and breeding (step 2) can pick
// from the hidden values that are already there. PET_COLOURS, PET_EFFECTS,
// PET_MOODS and PET_PERKS only ever grow at the end: a gene is a place in them.
import { PET_COLOURS, PET_EFFECTS, PET_SIZE_NORMAL } from "./gene-looks";
import { type PetSizeLimits, type PetSpecies, petSkins } from "./species";

export { PET_COLOURS, PET_EFFECTS, PET_SIZE_NORMAL } from "./gene-looks";

export const PET_GENE_KEYS = [
	"attack",
	"colour",
	"defence",
	"effect",
	"health",
	"mood",
	"perk1",
	"perk2",
	"size",
	"skin",
	"strength",
] as const;
export type PetGeneKey = (typeof PET_GENE_KEYS)[number];

export interface PetGene {
	/** Two values that do not show; its young may get one of them. */
	hidden: [number, number];
	/** The value the pet has. */
	shown: number;
}

export type PetGenes = Partial<Record<PetGeneKey, PetGene>>;

/** The rarities a pet can have, by its strength gene (0 to 5). */
export const PET_RARITIES = [
	"Common",
	"Uncommon",
	"Rare",
	"Epic",
	"Legendary",
	"Mythic",
] as const;
export type PetRarity = (typeof PET_RARITIES)[number];

/** How often each rarity comes out of an egg, out of 1000. */
export type PetRarityOdds = Readonly<Record<PetRarity, number>>;

/** The odds of the egg the shop sells; found eggs have others (./egg-pools). */
export const PET_RARITY_ODDS: PetRarityOdds = {
	Common: 500,
	Epic: 60,
	Legendary: 24,
	Mythic: 6,
	Rare: 140,
	Uncommon: 270,
};

/** How it moves, idles and reacts. */
export const PET_MOODS = [
	"calm",
	"playful",
	"shy",
	"brave",
	"lazy",
	"curious",
] as const;
export type PetMood = (typeof PET_MOODS)[number];

/** What a pet can be good at. The perk genes hold the place in it plus 1. */
export const PET_PERKS = [
	"xp",
	"credits",
	"contracts",
	"luck",
	"present",
	"wear",
	"cash",
] as const;
export type PetPerk = (typeof PET_PERKS)[number];

/**
 * The perks a rolled pet can get. `wear` stays out until items wear in a way it
 * can slow down (#1599): no pet gets a perk that does nothing.
 */
export const PET_ROLLED_PERKS: readonly PetPerk[] = PET_PERKS.filter(
	(perk) => perk !== "wear"
);

/* --------------------------------- reading -------------------------------- */

const shownOf = (genes: PetGenes, key: PetGeneKey): number => {
	const value = genes[key]?.shown;
	return Number.isInteger(value) ? (value as number) : 0;
};

const rarityAt = (strength: number): PetRarity =>
	PET_RARITIES[strength] ?? "Common";

/** The rarity of a pet: how strong its perks are. */
export const petRarity = (genes: PetGenes): PetRarity =>
	rarityAt(shownOf(genes, "strength"));

export const petMood = (genes: PetGenes): PetMood =>
	PET_MOODS[shownOf(genes, "mood")] ?? "calm";

/** The particle system it has, "" for none. */
export const petEffect = (genes: PetGenes): string =>
	PET_EFFECTS[shownOf(genes, "effect")] ?? "";

/** Its tint "RRGGBB"; "" for none, and for a species that can't be tinted. */
export const petColour = (genes: PetGenes, species: PetSpecies): string =>
	species.colourable ? (PET_COLOURS[shownOf(genes, "colour")] ?? "") : "";

/** Its real skin number. */
export const petSkin = (genes: PetGenes, species: PetSpecies): number =>
	petSkins(species)[shownOf(genes, "skin")] ?? species.skin;

/** Its size in percent, inside the limits of its species. */
export function petSize(genes: PetGenes, species: PetSpecies): number {
	const { max, min } = species.size;
	const size = shownOf(genes, "size") || PET_SIZE_NORMAL;
	return Math.min(max, Math.max(min, size));
}

/** The one or two perks it has, the first one first. */
export function petPerkKeys(genes: PetGenes): PetPerk[] {
	const keys = (["perk1", "perk2"] as const).flatMap(
		(key) => PET_PERKS[shownOf(genes, key) - 1] ?? []
	);
	return [...new Set(keys)];
}

/** Whether a value read back from the database can be a pet's genes. */
export function isPetGenes(value: unknown): value is PetGenes {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		return false;
	}
	const known: readonly string[] = PET_GENE_KEYS;
	return Object.entries(value).every(([key, gene]) => {
		const { hidden, shown } = (gene ?? {}) as Partial<PetGene>;
		const values: unknown[] = [shown, ...(Array.isArray(hidden) ? hidden : [])];
		return known.includes(key) && values.length === 3
			? values.every((one) => Number.isInteger(one) && Number(one) >= 0)
			: false;
	});
}

/* --------------------------------- rolling -------------------------------- */

/** A number from 0 up to, not including, 1. The server passes its fair one. */
export type RandomSource = () => number;

/** How many in a hundred pets have a tint, another skin than the normal one. */
const COLOURED = 50;
const OTHER_SKIN = 35;
/** How many in a hundred have an effect and a second perk, by rarity. */
const WITH_EFFECT = [2, 4, 8, 16, 35, 70] as const;
const WITH_SECOND_PERK = [0, 15, 35, 60, 85, 100] as const;

/** The highest roll of a battle stat (./battle-stats); the lowest is 1. */
export const PET_BATTLE_ROLL_MAX = 15;

/** The chances above in percent, for the published odds; lists go by rarity. */
export const PET_ROLL_ODDS = {
	colourPct: COLOURED,
	effectPct: WITH_EFFECT,
	secondPerkPct: WITH_SECOND_PERK,
	skinPct: OTHER_SKIN,
} as const;

/** A whole number from 0 up to, not including, `count`. */
const pick = (random: RandomSource, count: number): number =>
	Math.min(count - 1, Math.floor(random() * count));

const chance = (random: RandomSource, percent: number): boolean =>
	random() * 100 < percent;

/** 1 to `count` in `percent` of the rolls, else 0. */
const maybe = (random: RandomSource, percent: number, count: number): number =>
	count > 0 && chance(random, percent) ? 1 + pick(random, count) : 0;

function rollStrength(random: RandomSource, odds: PetRarityOdds): number {
	const total = PET_RARITIES.reduce((sum, r) => sum + odds[r], 0);
	let left = random() * total;
	for (const [strength, rarity] of PET_RARITIES.entries()) {
		left -= odds[rarity];
		if (left < 0) {
			return strength;
		}
	}
	return 0;
}

/** Around the normal size, seldom near a limit. */
function rollSize(random: RandomSource, { max, min }: PetSizeLimits): number {
	const middle = Math.min(max, Math.max(min, PET_SIZE_NORMAL));
	const away = random() - random();
	return Math.round(middle + away * (away < 0 ? middle - min : max - middle));
}

/** The gene of a place in PET_ROLLED_PERKS plus 1; 0 stays 0, for none. */
const perkGene = (place: number): number => {
	const perk = PET_ROLLED_PERKS[place - 1];
	return perk ? PET_PERKS.indexOf(perk) + 1 : 0;
};

/** The place plus 1 of a second perk that is not `first`, or 0. */
function rollSecondPerk(
	random: RandomSource,
	strength: number,
	first: number
): number {
	const other = maybe(
		random,
		WITH_SECOND_PERK[strength] ?? 0,
		PET_ROLLED_PERKS.length - 1
	);
	return other >= first && other > 0 ? other + 1 : other;
}

/** One whole set of values: what shows, or one of the two hidden sets. */
function rollValues(
	random: RandomSource,
	species: PetSpecies,
	odds: PetRarityOdds
): Record<PetGeneKey, number> {
	const strength = rollStrength(random, odds);
	const first = 1 + pick(random, PET_ROLLED_PERKS.length);
	const battle = () => 1 + pick(random, PET_BATTLE_ROLL_MAX);
	return {
		attack: battle(),
		colour: maybe(random, COLOURED, PET_COLOURS.length - 1),
		defence: battle(),
		effect: maybe(random, WITH_EFFECT[strength] ?? 0, PET_EFFECTS.length - 1),
		health: battle(),
		mood: pick(random, PET_MOODS.length),
		perk1: perkGene(first),
		perk2: perkGene(rollSecondPerk(random, strength, first)),
		size: rollSize(random, species.size),
		skin: maybe(random, OTHER_SKIN, species.skins - 1),
		strength,
	};
}

/**
 * The genes of a pet nobody bred, from `random` (the server passes the site's
 * fair generator). The colour is rolled for a species that can't be tinted too:
 * its young could be of another one. The hidden values are rolled at the `odds`
 * of its egg too.
 */
export function rollPetGenes(
	random: RandomSource,
	species: PetSpecies,
	odds: PetRarityOdds = PET_RARITY_ODDS
): Required<PetGenes> {
	const shown = rollValues(random, species, odds);
	const first = rollValues(random, species, odds);
	const second = rollValues(random, species, odds);
	return Object.fromEntries(
		PET_GENE_KEYS.map((key) => [
			key,
			{ hidden: [first[key], second[key]], shown: shown[key] },
		])
	) as unknown as Required<PetGenes>;
}
