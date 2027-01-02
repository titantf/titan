/// <reference types="bun" />
// The pets that open in 3D (#2037) are the pets of the game: every species has
// its file, and the effects are those of TF2's effect list.
import { describe, expect, test } from "bun:test";
import { PET_EFFECTS } from "@hype/contracts/pets/gene-looks";
import { PET_SPECIES } from "@hype/contracts/pets/species";
import { UNUSUAL_HAT_ROWS } from "@hype/contracts/unusual-hat-rows";

import { petKindLook } from "./pet-kind-look";
import {
	PET_EFFECT_IDS,
	PETS_WITH_A_MODEL,
	petEffectView,
	petModelOf,
} from "./pet-model";

describe("the models of the pets", () => {
	test("every number up to the last file is a species of the game", () => {
		const numbers = Array.from({ length: PETS_WITH_A_MODEL }, (_, i) => i + 1);
		expect(numbers.filter((id) => !PET_SPECIES.has(id))).toEqual([]);
	});

	test("a pet has the file of its species", () => {
		expect(petModelOf({ species: 1 })).toBe("pets/1.glb");
		expect(petModelOf({ species: PETS_WITH_A_MODEL })).not.toBeNull();
	});

	test("no pet and a species without a file have no model", () => {
		expect(petModelOf(null)).toBeNull();
		expect(petModelOf({ species: 0 })).toBeNull();
		expect(petModelOf({ species: PETS_WITH_A_MODEL + 1 })).toBeNull();
	});
});

describe("a pet of the catalog", () => {
	test("every species is found by its name, in its normal skin", () => {
		for (const { id, name, skin } of PET_SPECIES.values()) {
			expect(petKindLook(name)).toMatchObject({ skin, species: id });
		}
	});

	test("an unknown name has no look", () => {
		expect(petKindLook("Nobody's pet")).toBeNull();
	});
});

test("every small effect of a pet has TF2's number", () => {
	const ids = new Map(
		UNUSUAL_HAT_ROWS.map((row) => {
			const [id, , system = ""] = row.split("|");
			return [system, Number(id)];
		})
	);
	for (const system of PET_EFFECTS.filter(Boolean)) {
		expect(PET_EFFECT_IDS[system]).toBe(ids.get(system) ?? 0);
	}
});

test("an Unusual effect goes before the small one, as in the game", () => {
	const snow = { effect: "unusual_calmsnowfall_parent" };
	const flames = { id: 13, name: "Burning Flames" };
	expect(petEffectView(snow, null)).toEqual({ id: 396, name: "Calm Snowfall" });
	expect(petEffectView(snow, flames)).toBe(flames);
	expect(petEffectView({ effect: "" }, null)).toBeNull();
	expect(petEffectView(null, flames)).toBe(flames);
	expect(petEffectView(null, null)).toBeNull();
});
