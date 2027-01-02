import { describe, expect, test } from "bun:test";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { petCopyPicture, petPicture } from "@hype/contracts/pets/picture";
import {
	PET_SPECIES,
	type PetSpecies,
	petSkins,
} from "@hype/contracts/pets/species";

import { shownItem } from "@/components/items/preview/preview-from";

// Every pet species has its picture as a file (#1608), and so has every other
// skin a pet can have (#6996).
const ART = join(import.meta.dir, "../../../public/art/pets");
const filesIn = (folder: string) =>
	readdirSync(join(ART, folder))
		.map((file) => `art/pets/${folder}/${file}`)
		.sort();

const species = [...PET_SPECIES.values()];
const pictures = species.map(petPicture);

/** The picture of a pet of `kind` in each of its skins, the normal one first. */
const inEachSkin = (kind: PetSpecies) =>
	petSkins(kind).map((skin) =>
		petCopyPicture({ skin, species: kind.id, speciesName: kind.name })
	);

describe("pet pictures", () => {
	test("no two species share one", () => {
		expect(new Set(pictures).size).toBe(PET_SPECIES.size);
	});

	test("are all in public/art/pets/items, and no more", () => {
		expect(filesIn("items")).toEqual([...pictures].sort());
	});

	test("are named after the species", () => {
		const of = (name: string) => petPicture({ name });
		expect(of("Seal")).toBe("art/pets/items/seal.webp");
		expect(of("Sledder's Sidekick")).toBe(
			"art/pets/items/sledders-sidekick.webp"
		);
		expect(of("TF2 Ghost w/o Hat")).toBe(
			"art/pets/items/tf2-ghost-w-o-hat.webp"
		);
	});
});

describe("the skins of a pet", () => {
	test("the normal one has the picture of the species", () => {
		expect(species.map((kind) => inEachSkin(kind)[0])).toEqual(pictures);
	});

	test("every other one has its own file in public/art/pets/skins, and no more", () => {
		const others = species.flatMap((kind) => inEachSkin(kind).slice(1));
		expect(new Set(others).size).toBe(others.length);
		expect(filesIn("skins")).toEqual(others.sort());
	});

	test("an item shows the skin of this copy, not that of its species", () => {
		const image = "art/pets/items/seal.webp";
		const pet = { skin: 2, species: 1, speciesName: "Seal" };
		const seal = { image, name: "Seal", type: "Pet" };
		expect(shownItem(seal).image).toBe(image);
		expect(shownItem({ ...seal, pet: pet as never }).image).toBe(
			"art/pets/skins/seal-2.webp"
		);
	});
});
