import { describe, expect, test } from "bun:test";
import { TAUNTS as TITAN, titanTauntDefindex } from "@hype/contracts/taunts";
import type { ClassCatalog } from "@hype/tf-stage";

import {
	crownedKit,
	type Kit,
	type KitItem,
	kitPicks,
	lookOf,
	mercSpec,
	moveTaunt,
	nextItem,
	notDrawn,
	slotAt,
	slotsFor,
	starterKit,
	withItem,
	withLook,
	withTaunt,
} from "./loadout-kit";
import {
	type LoadoutLink,
	placeEffect,
	readLoadout,
	writeLoadout,
} from "./loadout-link";
import { poolFor } from "./loadout-pool";
import { withTaunts } from "./taunt-catalog";
import { TAUNT_SLOTS } from "./taunt-slots";

const CATALOG: ClassCatalog = {
	class: "soldier",
	items: {
		"18": { i: "rocket", m: "rocket", n: "Rocket Launcher", s: "primary" },
		"378": {
			i: "team_captain",
			m: "captain",
			n: "Team Captain",
			s: "cosmetic",
		},
		"379": { n: "Unfinished Hat", s: "cosmetic" },
		"999": { n: "Newest Hat", nm: 1, s: "cosmetic" },
	},
	stock: { primary: 18 },
	v: 1,
};

const TAUNTS = {
	items: {
		"167": { classes: ["scout"], name: "Scout Taunt", picture: null },
		"1118": {
			classes: ["scout", "soldier"],
			name: "Conga",
			picture: "conga",
		},
	},
	v: 1 as const,
};

const WITH_TAUNTS = withTaunts(CATALOG, TAUNTS, "soldier");

const FULL: LoadoutLink = {
	cls: "soldier",
	effect: "",
	held: "primary",
	kit: {
		cosmetic1: {
			defindex: 378,
			paint: 0xb8_38_3b,
			spells: ["die-job", "voices-from-below"],
			unusual: 13,
		},
		cosmetic2: { defindex: 999, style: 1, unusual: 3001 },
		primary: {
			defindex: 18,
			killstreak: 3,
			killstreaker: 2002,
			sheen: 7,
			skin: 0,
			spells: ["exorcism", "squash-rockets"],
			unusual: 701,
			wear: 5,
		},
		taunt: { defindex: 1118, unusual: 3002 },
	},
	name: "Full",
};

