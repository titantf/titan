// The page about pet expeditions (economy/pet-expeditions.mdx) quotes the
// chances, hours and rewards: each number on it is compared with the constant
// the server counts with. Pure: no database.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PET_FOODS } from "@hype/contracts/pets/care";
import {
	EXPEDITION_DAILY_FIND,
	EXPEDITION_DAILY_PLACES,
	EXPEDITION_FAILED,
	EXPEDITION_FOOD_PER_HOUR,
	EXPEDITION_HOURS,
	EXPEDITION_LEVEL_RULES,
	EXPEDITION_LEVELS,
	EXPEDITION_MAX_CHANCE,
	EXPEDITION_MAX_PETS,
	EXPEDITION_MAX_TRIPS,
	EXPEDITION_MIN_CHANCE,
	EXPEDITION_MOOD_BONUS,
	EXPEDITION_PLACES,
	EXPEDITION_PLAY_MAX_PCT,
	EXPEDITION_SUCCESS,
	expeditionFood,
	expeditionPay,
} from "@hype/contracts/pets/expeditions";
import { PET_MOOD_NAMES } from "@hype/contracts/pets/words";

const page = readFileSync(
	join(
		import.meta.dir,
		"../../fumadocs/content/docs/economy/pet-expeditions.mdx"
	),
	"utf8"
).replaceAll("\r\n", "\n");

const row = (...cells: (string | number)[]) => `| ${cells.join(" | ")} |`;

test("the page says what the server does", () => {
	const last = EXPEDITION_HOURS.at(-1) ?? 0;
	const hours = `${EXPEDITION_HOURS.slice(0, -1).join(", ")} or ${last}`;
	expect(page).toContain(`up to **${EXPEDITION_MAX_PETS}**`);
	expect(page).toContain(`**${hours} hours**`);
	expect(page).toContain(`**${EXPEDITION_MAX_TRIPS} trips**`);
	expect(page.replaceAll("\n", " ")).toContain(
		`**${EXPEDITION_FOOD_PER_HOUR}% food for every hour**, so it needs ${expeditionFood(last)}% for`
	);
	expect(page).toContain(
		`between **${EXPEDITION_MIN_CHANCE}%** and **${EXPEDITION_MAX_CHANCE}%**`
	);
	expect(page).toContain(`adds **${EXPEDITION_MOOD_BONUS}%**`);
	expect(page).toContain(`up to **${EXPEDITION_PLAY_MAX_PCT}%** of the trip`);
	expect(EXPEDITION_DAILY_FIND).toBe(2);
	expect(page).toContain("**twice** the chance");
	for (const { food, level, moods, name } of [
		...EXPEDITION_PLACES,
		...EXPEDITION_DAILY_PLACES.flat(),
	]) {
		const suits = moods.map((mood) => PET_MOOD_NAMES[mood]).join(" and ");
		const { name: levelName } = EXPEDITION_LEVEL_RULES[level];
		expect(page).toContain(row(name, levelName, suits, PET_FOODS[food].name));
	}
	for (const level of EXPEDITION_LEVELS) {
		const [good, bad] = [true, false].map((success) => {
			const { credits } = expeditionPay(level, { hours: 1, pets: 1, success });
			return `$${(credits / 100).toFixed(2)} credits`;
		});
		expect(page).toContain(row(`Credits, ${level} map`, good ?? "", bad ?? ""));
	}
	expect(page).toContain(
		row("XP for the pet", EXPEDITION_SUCCESS.xp, EXPEDITION_FAILED.xp)
	);
	expect(page).toContain(
		row(
			"A piece of food",
			`1 in ${EXPEDITION_SUCCESS.foodOneIn}`,
			`1 in ${EXPEDITION_FAILED.foodOneIn}`
		)
	);
	expect(page).toContain(
		row("A Pet Egg", `1 in ${EXPEDITION_SUCCESS.eggOneIn}`, "None")
	);
});
