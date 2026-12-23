/// <reference types="bun" />
// The weapon slots of a loadout preset (#1349): the player's own TF2 weapon
// until a kept weapon is picked, per class, slot and preset.
import { describe, expect, test } from "bun:test";
import type {
	WeaponCopy,
	WeaponLoadout as WeaponLoadoutData,
} from "@hype/contracts/weapon-loadout";
import { QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";

import { OWN_WEAPONS_KEY, ownWeaponOf } from "./own-tf2-weapons";
import { pickedIn, WEAPONS_KEY, withPick } from "./use-weapon-loadout";
import { WeaponLoadout } from "./weapon-loadout";
import { WeaponFacts } from "./weapon-picker";

const COPY: WeaponCopy = {
	attrs: [],
	classType: 1,
	defindex: 13,
	icon: null,
	inventoryId: "6b17c15cc0fdef37b62cd289",
	itemId: "6b17c15cc0fdef37b62cd290",
	name: "Robot Scattergun",
	quality: "Rare",
	slot: 0,
	source: "robot",
	wear: { left: 212, max: 400, name: "Field-Tested", percent: 53 },
};
const KEPT: WeaponLoadoutData = { copies: [COPY], presets: [] };
const PRIMARY = { classType: 1, preset: 0, slot: 0 };
const PICK = { ...PRIMARY, inventoryId: COPY.inventoryId };

const CLASSES = {
	demoman: [],
	engineer: [],
	heavy: [],
	medic: [],
	pyro: [],
	scout: [],
	sniper: [],
	soldier: [],
	spy: [],
} satisfies NonNullable<Parameters<typeof ownWeaponOf>[0]>;

const render = (data: WeaponLoadoutData, preset = 0) => {
	const client = createQueryClient({ me: null });
	client.setQueryData(WEAPONS_KEY, data);
	client.setQueryData(OWN_WEAPONS_KEY, CLASSES);
	return renderToStaticMarkup(
		<QueryClientProvider client={client}>
			<WeaponLoadout preset={preset} />
		</QueryClientProvider>
	);
};

describe("picking a weapon", () => {
	test("fills that slot of that preset only", () => {
		const data = withPick(KEPT, PICK);
		expect(pickedIn(data, PRIMARY)).toBe(COPY.inventoryId);
		expect(pickedIn(data, { ...PRIMARY, slot: 2 })).toBeNull();
		expect(pickedIn(data, { ...PRIMARY, classType: 3 })).toBeNull();
		expect(pickedIn(data, { ...PRIMARY, preset: 1 })).toBeNull();
	});

	test("takes the place of the one before", () => {
		const data = withPick(withPick(KEPT, PICK), { ...PICK, inventoryId: "b" });
		expect(pickedIn(data, PRIMARY)).toBe("b");
		expect(data.presets).toHaveLength(1);
		expect(data.presets[0]?.picks).toHaveLength(1);
	});

	test("clearing goes back to the player's own weapon", () => {
		const melee = { ...PICK, slot: 2 };
		const both = withPick(withPick(KEPT, PICK), melee);
		const data = withPick(both, { ...PRIMARY, inventoryId: null });
		expect(pickedIn(data, PRIMARY)).toBeNull();
		expect(pickedIn(data, melee)).toBe(COPY.inventoryId);
	});
});

describe("the Weapons part", () => {
	test("a slot shows the player's own weapon until one is picked", () => {
		const html = render(KEPT);
		expect(html).toContain(
			'aria-label="Primary: Your TF2 weapon, 1 kept weapon"'
		);
		expect(html).not.toContain('role="meter"');
	});

	test("a picked weapon shows with its wear, in its preset only", () => {
		const data = withPick(KEPT, PICK);
		expect(render(data)).toContain(
			'aria-label="Primary: Rare Robot Scattergun, Field-Tested, 212 of 400, 1 kept weapon"'
		);
		expect(render(data, 1)).not.toContain("Robot Scattergun");
	});

	test("a slot with nothing to pick is not a button", () => {
		const html = render(KEPT);
		expect(html).toContain("No kept weapons");
		expect(html).not.toContain('aria-label="Melee');
	});

	test("a player with no kept weapons reads how to get one", () => {
		const html = render({ copies: [], presets: [] });
		expect(html).toContain("You have no kept weapons yet.");
		expect(html).toContain("press your pickup key");
		expect(html).not.toContain("<button");
	});
});

describe("the player's own TF2 weapon", () => {
	const item = (name: string, position: "secondary" | "building") => ({
		defindex: 1,
		name,
		position,
		quality: 6,
		slot: "secondary" as const,
	});

	test("the Spy's revolver is his primary, the sapper his secondary", () => {
		const classes = {
			...CLASSES,
			spy: [item("Ambassador", "secondary"), item("Red-Tape", "building")],
		};
		expect(ownWeaponOf(classes, "spy", 0)?.name).toBe("Ambassador");
		expect(ownWeaponOf(classes, "spy", 1)?.name).toBe("Red-Tape");
	});

	test("is unknown for a private backpack", () => {
		expect(ownWeaponOf(null, "scout", 0)).toBeNull();
	});
});

describe("a weapon in the picker", () => {
	test("shows its wear and where it came from", () => {
		const html = renderToStaticMarkup(<WeaponFacts copy={COPY} />);
		expect(html).toContain("Field-Tested, 212 of 400");
		expect(html).toContain("From a robot");
	});

	test("shows no wear for a Legend's weapon", () => {
		const legend = { ...COPY, source: "legend", wear: null };
		const html = renderToStaticMarkup(<WeaponFacts copy={legend} />);
		expect(html).toContain("From a Legend");
		expect(html).not.toContain('role="meter"');
	});
});
