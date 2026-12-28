// The pets docs page (apps/fumadocs/content/docs/economy/pets.mdx) quotes the
// odds, levels, perks and foods: each number on it is compared with the
// constant the server rolls or counts with. Pure: no database.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PET_BABY_DAYS } from "@hype/contracts/pets/age";
import { PET_BASE_TOTAL } from "@hype/contracts/pets/battle-bases";
import {
	PET_BATTLE_LEVEL_PCT,
	PET_BATTLE_MOODS,
	PET_BATTLE_RARITY_PCT,
} from "@hype/contracts/pets/battle-stats";
import { petOneIn } from "@hype/contracts/pets/boards";
import {
	PET_BRED_UNUSUAL_PCT,
	PET_BREEDING_AT_ONCE,
	PET_BREEDING_FEES,
	PET_BREEDING_HOURS,
	PET_MUTATION_PCT,
	PET_SAME_EFFECT_PCT,
} from "@hype/contracts/pets/breeding";
import {
	PET_FAVOURITE_BONUS,
	PET_FED_ABOVE,
	PET_FOODS,
	PET_FULL_MINUTES,
} from "@hype/contracts/pets/care";
import {
	CHEST_EGG_ONE_IN,
	CHEST_EGG_WEIGHTS,
	CHEST_EGGS_FROM,
} from "@hype/contracts/pets/chest-eggs";
import {
	PET_EARNED_TITLE_KEYS,
	PET_EARNED_TITLES,
} from "@hype/contracts/pets/earned-titles";
import {
	EGG_DROPS,
	EGG_PLAY_MINUTES,
	type EggSource,
	PET_EGGS_PER_DAY,
} from "@hype/contracts/pets/egg-drops";
import { PET_EGG_POOLS } from "@hype/contracts/pets/egg-pools";
import { PET_EGG_KEYS, PET_EGG_RARITY } from "@hype/contracts/pets/eggs";
import { PET_FEMALE_PCT } from "@hype/contracts/pets/gender";
import { PET_COLOURS } from "@hype/contracts/pets/gene-looks";
import {
	PET_BATTLE_ROLL_MAX,
	PET_MOODS,
	PET_RARITIES,
	PET_RARITY_ODDS,
	PET_ROLL_ODDS,
	PET_ROLLED_PERKS,
	type PetGenes,
	type PetRarity,
} from "@hype/contracts/pets/genes";
import { PET_NAME_MAX } from "@hype/contracts/pets/names";
import {
	PET_LEVEL_MAX,
	PET_LEVEL_XP,
	PET_PERK_CAP,
	petPerks,
} from "@hype/contracts/pets/perks";
import { PET_LITTER_LIMIT, PET_REST_DAYS } from "@hype/contracts/pets/rest";
import { EGG_SPECIES, PET_SIZE_LIMITS } from "@hype/contracts/pets/species";
import {
	STRAY_MINUTES,
	STRAY_PLAY_HOURS,
	STRAY_RARITY_ODDS,
	STRAY_RELEASED_ONE_IN,
	STRAY_RUN_PCT,
	STRAY_WIN_PCT,
	STRAYS_PER_DAY,
} from "@hype/contracts/pets/strays";
import {
	LEFT_OUT_PET_EFFECTS,
	UNUSUAL_PET_CHANCE_PCT,
} from "@hype/contracts/pets/unusual";
import { UNUSUAL_PET_EFFECTS } from "@hype/contracts/pets/unusual-list";
import {
	PET_MOOD_NAMES,
	PET_PERK_NAMES,
	petPercent,
} from "@hype/contracts/pets/words";
import { RANDOM_WEAPON_CHESTS } from "@hype/contracts/random-weapons";
import { UNUSUAL_TITLE_CHANCE_PCT } from "@hype/contracts/unusual-effects";

import { PET_WEEK } from "./services/challenges/pet-week-pack";
import { PET_WEEK_EVENT } from "./services/events/seasonal-seed";
import { FOUND_EGGS, PET_ITEMS } from "./services/inventory/pet-items";
import { PET_TITLE_ITEMS } from "./services/inventory/pet-title-items";

