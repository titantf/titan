import { describe, expect, test } from "bun:test";
import { titanTauntDefindex } from "@hype/contracts/taunts";
import { type CatalogEntry, TF_CLASSES, type TfClass } from "@hype/tf-stage";

import type { Kit, KitItem } from "@/components/tf2/loadout-kit";
import {
	kitPayload,
	payloadLoadout,
} from "@/components/tf2/loadouts/loadout-payload";
import { TAUNT_SLOTS } from "@/components/tf2/taunt-slots";

import type { ClassWear } from "../class-wear";
import {
	type Catalogs,
	cantText,
	countText,
	fitsOf,
	isForOneClass,
	lookSwaps,
	offSwaps,
	othersIn,
	stepLines,
	stepsFor,
	swapsOf,
	wearersOf,
} from "./spread-item";

const HATS: Record<string, CatalogEntry> = {
	"378": { n: "Team Captain", r: ["hat"], s: "cosmetic" },
	"501": { n: "Old Hat", r: ["hat"], s: "cosmetic" },
	"502": { n: "Badge", r: ["medal"], s: "cosmetic" },
	"503": { n: "Shirt", r: ["shirt"], s: "cosmetic" },
};
const PAN: Record<string, CatalogEntry> = {
	"264": { n: "Frying Pan", s: "melee" },
};
const TAUNTS: Record<string, CatalogEntry> = {
	"1118": { n: "Conga", s: "taunt" },
	"1157": { n: "Kazotsky Kick", s: "taunt" },
};
/** Every class has its own number for the Shotgun, and its own slot. */
const OWN: Partial<Record<TfClass, Record<string, CatalogEntry>>> = {
	engineer: { "9": { n: "Shotgun", s: "primary" } },
	pyro: { "12": { n: "Shotgun", s: "secondary" } },
	soldier: { "10": { n: "Shotgun", s: "secondary" } },
};

const CATALOGS = Object.fromEntries(
	TF_CLASSES.map((cls) => [
		cls,
		{
			class: cls,
			items: {
				...(cls === "spy" ? {} : HATS),
				...PAN,
				...TAUNTS,
				...OWN[cls],
			},
			stock: {},
			v: 1,
		},
	])
) as Catalogs;

const CAPTAIN: KitItem = {
	defindex: 378,
	paint: 15_185_211,
	spells: ["voices-from-below"],
	unusual: 13,
};

const wear = (
	cls: TfClass,
	kit: Kit = {},
	rest: Partial<ClassWear> = {}
): ClassWear => ({
	cls,
	held: "primary",
	kept: {},
	kit,
	preset: 0,
	random: {},
	...rest,
});

const captainOn = (
	wears: readonly ClassWear[],
	replace?: Parameters<typeof stepsFor>[0]["replace"]
) =>
	stepsFor({
		catalogs: CATALOGS,
		fits: fitsOf(CATALOGS, CAPTAIN, "cosmetic1"),
		replace,
		wears,
	});

const FULL: Kit = {
	cosmetic1: { defindex: 502 },
	cosmetic2: { defindex: 501 },
	cosmetic3: { defindex: 503 },
};

describe("which classes can have an item", () => {
	test("a hat goes with its whole look, but not on the Spy", () => {
		const fits = fitsOf(CATALOGS, CAPTAIN, "cosmetic3");
		expect(fits.medic).toEqual({ item: CAPTAIN, slot: "cosmetic" });
		expect(fits.spy).toBeUndefined();
		expect(cantText(fits, CAPTAIN)).toBe("Can't have it in TF2: Spy.");
	});

	test("a Titan taunt says who can't dance it", () => {
		const { spy: _spy, ...fits } = fitsOf(CATALOGS, CAPTAIN, "cosmetic1");
		const floss = { defindex: titanTauntDefindex("floss") ?? 0 };
		expect(cantText(fits, floss)).toBe("Can't dance it: Spy.");
	});

	test("a Shotgun is another weapon, in another slot, on another class", () => {
		const gun: KitItem = { defindex: 9, killstreak: 1 };
		const fits = fitsOf(CATALOGS, gun, "primary");
		expect(fits.engineer).toEqual({ item: gun, slot: "primary" });
		expect(fits.pyro).toEqual({
			item: { defindex: 12, killstreak: 1 },
			slot: "secondary",
		});
		expect(fits.scout).toBeUndefined();
	});

	test("a spell made for one class stays with it", () => {
		const pan: KitItem = {
			defindex: 264,
			spells: ["exorcism", "sentry-quad-pumpkins"],
		};
		const fits = fitsOf(CATALOGS, pan, "melee");
		expect(fits.engineer?.item).toEqual(pan);
		expect(fits.scout?.item.spells).toEqual(["exorcism"]);
	});
});

