import { describe, expect, test } from "bun:test";

import { type ClassCatalog, outfitFor } from "../src/catalog";

const demoman: ClassCatalog = {
	class: "demoman",
	items: {
		"1": { m: "weapons/c_models/c_bottle/c_bottle", n: "Bottle", s: "melee" },
		"19": {
			a: "secondary",
			m: "weapons/c_models/c_grenadelauncher/c_grenadelauncher",
			n: "Grenade Launcher",
			s: "primary",
		},
		"20": {
			a: "primary",
			m: "weapons/w_models/w_stickybomb_launcher",
			n: "Stickybomb Launcher",
			s: "secondary",
		},
		"131": {
			m: "weapons/c_models/c_targe/c_targe",
			n: "Chargin' Targe",
			s: "secondary",
			w: 1,
		},
		"132": {
			m: "weapons/c_models/c_claymore/c_claymore",
			n: "Eyelander",
			s: "melee",
			x: "weapons/c_models/c_claymore/c_claymore_sheath",
		},
		"200": {
			b: { hat: 1, smile: 0 },
			m: "player/items/demo/demo_hat",
			n: "Hat",
			s: "cosmetic",
		},
		"201": { b: { shoes: 1 }, n: "Bare feet", s: "cosmetic" },
		// A hat whose second style has no model of its own (the asset tool
		// writes "" for a style model the converter could not write).
		"202": {
			b: { hat: 1 },
			m: "player/items/demo/demo_hat",
			n: "Hat with a bare style",
			s: "cosmetic",
			st: { "1": { b: { smile: 1 }, m: "" } },
		},
	},
	stock: { melee: 1, primary: 19, secondary: 20 },
	v: 1,
};

describe("outfitFor", () => {
	test("stands in the pose of the held weapon's anim slot", () => {
		// TF2 holds the Grenade Launcher in stand_SECONDARY and the
		// Stickybomb Launcher in stand_PRIMARY.
		const launcher = outfitFor(demoman, []);
		expect([launcher.held, launcher.pose]).toEqual(["primary", "secondary"]);
		const sticky = outfitFor(demoman, [], "secondary");
		expect([sticky.held, sticky.pose]).toEqual(["secondary", "primary"]);
		const bottle = outfitFor(demoman, [], "melee");
		expect([bottle.held, bottle.pose]).toEqual(["melee", "melee"]);
	});

	test("a worn weapon gives no pose; the next held one does", () => {
		const shield = outfitFor(demoman, [{ defindex: 131 }], "secondary");
		expect([shield.held, shield.pose]).toEqual(["primary", "secondary"]);
	});

	test("marks only the weapon in his hands as held", () => {
		const outfit = outfitFor(demoman, [{ defindex: 131 }, { defindex: 200 }]);
		expect(outfit.held).toBe("primary");
		const held = outfit.items.filter((item) => item.held);
		expect(held.map((item) => item.model)).toEqual([
			"weapons/c_models/c_grenadelauncher/c_grenadelauncher",
		]);
		expect(outfit.items.map((item) => item.model)).toContain(
			"weapons/c_models/c_targe/c_targe"
		);
	});

	test("carries the body groups an item sets, even without a model", () => {
		const outfit = outfitFor(demoman, [{ defindex: 200 }, { defindex: 201 }]);
		const groups = outfit.items
			.filter((item) => Object.keys(item.bodygroups ?? {}).length > 0)
			.map((item) => [item.model, item.bodygroups]);
		expect(groups).toEqual([
			["player/items/demo/demo_hat", { hat: 1 }],
			["", { shoes: 1 }],
		]);
	});

	test("a style with an empty model wears none, not the item's own", () => {
		const cosmetics = (style?: number) =>
			outfitFor(demoman, [{ defindex: 202, style }]).items.filter(
				(item) => !item.model.includes("c_models")
			);
		expect(cosmetics().map((item) => item.model)).toEqual([
			"player/items/demo/demo_hat",
		]);
		expect(cosmetics(1)).toEqual([
			{ bodygroups: { hat: 1, smile: 1 }, model: "" },
		]);
	});

	const heldModels = (outfit: ReturnType<typeof outfitFor>) =>
		outfit.items
			.filter((item) => item.held)
			.map((item) => item.model.split("/").pop());

	test("a strict hold holds that slot's weapon only, worn ones still on", () => {
		const outfit = outfitFor(demoman, [{ defindex: 131 }], { slot: "melee" });
		expect(outfit.held).toBe("melee");
		expect(heldModels(outfit)).toEqual(["c_bottle"]);
		expect(outfit.items.map((item) => item.model.split("/").pop())).toContain(
			"c_targe"
		);
	});

	test("a strict hold leaves out weapons with animations of their own", () => {
		const picks = [{ defindex: 132 }];
		const avoided = outfitFor(demoman, picks, { avoid: [132], slot: "melee" });
		expect(heldModels(avoided)).toEqual(["c_bottle"]);
		const only = outfitFor(demoman, [], { only: [132], slot: "melee" });
		expect(heldModels(only)).toEqual(["c_claymore"]);
	});

	test("a strict hold with no weapon that fits holds none", () => {
		const outfit = outfitFor(demoman, [], { only: [999], slot: "melee" });
		expect(outfit.held).toBeUndefined();
		expect(heldModels(outfit)).toEqual([]);
	});

	test("a held weapon's sheath is worn, not held", () => {
		const outfit = outfitFor(demoman, [{ defindex: 132 }], "melee");
		expect(outfit.held).toBe("melee");
		expect(
			outfit.items.map((item) => [item.model.split("/").pop(), item.held])
		).toEqual([
			["c_claymore", true],
			["c_claymore_sheath", undefined],
		]);
	});

	test("a weapon left in the pack sets only the Gunslinger's arm", () => {
		const engineer: ClassCatalog = {
			class: "engineer",
			items: {
				"9": {
					m: "weapons/c_models/c_shotgun/c_shotgun",
					n: "Shotgun",
					s: "primary",
				},
				"142": {
					b: { rightarm: 1 },
					m: "weapons/c_models/c_engineer_gunslinger",
					n: "Gunslinger",
					s: "melee",
				},
				"43": {
					b: { hands: 1 },
					m: "weapons/c_models/c_boxing_gloves/c_boxing_gloves",
					n: "Killing Gloves of Boxing",
					s: "melee",
				},
			},
			stock: { primary: 9 },
			v: 1,
		};
		const armed = outfitFor(engineer, [{ defindex: 142 }]);
		expect(armed.held).toBe("primary");
		expect(armed.items).toContainEqual({
			bodygroups: { rightarm: 1 },
			model: "",
		});
		const gloved = outfitFor(engineer, [{ defindex: 43 }]);
		expect(gloved.items.map((item) => item.bodygroups)).not.toContainEqual({
			hands: 1,
		});
	});
});
