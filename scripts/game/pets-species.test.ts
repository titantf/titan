// Pets as items (#1608): the species in @hype/contracts and pets.cfg are the
// same pets. An owned pet is stored by its number in that file, so a number
// that moves would turn one pet into another. `bun run game:test`.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isPetFoodKey } from "../../packages/contracts/src/pets/care";
import {
	PET_SIZE_LIMITS,
	PET_SPECIES,
	petSkins,
} from "../../packages/contracts/src/pets/species";

const ROOT = join(import.meta.dir, "..", "..");
const CONFIG = readFileSync(
	join(ROOT, "game/tf/addons/sourcemod/configs/pets.cfg"),
	"utf8"
).replaceAll("\r\n", "\n");

const PET_BLOCK = /\n\t"(\d+)"\s*\n\t\{(.*?)\n\t\}/gs;
const SKIN_NAME = /"skin_\d+_name"/g;
const KEY_VALUE = /\n\t\t"(\w+)"\s+"([^"]*)"/g;

const KEYS = new Map(
	[...CONFIG.matchAll(PET_BLOCK)].map(([, number, block]) => [
		Number(number),
		new Map(
			[...(block ?? "").matchAll(KEY_VALUE)].map((m) => [m[1], m[2] ?? ""])
		),
	])
);

const IN_CONFIG = [...KEYS].map(([id, keys]) => {
	const numberOf = (key: string, without: number) =>
		Number(keys.get(key)?.trim() || without);
	const skins = numberOf("skins", 1);
	const numbers = Array.from({ length: skins }, (_, at) =>
		numberOf(`skin_${at + 1}_number`, at)
	);
	return {
		colourable: keys.get("can_be_colored")?.trim() === "1",
		favourite: keys.get("favourite_food") ?? "",
		id,
		name: keys.get("name")?.trim() ?? "",
		size: {
			max: numberOf("size_max", PET_SIZE_LIMITS.max),
			min: numberOf("size_min", PET_SIZE_LIMITS.min),
		},
		skin: numberOf("skin", 0),
		skinNumbers: numbers.some((skin, at) => skin !== at) ? numbers : undefined,
		skins,
	};
});

describe("pets.cfg and the species in @hype/contracts", () => {
	test("have the same pets under the same numbers", () => {
		expect(IN_CONFIG.map(({ id }) => id)).toEqual(
			IN_CONFIG.map((_pet, at) => at + 1)
		);
		expect(IN_CONFIG.length).toBeGreaterThanOrEqual(161);
		// A difference: change packages/contracts/src/pets/species-rows.ts too.
		const inContract: unknown[] = [...PET_SPECIES.values()];
		expect(inContract).toEqual(IN_CONFIG);
	});

	test("a Spy's zombie skins are the zombies, and the Bombonomicon has one skin (#2672)", () => {
		const skinsOf = (id: number) => {
			const species = PET_SPECIES.get(id);
			return species && petSkins(species);
		};
		// 4 to 21 of spy.mdl are his disguises.
		expect(skinsOf(54)).toEqual([0, 1, 2, 3, 22, 23, 24, 25]);
		expect(skinsOf(91)).toEqual([0]);
	});

	test("the MvM Tank is the tank of MvM with its tracks, not the Rome one (#2673)", () => {
		const looks = ["model", "part_1", "part_2", "part_3", "hat"];
		const lookOf = (id: number) => looks.map((key) => KEYS.get(id)?.get(key));
		expect(lookOf(41)).toEqual(lookOf(93));
		expect(lookOf(41)).not.toContain(undefined);
		expect(KEYS.get(41)?.get("model")).not.toBe(KEYS.get(94)?.get("model"));
	});

	test("every rank of the Competitive Badge looks different (#2673)", () => {
		// As TF2 draws them: laurels from II, a star at III, all and a sparkle at the top.
		const steps = [undefined, "laurels", "laurels star"];
		const groups = Array.from({ length: 13 }, (_, at) =>
			KEYS.get(120)?.get(`skin_${at + 1}_groups`)
		);
		expect(groups).toEqual([
			...steps,
			...steps,
			...steps,
			...steps,
			"laurels star sparkle",
		]);
	});

	test("the plugin reads the number and the bodygroups of a skin", () => {
		const plugin = (file: string) =>
			readFileSync(
				join(ROOT, `game/server/plugins/pets_tf2/${file}.sp`),
				"utf8"
			);
		expect(plugin("config")).toContain('"skin_%d_number"');
		expect(plugin("config")).toContain('"skin_%d_groups"');
		expect(plugin("pet")).toContain("Parts_Skin(pet, type, Pet_Skin(");
	});

	test("no species names one skin twice", () => {
		const twice = [...CONFIG.matchAll(PET_BLOCK)].filter(([, , block]) => {
			const named = (block ?? "").match(SKIN_NAME) ?? [];
			return new Set(named).size < named.length;
		});
		expect(twice.map(([, number]) => number)).toEqual([]);
	});

	test("every species likes a food that exists", () => {
		const without = IN_CONFIG.filter((pet) => !isPetFoodKey(pet.favourite));
		expect(without).toEqual([]);
	});

	test("no size limit goes past what a pet may ever be", () => {
		const outside = IN_CONFIG.filter(
			({ size }) =>
				size.min < PET_SIZE_LIMITS.min ||
				size.max > PET_SIZE_LIMITS.max ||
				size.min > size.max
		);
		expect(outside).toEqual([]);
	});
});