describe("where it goes", () => {
	test("a free slot is used, and the rest of the class stays", () => {
		const [step] = captainOn([wear("scout", { cosmetic1: { defindex: 502 } })]);
		expect(step?.state).toBe("free");
		expect(step?.swap?.change.payload).toEqual(
			kitPayload("scout", "primary", {
				cosmetic1: { defindex: 502 },
				cosmetic2: CAPTAIN,
			})
		);
	});

	test("with three cosmetics on, the one on the same spot makes room", () => {
		const [step] = captainOn([wear("scout", FULL)]);
		expect(step).toMatchObject({
			full: true,
			out: "Old Hat",
			slot: "cosmetic2",
			state: "replaces",
		});
	});

	test("the player can choose another one to take off", () => {
		const [step] = captainOn([wear("scout", FULL)], { scout: "cosmetic1" });
		expect(step).toMatchObject({ out: "Badge", slot: "cosmetic1" });
	});

	test("the same hat with another look gets this look, in its own slot", () => {
		const kit: Kit = { ...FULL, cosmetic3: { defindex: 378, paint: 1 } };
		const [step] = captainOn([wear("scout", kit)]);
		expect(step).toMatchObject({
			full: false,
			slot: "cosmetic3",
			state: "look",
		});
	});

	test("a taunt keeps its number, or takes a free slot", () => {
		const conga: KitItem = { defindex: 1118 };
		const kick: KitItem = { defindex: 1157 };
		const [free, taken, there, full] = stepsFor({
			catalogs: CATALOGS,
			fits: fitsOf(CATALOGS, conga, "taunt3"),
			wears: [
				wear("scout", { taunt: kick }),
				wear("medic", { taunt3: kick }),
				wear("pyro", { taunt5: conga }),
				wear(
					"heavy",
					Object.fromEntries(TAUNT_SLOTS.map((slot) => [slot, kick]))
				),
			],
		});
		expect(free).toMatchObject({ slot: "taunt3", state: "free" });
		expect(taken).toMatchObject({ slot: "taunt", state: "free" });
		expect(there).toMatchObject({ slot: "taunt5", state: "has" });
		expect(full).toMatchObject({
			full: false,
			out: "Kazotsky Kick",
			slot: "taunt3",
			state: "replaces",
		});
	});

	test("a weapon kept in MvM leaves the slot, and Undo brings it back", () => {
		const hand = { inventoryId: "a1", name: "Robot Shovel", place: 2 };
		const pan: KitItem = { defindex: 264 };
		const [step] = stepsFor({
			catalogs: CATALOGS,
			fits: fitsOf(CATALOGS, pan, "melee"),
			wears: [wear("soldier", {}, { kept: { melee: hand } })],
		});
		expect(step).toMatchObject({ out: "Robot Shovel", state: "replaces" });
		expect(step?.swap?.change.kept).toEqual([{ inventoryId: null, slot: 2 }]);
		expect(step?.swap?.back.kept).toEqual([{ inventoryId: "a1", slot: 2 }]);
	});
});

describe("a class with random slots (#2285)", () => {
	const all = { from: "all", items: [] } as const;
	const hats = (...slots: ("cosmetic1" | "cosmetic2" | "cosmetic3")[]) => ({
		random: Object.fromEntries(slots.map((slot) => [slot, all])),
	});

	test("a random slot is taken, and keeps its picks", () => {
		const [step] = captainOn([
			wear("scout", { cosmetic1: { defindex: 502 } }, hats("cosmetic2")),
		]);
		expect(step).toMatchObject({ slot: "cosmetic3", state: "free" });
		expect(step?.swap?.change.payload.random).toHaveLength(1);
	});

	test("with every slot taken, the hat that is not random makes room", () => {
		const [step] = captainOn([
			wear(
				"scout",
				{ cosmetic1: { defindex: 502 } },
				hats("cosmetic2", "cosmetic3")
			),
		]);
		expect(step).toMatchObject({ full: true, out: "Badge", slot: "cosmetic1" });
	});

	test("a random slot can make room, and Undo makes it random again", () => {
		const random = hats("cosmetic1", "cosmetic2", "cosmetic3");
		const [step] = captainOn([wear("scout", {}, random)], {
			scout: "cosmetic2",
		});
		expect(step).toMatchObject({
			out: "the random items",
			state: "replaces",
		});
		expect(step?.swap?.change.payload.random).toHaveLength(2);
		expect(step?.swap?.back.payload.random).toHaveLength(3);
	});

	test("does not wear the item a random slot falls back to", () => {
		const worn = wear("scout", { cosmetic1: CAPTAIN }, hats("cosmetic1"));
		expect(wearersOf([worn], CAPTAIN)).toEqual([]);
		expect(offSwaps([worn], CAPTAIN)).toEqual([]);
	});
});

