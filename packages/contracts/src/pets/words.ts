// The words of a pet (#1608), the same in the inventory, a trade, a listing,
// a notification and the docs: its colours, effects and perks by name, its
// facts as label and value, and as short lines for a card.
//
// Pure data and functions, no zod: web and native import this file. It is on
// every page with an item card, so it does not load the list of species.
import { formatSerial } from "../item-history-limits";
import { quoted } from "../item-tags";
import { petAgeWords, petBirthdayText } from "./age";
import { petPower } from "./battle";
import type { PetHunger } from "./care";
import type { PetCopyView, PetPerkAmount } from "./copy-view";
import { petGenderText } from "./gender";
import { PET_COLOURS, PET_EFFECTS, PET_SIZE_NORMAL } from "./gene-looks";
import type { PetMood, PetPerk } from "./genes";
import { petLittersText } from "./rest";

/** A name for each of PET_COLOURS, in the same order. */
export const PET_COLOUR_NAMES = [
	"None",
	"Red",
	"Orange",
	"Yellow",
	"Green",
	"Teal",
	"Blue",
	"Purple",
	"Pink",
	"Brown",
	"Grey",
	"White",
] as const;

/** TF2's name of each of PET_EFFECTS, in the same order. */
export const PET_EFFECT_NAMES = [
	"None",
	"Calm Snowfall",
	"Autumn Breeze",
	"Wispful Wings",
	"Aurora Skies",
	"Stellar Orbit",
	"Delightful Doves",
	"Sizzling",
	"Halcyon Halo",
] as const;

export const PET_MOOD_NAMES: Readonly<Record<PetMood, string>> = {
	brave: "Brave",
	calm: "Calm",
	curious: "Curious",
	lazy: "Lazy",
	playful: "Playful",
	shy: "Shy",
};

/** What each perk raises or lowers, as it stands after the percent. */
export const PET_PERK_NAMES: Readonly<Record<PetPerk, string>> = {
	cash: "MvM cash",
	contracts: "contract XP",
	credits: "credits",
	luck: "drop luck",
	present: "daily present",
	wear: "custom weapon wear",
	xp: "XP",
};

/** The perks that make a number smaller: less wear is better. */
const LOWERS: ReadonlySet<PetPerk> = new Set(["wear"]);

const HUNGER_WORDS: Readonly<Record<PetHunger, string>> = {
	fed: "Fed",
	hungry: "Hungry, half of its perks",
	starving: "Starving, no perks",
};

export const petHungerWords = (hunger: PetHunger): string =>
	HUNGER_WORDS[hunger];

/** "4.5%" of 45 tenths. */
export const petPercent = (tenths: number): string => `${tenths / 10}%`;

/** "+4.5% XP", "-3% custom weapon wear". */
export const petPerkText = ({ key, tenths }: PetPerkAmount): string =>
	`${LOWERS.has(key) ? "-" : "+"}${petPercent(tenths)} ${PET_PERK_NAMES[key]}`;

/** "+2.7% XP, +1.8% credits"; "None" for a pet without a perk. */
export const petPerksText = (perks: readonly PetPerkAmount[]): string =>
	perks.map(petPerkText).join(", ") || "None";

const nameIn = (
	keys: readonly string[],
	names: readonly string[],
	key: string
): string => (key ? (names[keys.indexOf(key)] ?? "") : "");

/** "Blue"; "" for a pet without a tint. */
export const petColourName = (colour: string): string =>
	nameIn(PET_COLOURS, PET_COLOUR_NAMES, colour);

/** "Calm Snowfall"; "" for a pet without an effect. */
export const petEffectName = (effect: string): string =>
	nameIn(PET_EFFECTS, PET_EFFECT_NAMES, effect);

/**
 * The skin a species normally has where that is not 0, by its number: a copy of
 * those in ./species-rows (the test compares them).
 */
export const PET_NORMAL_SKINS: Readonly<Record<number, number>> = {
	9: 7,
	10: 6,
	11: 11,
	12: 15,
	13: 3,
	72: 2,
};

/** "Number 2"; "" for the skin its species normally has. */
const otherSkin = ({ skin, species }: PetCopyView): string =>
	skin === (PET_NORMAL_SKINS[species] ?? 0) ? "" : `Number ${skin}`;

export interface PetFact {
	label: string;
	/** A colour sample next to the text, "#RRGGBB". */
	swatch?: string;
	text: string;
}