describe("loadout link: skins, wears, effects and the taunt", () => {
	test("each comes back from the link", () => {
		const link = writeLoadout(FULL);
		expect(link).toContain("primary=18-k0-w5-u701-t3-h7-e2002-xno");
		expect(link).toContain("cosmetic1=378-pb8383b-u13-xam");
		expect(link).toContain("taunt=1118-u3002");
		expect(readLoadout(link)).toEqual(FULL);
	});

	test("all eight taunts come back in their own slots", () => {
		const kit: Kit = Object.fromEntries(
			TAUNT_SLOTS.map((slot, row) => [slot, { defindex: 1118 + row }])
		);
		const link = writeLoadout({ ...FULL, kit });
		expect(link).toContain("taunt8=1125");
		expect(readLoadout(link)?.kit).toEqual(kit);
	});

	test("an older link opens with its effect on the first cosmetic", () => {
		const old = readLoadout(
			"c=soldier&primary=18&cosmetic2=378-pb8383b-s1&effect=sunbeams"
		);
		expect(old?.effect).toBe("");
		expect(old?.kit).toEqual({
			cosmetic2: { defindex: 378, paint: 0xb8_38_3b, style: 1, unusual: 17 },
			primary: { defindex: 18 },
		});
	});

	test("an effect with no hat waits for the first one", () => {
		const old = readLoadout("c=soldier&primary=18&effect=sunbeams");
		expect(old?.effect).toBe("sunbeams");
		const hatted = placeEffect({ cosmetic1: { defindex: 378 } }, "sunbeams");
		expect(hatted).toEqual({
			effect: "",
			kit: { cosmetic1: { defindex: 378, unusual: 17 } },
		});
	});

	test("a killstreak is a weapon's, and only a Specialized one shines", () => {
		const kitOf = (search: string) => readLoadout(`c=soldier&${search}`)?.kit;
		expect(kitOf("primary=18-t1")).toEqual({
			primary: { defindex: 18, killstreak: 1 },
		});
		expect(kitOf("primary=18-t1-h7")).toEqual({
			primary: { defindex: 18, killstreak: 1 },
		});
		expect(kitOf("primary=18-h7")).toEqual({ primary: { defindex: 18 } });
		expect(kitOf("cosmetic1=378-t3-h7")).toEqual({
			cosmetic1: { defindex: 378 },
		});
	});

	test("a killstreaker needs a Professional Killstreak", () => {
		const kitOf = (search: string) => readLoadout(`c=soldier&${search}`)?.kit;
		expect(kitOf("primary=18-t3-e2008")).toEqual({
			primary: { defindex: 18, killstreak: 3, killstreaker: 2008 },
		});
		expect(kitOf("primary=18-t3-e2009")).toEqual({
			primary: { defindex: 18, killstreak: 3 },
		});
		expect(kitOf("primary=18-t2-e2002")).toEqual({
			primary: { defindex: 18, killstreak: 2 },
		});
	});

	test("spells an item can't hold are left out", () => {
		const kitOf = (search: string) => readLoadout(search)?.kit;
		const bare = { primary: { defindex: 18 } };
		// Paint on a weapon, a Soldier's rockets on a Scout, two paints on a hat.
		expect(kitOf("c=soldier&primary=18-xa")).toEqual(bare);
		expect(kitOf("c=scout&primary=18-xo")).toEqual(bare);
		expect(kitOf("c=soldier&cosmetic1=378-xab")).toEqual({
			cosmetic1: { defindex: 378 },
		});
		expect(kitOf("c=scout&primary=18-xn")).toEqual({
			primary: { defindex: 18, spells: ["exorcism"] },
		});
	});

	test("a wear TF2 doesn't have is left out", () => {
		expect(readLoadout("c=soldier&primary=18-k3-w9")?.kit).toEqual({
			primary: { defindex: 18, skin: 3 },
		});
	});
});

describe("the slots a class has", () => {
	const ids = (...of: Parameters<typeof slotsFor>) =>
		slotsFor(...of).map(({ id }) => id);

	test("a Spy has no primary, everyone else does", () => {
		expect(ids("spy", {}, true)).not.toContain("primary");
		expect(ids("soldier", {}, true)).toContain("primary");
	});

	test("only a Spy has a watch", () => {
		expect(ids("spy", {}, true)).toContain("pda2");
		expect(ids("soldier", {}, true)).not.toContain("pda2");
	});

	test("taunts show once there is a list, or the kit has one", () => {
		expect(ids("soldier", {}, false)).not.toContain("taunt");
		expect(ids("soldier", { taunt: { defindex: 1118 } }, false)).toContain(
			"taunt"
		);
	});

	test("there are eight for taunts, numbered as in game", () => {
		const taunts = slotsFor("medic", {}, true).filter(({ id }) =>
			id.startsWith("taunt")
		);
		expect(taunts.map(({ name }) => name)).toEqual(
			[1, 2, 3, 4, 5, 6, 7, 8].map((place) => `Taunt ${place}`)
		);
	});

	test("a Spy keeps a primary an old link gave him", () => {
		expect(ids("spy", { primary: { defindex: 18 } }, true)).toContain(
			"primary"
		);
	});

	test("the first slot opens when the one asked for is not there", () => {
		const spy = slotsFor("spy", {}, true);
		expect(slotAt(spy, "primary")).toBe("secondary");
		expect(slotAt(spy, "melee")).toBe("melee");
	});
});