describe("what is saved", () => {
	const wears = [wear("scout", FULL), wear("medic"), wear("spy")];

	test("a class that can't have it is left out", () => {
		const swaps = swapsOf(captainOn(wears));
		expect(swaps.map(({ change }) => change.payload.class)).toEqual([
			"scout",
			"medic",
		]);
		expect(countText(swaps)).toBe("2 classes");
	});

	test("Undo puts back what each class wore", () => {
		expect(swapsOf(captainOn(wears)).map(({ back }) => back.payload)).toEqual([
			kitPayload("scout", "primary", FULL),
			kitPayload("medic", "primary", {}),
		]);
	});

	test("a second press has nothing left to save", () => {
		const after = swapsOf(captainOn(wears)).map(({ change }) =>
			wear(change.payload.class, payloadLoadout(change.payload, "").kit ?? {})
		);
		const steps = captainOn(after);
		expect(steps.map(({ state }) => state)).toEqual(["has", "has"]);
		expect(swapsOf(steps)).toEqual([]);
	});
});

describe("all presets", () => {
	test("each thing that happens is said once, with its presets", () => {
		const steps = captainOn([
			wear("scout"),
			wear("scout", { cosmetic1: CAPTAIN }, { preset: 1 }),
			wear("scout", {}, { preset: 2 }),
		]);
		expect(stepLines(steps)).toEqual([
			"A, C: Goes in a free slot",
			"B: Has it already",
		]);
		expect(stepLines(steps.slice(0, 1))).toEqual(["Goes in a free slot"]);
		expect(countText(swapsOf(steps))).toBe("1 class in 2 presets");
	});
});

describe("the classes that wear it", () => {
	const worn = [
		wear("scout", { cosmetic2: { defindex: 378, paint: 1 } }),
		wear("medic", { cosmetic1: CAPTAIN, cosmetic2: { defindex: 502 } }),
		wear("pyro", { secondary: { defindex: 12 } }),
	];

	test("can all get its new look", () => {
		const swaps = lookSwaps(worn, CAPTAIN);
		expect(swaps).toHaveLength(1);
		expect(swaps[0]?.change.payload).toEqual(
			kitPayload("scout", "primary", { cosmetic2: CAPTAIN })
		);
		expect(
			lookSwaps(worn, { defindex: 9, killstreak: 1 })[0]?.change.payload.items
		).toEqual([{ defindex: 12, killstreak: 1, slot: "secondary" }]);
	});

	test("can all take it off, and nothing else", () => {
		const swaps = offSwaps(worn, CAPTAIN);
		expect(swaps.map(({ change }) => change.payload.items)).toEqual([
			[],
			[{ defindex: 502, slot: "cosmetic" }],
		]);
	});

	test("show on the slot of the open class", () => {
		expect(wearersOf(worn, CAPTAIN)).toEqual(["scout", "medic"]);
		expect(othersIn(worn, "medic")).toEqual({
			cosmetic1: ["scout"],
			cosmetic2: [],
		});
	});

	test("are not those that hold a kept weapon over it", () => {
		const hand = { inventoryId: "a1", name: "Robot Shotgun", place: 1 };
		const pyro = wear(
			"pyro",
			{ secondary: { defindex: 12 } },
			{ kept: { secondary: hand } }
		);
		expect(wearersOf([pyro], { defindex: 9 })).toEqual([]);
	});
});

describe("an item of one class", () => {
	const only = (items: Record<string, CatalogEntry>) => ({
		...CATALOGS.pyro,
		items,
	});

	test("the list of the class says so", () => {
		const list = only({
			"30001": { c: 1, n: "Mask", s: "cosmetic" },
			"30002": { c: 2, n: "Gloves", s: "cosmetic" },
			"378": { n: "Team Captain", s: "cosmetic" },
		});
		expect(isForOneClass(list, { defindex: 30_001 })).toBe(true);
		expect(isForOneClass(list, { defindex: 30_002 })).toBe(false);
		expect(isForOneClass(list, { defindex: 378 })).toBe(false);
		expect(isForOneClass(list, { defindex: 999 })).toBe(false);
	});

	test("a stock weapon is, with both its numbers", () => {
		const list = only({
			"21": { c: 1, n: "Flame Thrower", s: "primary" },
			"208": { c: 1, n: "Flame Thrower", s: "primary" },
		});
		expect(isForOneClass(list, { defindex: 21 })).toBe(true);
		expect(isForOneClass(list, { defindex: 208 })).toBe(true);
	});

	test("a Shotgun is not, other classes have their own", () => {
		const list = only({
			"12": { c: 1, n: "Shotgun", s: "secondary" },
			"199": { c: 4, n: "Shotgun", s: "secondary" },
		});
		expect(isForOneClass(list, { defindex: 12 })).toBe(false);
		expect(isForOneClass(list, { defindex: 199 })).toBe(false);
	});
});