/**
 * Its gender, age, birthday and litters (#2017); "" for each in the kept result
 * of a bulk job from before a pet had them.
 */
function lifeOf(pet: PetCopyView, now: Date) {
	const {
		born,
		gender,
		grownAt,
		litters = 0,
		restsUntil,
	}: Partial<PetCopyView> = pet;
	const hatched = born ? new Date(born) : null;
	return {
		age: hatched
			? petAgeWords(
					{ born: hatched, grownAt: grownAt ? new Date(grownAt) : null },
					now
				)
			: "",
		birthday: hatched ? petBirthdayText(hatched) : "",
		gender: gender ? petGenderText(gender) : "",
		litters: petLittersText(
			litters,
			restsUntil ? new Date(restsUntil) : null,
			now
		),
	};
}

/** Its battle stats; none in a result that was kept from before them. */
const battleFacts = ({ stats }: Partial<PetCopyView>): PetFact[] =>
	stats
		? [
				{ label: "Strength", text: String(petPower(stats)) },
				{ label: "Attack", text: String(stats.attack) },
				{ label: "Defence", text: String(stats.defence) },
				{ label: "Health", text: String(stats.health) },
			]
		: [];

/** The same as one line: "Attack 87, Defence 75, Health 108". */
const battleLine = ({ stats }: Partial<PetCopyView>): string =>
	stats
		? `Attack ${stats.attack}, Defence ${stats.defence}, Health ${stats.health}`
		: "";

/** Everything to know about a pet, a label and a value each. */
export function petFacts(pet: PetCopyView, now = new Date()): PetFact[] {
	const life = lifeOf(pet, now);
	const facts: PetFact[] = [
		{ label: "Name", text: pet.name ? quoted(pet.name) : "" },
		{ label: "Title", text: pet.title },
		{ label: "Species", text: pet.speciesName },
		{ label: "Gender", text: life.gender },
		{ label: "Rarity", text: pet.rarity },
		{ label: "Level", text: String(pet.level) },
		...battleFacts(pet),
		{ label: "Age", text: life.age },
		{ label: "Birthday", text: life.birthday },
		{ label: "Hunger", text: petHungerWords(pet.hunger) },
		{ label: "Perks", text: petPerksText(pet.perks) },
		{ label: "Personality", text: PET_MOOD_NAMES[pet.mood] },
		{
			label: "Colour",
			text: petColourName(pet.colour),
			...(pet.colour ? { swatch: `#${pet.colour}` } : {}),
		},
		{ label: "Skin", text: otherSkin(pet) },
		{ label: "Size", text: `${pet.size}%` },
		{ label: "Effect", text: petEffectName(pet.effect) },
		{
			label: "Generation",
			text: pet.generation > 1 ? String(pet.generation) : "",
		},
		{ label: "Litters", text: life.litters },
		{ label: "Parents", text: pet.parents.map(formatSerial).join(" and ") },
	];
	return facts.filter((fact) => fact.text !== "");
}

/**
 * The same in a few short lines, for a card or a sentence that already has the
 * species and the rarity as the item's name and quality.
 */
export function petLines(pet: PetCopyView, now = new Date()): string[] {
	const { age, gender, litters } = lifeOf(pet, now);
	const colour = petColourName(pet.colour);
	const effect = petEffectName(pet.effect);
	const skin = otherSkin(pet);
	return [
		pet.name ? `Named ${quoted(pet.name)}` : "",
		pet.title ? `Titled ${quoted(pet.title)}` : "",
		[gender, age.toLowerCase()].filter(Boolean).join(", "),
		`Level ${pet.level}, ${PET_MOOD_NAMES[pet.mood]}`,
		battleLine(pet),
		petHungerWords(pet.hunger),
		pet.perks.length > 0 ? petPerksText(pet.perks) : "",
		colour ? `Colour: ${colour}` : "",
		skin ? `Skin: ${skin}` : "",
		pet.size === PET_SIZE_NORMAL ? "" : `Size: ${pet.size}%`,
		effect ? `Effect: ${effect}` : "",
		litters ? `Litters: ${litters}` : "",
		pet.parents.length > 0
			? `Parents: ${pet.parents.map(formatSerial).join(" and ")}`
			: "",
	].filter(Boolean);
}

/** The same as one sentence: `Named "Rex", ♀ Female, 12 days old, Level 3, Calm, Fed`. */
export const petBrief = (pet: PetCopyView, now = new Date()): string =>
	petLines(pet, now).join(", ");