const page = readFileSync(
	join(import.meta.dir, "../../fumadocs/content/docs/economy/pets.mdx"),
	"utf8"
).replaceAll("\r\n", "\n");

const row = (...cells: (string | number)[]) => `| ${cells.join(" | ")} |`;

/** What an item costs, the way the docs write credits. */
const priceOf = (name: string): string => {
	const cents = PET_ITEMS.find((item) => item.name === name)?.price ?? 0;
	return `$${(cents / 100).toFixed(2)} credits`;
};

/** The XP perk of a fed pet with that perk alone. */
const alone = (rarity: PetRarity, level: number): string => {
	const genes: PetGenes = {
		perk1: { hidden: [0, 0], shown: 1 },
		strength: { hidden: [0, 0], shown: PET_RARITIES.indexOf(rarity) },
	};
	return petPercent(petPerks(genes, level, "fed").xp ?? 0);
};

/** The words of the page for each way to find an egg. */
const FINDS: Record<EggSource, string> = {
	container: "Search a trash bag or a cardboard box",
	legendDefeat: "Get loot for a defeated Legend",
	legendRobot: "Get loot from a Legend robot",
	mission:
		"Finish an MvM or Machine Attacks mission that pays a [rating bonus](/docs/getting-started/levels#mvm-mission-ratings)",
	play: `Play on a team, every ${EGG_PLAY_MINUTES} minutes`,
	specialRobot: "Pick up the weapon of a giant robot",
};