describe("loadout kit", () => {
	test("a slot offers items with no 3D model yet, and the class's taunts", () => {
		const names = (slot: "cosmetic1" | "taunt") =>
			poolFor(WITH_TAUNTS, slot)
				.map(({ entry }) => entry.n)
				.sort();
		expect(names("cosmetic1")).toEqual(["Newest Hat", "Team Captain"]);
		const titan = TITAN.filter(({ classes }) => classes.includes("soldier"));
		expect(names("taunt")).toEqual(
			["Conga", ...titan.map(({ name }) => `Taunt: ${name}`)].sort()
		);
	});

	test("a Titan taunt is offered to the classes that can do it", () => {
		const ninja = titanTauntDefindex("ninjarun") ?? 0;
		const has = (cls: "scout" | "soldier") =>
			ninja in withTaunts(CATALOG, TAUNTS, cls).items;
		expect(has("scout")).toBe(true);
		expect(has("soldier")).toBe(false);
	});

	test("a taunt moves to another slot, and the two change places", () => {
		const kit: Kit = { taunt: { defindex: 1118 }, taunt2: { defindex: 1172 } };
		expect(moveTaunt(kit, "taunt", "taunt2")).toEqual({
			taunt: { defindex: 1172 },
			taunt2: { defindex: 1118 },
		});
		expect(moveTaunt(kit, "taunt2", "taunt8")).toEqual({
			taunt: { defindex: 1118 },
			taunt8: { defindex: 1172 },
		});
	});

	test("a Spy's watches are offered, the crafting token is not", () => {
		const watches: ClassCatalog = {
			class: "spy",
			items: {
				"30": { i: "watch", n: "Invis Watch", s: "pda2" },
				"5010": { i: "token", n: "Slot Token - PDA2", s: "pda2" },
			},
			stock: {},
			v: 1,
		};
		expect(poolFor(watches, "pda2").map(({ entry }) => entry.n)).toEqual([
			"Invis Watch",
		]);
	});

	test("an item is worn once: it moves from its old slot", () => {
		const kit: Kit = {
			cosmetic1: { defindex: 378 },
			primary: { defindex: 18 },
		};
		expect(withItem(kit, "cosmetic2", { defindex: 378 })).toEqual({
			cosmetic2: { defindex: 378 },
			primary: { defindex: 18 },
		});
		expect(withItem(kit, "primary", undefined)).toEqual({
			cosmetic1: { defindex: 378 },
		});
	});

	test("a class walks in with its hat and the player's own weapons", () => {
		expect(starterKit(CATALOG, "soldier")).toEqual({
			cosmetic1: { defindex: 378 },
		});
		expect(starterKit(CATALOG, "scout")).toEqual({});
	});

	test("a look goes on an item and comes off it", () => {
		const bare = { defindex: 18 };
		const look = { effect: 701, skin: 3, wear: 2 } as const;
		const item = withLook(bare, look);
		expect(item).toEqual({ defindex: 18, skin: 3, unusual: 701, wear: 2 });
		expect(lookOf(item)).toEqual(look);
		expect(withLook(item, {})).toEqual(bare);
	});

	test("a new hat keeps paint, quality, effect; a new weapon is plain", () => {
		const hat: KitItem = {
			defindex: 378,
			paint: 1,
			quality: "strange",
			style: 1,
			unusual: 13,
		};
		expect(nextItem("cosmetic1", { defindex: 378 }, hat)).toBe(hat);
		expect(nextItem("cosmetic1", { defindex: 999 }, hat)).toEqual({
			defindex: 999,
			paint: 1,
			quality: "strange",
			unusual: 13,
		});
		const gun = { defindex: 18, killstreak: 2, skin: 3, wear: 1 } as const;
		expect(nextItem("primary", { defindex: 205 }, gun)).toEqual({
			defindex: 205,
		});
	});

	test("a weapon keeps its look when it turns gold, but not its skin", () => {
		const gun = { defindex: 18, killstreak: 2, skin: 3, wear: 1 } as const;
		const gold = { australium: true, defindex: 18, killstreak: 2 };
		expect(
			nextItem("primary", { australium: true, defindex: 18 }, gun)
		).toEqual(gold);
		expect(nextItem("primary", { defindex: 18 }, gold)).toEqual({
			defindex: 18,
			killstreak: 2,
		});
		expect(withLook(gold, { skin: 3, wear: 1 })).toEqual(gun);
		expect(withLook(gold, { effect: 701 })).toEqual({ ...gold, unusual: 701 });
	});

	test("an older link's effect never replaces a hat's own", () => {
		const kit: Kit = { cosmetic1: { defindex: 378, unusual: 9 } };
		expect(crownedKit(kit, "sunbeams")).toBe(kit);
	});

	test("the taunt is not worn", () => {
		expect(kitPicks(FULL.kit ?? {}).map((pick) => pick.defindex)).toEqual([
			18, 378, 999,
		]);
	});

	test("the merc wears the first hat effect the stage draws", () => {
		const kit: Kit = {
			cosmetic1: { defindex: 999, unusual: 3001 },
			cosmetic2: { defindex: 378, unusual: 13 },
		};
		const drawn = (of: Kit, effect: LoadoutLink["effect"]) =>
			mercSpec(null, "soldier", of, "primary", effect).unusual;
		expect(drawn(kit, "")).toBe(13);
		expect(drawn({ cosmetic1: kit.cosmetic1 }, "sunbeams")).toBeUndefined();
		// Every hat effect of TF2 plays, not only the ones we have drawn.
		expect(drawn({ cosmetic1: { defindex: 378, unusual: 38 } }, "")).toBe(38);
		expect(drawn({}, "sunbeams")).toBe(17);
		expect(drawn({}, "open-jar")).toBe("open-jar");
	});

	test("what 3D doesn't show yet is named", () => {
		expect(notDrawn(WITH_TAUNTS, FULL.kit ?? {})).toEqual([
			"Rocket Launcher (effect, spells)",
			"Team Captain (spells)",
			"Newest Hat",
			"Conga",
		]);
		expect(
			notDrawn(WITH_TAUNTS, { cosmetic1: { defindex: 378, unusual: 13 } })
		).toEqual([]);
		expect(
			notDrawn(WITH_TAUNTS, { primary: { defindex: 18, skin: 99_999 } })
		).toEqual(["Rocket Launcher (skin)"]);
		// The sheen gives a killstreaker its colour.
		const primary = { defindex: 18, killstreak: 3, killstreaker: 2002 };
		expect(notDrawn(WITH_TAUNTS, { primary })).toEqual([
			"Rocket Launcher (killstreaker)",
		]);
	});

	test("Festive lights are named until the weapon has them in 3D", () => {
		const kit: Kit = { primary: { defindex: 18, festive: true } };
		const rocket = CATALOG.items["18"];
		const lit: ClassCatalog = {
			...CATALOG,
			items: { ...CATALOG.items, "18": { ...rocket, l: "lights" } },
		};
		expect(notDrawn(CATALOG, kit)).toEqual(["Rocket Launcher (Festive)"]);
		expect(notDrawn(lit, kit)).toEqual([]);
	});

	test("of a taunt he plays, only its effect is not shown", () => {
		const taunting = (unusual?: number) =>
			notDrawn(WITH_TAUNTS, { taunt: { defindex: 1118, unusual } }, true);
		expect(taunting(3002)).toEqual(["Conga (effect)"]);
		expect(taunting()).toEqual([]);
	});

	test("of eight taunts only the one he shows is named", () => {
		const kit: Kit = { taunt3: { defindex: 1118 } };
		expect(notDrawn(WITH_TAUNTS, kit)).toEqual([]);
		expect(notDrawn(WITH_TAUNTS, kit, false, "taunt3")).toEqual(["Conga"]);
	});

	test("a prop not converted yet is named for the classes that have one", () => {
		const items = {
			"9999": {
				classes: ["soldier", "heavy"],
				name: "Newest Taunt",
				picture: null,
				props: ["soldier"],
			},
		};
		const missing = (cls: "heavy" | "soldier", unusual?: number) =>
			notDrawn(
				withTaunts(CATALOG, { items, v: 1 }, cls),
				{ taunt: { defindex: 9999, unusual } },
				true
			);
		expect(missing("soldier")).toEqual(["Newest Taunt (prop)"]);
		expect(missing("soldier", 3002)).toEqual(["Newest Taunt (prop, effect)"]);
		expect(missing("heavy")).toEqual([]);
	});

	test("he plays a taunt with the prop his class has for it", () => {
		const spec = mercSpec(CATALOG, "soldier", FULL.kit, "primary", "", "blu");
		const lap = (entry: { np?: 1 }) =>
			withTaunt(spec, "victory_lap", { defindex: 1172, entry }).items;
		expect(lap({ np: 1 })).toEqual([
			...(spec.items ?? []),
			{ model: "taunts/1172/soldier", prop: true },
		]);
		expect(lap({})).toEqual(spec.items);
	});

	test("he plays the taunt in what he wears", () => {
		const spec = mercSpec(CATALOG, "soldier", FULL.kit, "primary", "", "blu");
		expect(withTaunt(spec, "conga")).toEqual({
			...spec,
			act: { clip: "conga", taunt: true },
		});
	});
});
