import { describe, expect, test } from "bun:test";
import type { ClassCatalog } from "@hype/tf-stage";

import {
	crownedKit,
	type Kit,
	kitPicks,
	lookOf,
	mercSpec,
	nextItem,
	notDrawn,
	poolFor,
	withLook,
	withTaunts,
} from "./loadout-kit";
import {
	type LoadoutLink,
	placeEffect,
	readLoadout,
	writeLoadout,
} from "./loadout-link";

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
		cosmetic1: { defindex: 378, paint: 0xb8_38_3b, unusual: 13 },
		cosmetic2: { defindex: 999, style: 1, unusual: 3001 },
		primary: {
			defindex: 18,
			killstreak: 3,
			sheen: 7,
			skin: 0,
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
		expect(link).toContain("primary=18-k0-w5-u701-t3-h7");
		expect(link).toContain("cosmetic1=378-pb8383b-u13");
		expect(link).toContain("taunt=1118-u3002");
		expect(readLoadout(link)).toEqual(FULL);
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

	test("a wear TF2 doesn't have is left out", () => {
		expect(readLoadout("c=soldier&primary=18-k3-w9")?.kit).toEqual({
			primary: { defindex: 18, skin: 3 },
		});
	});
});

describe("loadout kit", () => {
	test("a slot offers items with no 3D model yet, and the class's taunts", () => {
		const names = (slot: "cosmetic1" | "taunt") =>
			poolFor(WITH_TAUNTS, slot)
				.map(({ entry }) => entry.n)
				.sort();
		expect(names("cosmetic1")).toEqual(["Newest Hat", "Team Captain"]);
		expect(names("taunt")).toEqual(["Conga"]);
	});

	test("a look goes on an item and comes off it", () => {
		const bare = { defindex: 18 };
		const look = { effect: 701, skin: 3, wear: 2 } as const;
		const item = withLook(bare, look);
		expect(item).toEqual({ defindex: 18, skin: 3, unusual: 701, wear: 2 });
		expect(lookOf(item)).toEqual(look);
		expect(withLook(item, {})).toEqual(bare);
	});

	test("a new hat keeps paint and effect; a new weapon starts plain", () => {
		const hat = { defindex: 378, paint: 1, style: 1, unusual: 13 };
		expect(nextItem("cosmetic1", 378, hat)).toBe(hat);
		expect(nextItem("cosmetic1", 999, hat)).toEqual({
			defindex: 999,
			paint: 1,
			unusual: 13,
		});
		const gun = { defindex: 18, killstreak: 2, skin: 3, wear: 1 } as const;
		expect(nextItem("primary", 205, gun)).toEqual({ defindex: 205 });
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
		expect(drawn(kit, "")).toBe("burning-flames");
		expect(drawn({ cosmetic1: kit.cosmetic1 }, "sunbeams")).toBeUndefined();
		expect(drawn({}, "sunbeams")).toBe("sunbeams");
	});

	test("what 3D doesn't show yet is named", () => {
		expect(notDrawn(WITH_TAUNTS, FULL.kit ?? {})).toEqual([
			"Rocket Launcher (skin, effect, sheen)",
			"Newest Hat",
			"Conga",
		]);
		expect(
			notDrawn(WITH_TAUNTS, { cosmetic1: { defindex: 378, unusual: 13 } })
		).toEqual([]);
	});
});