describe("the pets docs quote the rules", () => {
	test.each([...PET_RARITIES])("what an egg gives: %s", (rarity) => {
		const at = PET_RARITIES.indexOf(rarity);
		expect(page).toContain(
			row(
				rarity,
				petPercent(PET_RARITY_ODDS[rarity]),
				`${PET_ROLL_ODDS.effectPct[at]}%`,
				`${PET_ROLL_ODDS.secondPerkPct[at]}%`
			)
		);
	});

	test.each([...PET_EGG_KEYS])("the odds of a found egg: %s", (key) => {
		const { odds } = PET_EGG_POOLS[key];
		expect(page).toContain(
			row(
				`**${PET_EGG_RARITY[key]}**`,
				...PET_RARITIES.map((rarity) => petPercent(odds[rarity]))
			)
		);
	});

	test("where eggs are found", () => {
		for (const [source, words] of Object.entries(FINDS)) {
			const { oneIn, weights } = EGG_DROPS[source as EggSource];
			const shares = PET_EGG_KEYS.map((key) =>
				weights[key] > 0 ? petPercent(weights[key]) : "Never"
			);
			expect(page).toContain(row(words, `1 in ${oneIn}`, ...shares));
		}
		expect(page).toContain(`up to **${PET_EGGS_PER_DAY} eggs a day**`);
	});

	test("eggs in chests (#3609)", () => {
		for (const chest of RANDOM_WEAPON_CHESTS) {
			expect(page).toContain(
				row(
					`**${chest}**`,
					`1 in ${CHEST_EGG_ONE_IN}`,
					...PET_EGG_KEYS.map((key) =>
						petPercent(CHEST_EGG_WEIGHTS[chest][key])
					)
				)
			);
		}
		const day = CHEST_EGGS_FROM.toLocaleDateString("en-GB", {
			day: "numeric",
			month: "long",
			timeZone: "UTC",
			year: "numeric",
		});
		expect(page).toContain(`made since **${day}** can give an egg`);
		const chests = readFileSync(
			join(import.meta.dir, "../../fumadocs/content/docs/economy/chests.mdx"),
			"utf8"
		);
		expect(chests).toContain(`made since **${day}**`);
		expect(chests).toContain(`**1 in ${CHEST_EGG_ONE_IN}** times`);
	});

	test.each([...PET_RARITIES])("a meal for a stray: %s", (rarity) => {
		expect(page).toContain(
			row(rarity, `${STRAY_WIN_PCT[rarity]}%`, `${STRAY_RUN_PCT[rarity]}%`)
		);
		const share = `${STRAY_RARITY_ODDS[rarity] / 10}%`;
		expect(page).toMatch(new RegExp(`${share} (?:are )?${rarity}`, "u"));
	});

	test("when strays come", () => {
		const { max, min } = STRAY_PLAY_HOURS;
		expect(page).toContain(`stays for **${STRAY_MINUTES} minutes**`);
		expect(page).toContain(`after **${min} to ${max} hours** of`);
		expect(page).toContain(`win over **${STRAYS_PER_DAY} pets a day**`);
		expect(page).toContain(`one stray in **${STRAY_RELEASED_ONE_IN}** is`);
	});

	test("the rest of an egg", () => {
		expect(page).toContain(`**${EGG_SPECIES.length} species**`);
		expect(page).toContain(`costs **${priceOf("Pet Egg")}**`);
		expect(page).toContain(`in ${PET_ROLL_ODDS.colourPct}% of the hatches`);
		expect(page).toContain(`in ${PET_ROLL_ODDS.skinPct}% of the hatches`);
		expect(page).toContain(
			`between ${PET_SIZE_LIMITS.min}% and ${PET_SIZE_LIMITS.max}%`
		);
		for (const mood of PET_MOODS) {
			expect(page).toContain(mood);
		}
	});

	test("gender and age (#2017)", () => {
		expect(page).toContain(
			`- **A gender**: female in ${PET_FEMALE_PCT}% of the hatches`
		);
		expect(page).toContain(`a **baby for ${PET_BABY_DAYS} days**`);
	});

	test("breeding (#2017)", () => {
		for (const rarity of PET_RARITIES) {
			const dollars = (PET_BREEDING_FEES[rarity] / 100).toLocaleString(
				"en-US",
				{ minimumFractionDigits: 2 }
			);
			expect(page).toContain(row(rarity, `$${dollars} credits`));
		}
		for (const [at, name] of ["First", "Second", "Third", "Fourth"].entries()) {
			expect(page).toContain(row(name, `${PET_REST_DAYS[at]} days`));
		}
		expect(page).toContain(`have **${PET_LITTER_LIMIT} litters** in its life`);
		expect(page).toContain(`hatch after **${PET_BREEDING_HOURS / 24} days**`);
		expect(PET_BREEDING_AT_ONCE).toBe(1);
		expect(page).toContain("can have **one** such egg at a time");
		expect(page).toContain(`a **${PET_MUTATION_PCT}%** chance to be a new one`);
		const [none, one, two] = PET_BRED_UNUSUAL_PCT;
		expect(page).toContain(
			`in **${none}%** of the hatches, **${one}%** with one Unusual parent and **${two}%** with two`
		);
		expect(PET_SAME_EFFECT_PCT).toBe(50);
		expect(page).toContain("half of the Unusual young have the effect");
	});

	test("levels", () => {
		expect(page).toContain(`highest level is **${PET_LEVEL_MAX}**`);
		for (const [at, xp] of PET_LEVEL_XP.entries()) {
			expect(page).toContain(row(at + 1, xp.toLocaleString("en-US")));
		}
	});

	test.each([...PET_RARITIES])("perks: %s", (rarity) => {
		expect(page).toContain(
			row(rarity, alone(rarity, 1), alone(rarity, PET_LEVEL_MAX))
		);
	});

	test("what a perk can be, and the cap", () => {
		for (const perk of PET_ROLLED_PERKS) {
			expect(page).toContain(`- **${PET_PERK_NAMES[perk]}**`);
		}
		expect(page).toContain(`more than **${petPercent(PET_PERK_CAP)}**`);
	});

	test("battle stats (#3611)", () => {
		expect(page).toContain(`always add up to **${PET_BASE_TOTAL}**`);
		expect(page).toContain(`rolled **1 to ${PET_BATTLE_ROLL_MAX}** on top`);
		expect(page).toContain(`Health**: 1 to ${PET_BATTLE_ROLL_MAX} each`);
		expect(page).toContain(
			`after the first gives **${PET_BATTLE_LEVEL_PCT}%** more`
		);
		expect(page).toContain(
			`above Common gives **${PET_BATTLE_RARITY_PCT}%** more`
		);
		for (const mood of PET_MOODS) {
			const { attack, defence, health } = PET_BATTLE_MOODS[mood];
			const more = [
				attack ? `${attack}% Attack` : "",
				defence ? `${defence}% Defence` : "",
				health ? `${health}% Health` : "",
			].filter(Boolean);
			expect(page).toContain(row(PET_MOOD_NAMES[mood], more.join(" and ")));
		}
	});

	test("food", () => {
		expect(page).toContain(`lasts **${PET_FULL_MINUTES / 60} hours** of play`);
		expect(page).toContain(
			row("Fed", `More than ${PET_FED_ABOVE}%`, "In full")
		);
		expect(PET_FAVOURITE_BONUS).toBe(50);
		expect(page).toContain("fills half as much again");
		for (const { fill, name } of Object.values(PET_FOODS)) {
			expect(page).toContain(row(name, `${fill}%`));
			expect(page).toContain(row(name, `${fill}%`, priceOf(name)));
		}
	});

	test("Unusual pets", () => {
		expect(page).toContain(
			`has a **${UNUSUAL_PET_CHANCE_PCT}%** chance to hatch **Unusual**`
		);
		expect(page).toContain(`**${UNUSUAL_PET_EFFECTS.length} effects**`);
		for (const { name, why } of LEFT_OUT_PET_EFFECTS) {
			expect(page).toContain(
				row(name, `${why.charAt(0).toUpperCase()}${why.slice(1)}`)
			);
		}
	});

	test("pet titles", () => {
		expect(page).toContain(`There are **${PET_TITLE_ITEMS.length}** in the`);
		for (const { price, quality } of PET_TITLE_ITEMS) {
			expect(page).toContain(
				row(quality, `$${(price / 100).toFixed(2)} credits`)
			);
		}
		expect(page).toContain(
			`from a chest has a **${UNUSUAL_TITLE_CHANCE_PCT}%** chance`
		);
		for (const key of PET_EARNED_TITLE_KEYS) {
			const { how, text } = PET_EARNED_TITLES[key];
			expect(page).toContain(row(text, how));
		}
	});

	test("the pet book has a place for every kind", () => {
		expect(page).toContain(row("Species", EGG_SPECIES.length));
		expect(page).toContain(row("Rarities", PET_RARITIES.length));
		expect(page).toContain(row("Colours", PET_COLOURS.filter(Boolean).length));
		expect(page).toContain(row("Unusual effects", UNUSUAL_PET_EFFECTS.length));
	});

	test("the odds on the Rarest board", () => {
		const odds = (unusual: boolean) =>
			`1 in ${petOneIn("Mythic", unusual).toLocaleString("en-US")}`;
		expect(page).toContain(
			`a Mythic pet is **${odds(false)}** and a Mythic\nUnusual pet **${odds(true)}**`
		);
	});

	test("the goals of Pet Week", () => {
		for (const { description, name } of PET_WEEK.challenges) {
			expect(page).toContain(row(name, description.slice(0, -1)));
		}
	});

	test("the dates of Pet Week, here and on the events page", () => {
		const { endsAt, startsAt } = PET_WEEK_EVENT;
		expect(PET_WEEK.unlockAt).toEqual(startsAt);
		expect(PET_WEEK.expiresAt).toEqual(endsAt);
		for (const at of [startsAt, endsAt]) {
			expect(page).toContain(
				`**${at.getUTCDate()} January ${at.getUTCFullYear()} at ${at.getUTCHours()}:00 UTC**`
			);
		}
	});

	test("the rewards of Pet Week", () => {
		const items = [...PET_ITEMS, ...FOUND_EGGS];
		const nameOf = (id?: number) =>
			items.find(({ legacyId }) => legacyId === id)?.name;
		const [xp, gems, treat] = PET_WEEK.rewards ?? [];
		expect(page).toContain(
			`**${xp?.quantity.toLocaleString("en-US")} XP**, **${gems?.quantity} Gems** and **${treat?.quantity} ${nameOf(treat?.itemLegacyId)}**`
		);
		const [egg] = PET_WEEK.challenges[0]?.rewards ?? [];
		expect(page).toContain(`gives you a **${nameOf(egg?.itemLegacyId)}**`);
	});

	test("names", () => {
		expect(page).toContain(`**${PET_NAME_MAX} characters**`);
	});
});
