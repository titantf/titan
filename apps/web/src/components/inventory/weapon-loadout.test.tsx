/// <reference types="bun" />
// The TF2 slots of a loadout preset (#1349, #1726): the player's own Steam
// item until a TF2 item or a kept weapon is picked, per class, slot and preset.
import { describe, expect, test } from "bun:test";
import { BACKBLING_SLOT_ID } from "@hype/contracts/backblings";
import type { PresetLoadouts } from "@hype/contracts/tf2-creations/index";
import type {
	WeaponCopy,
	WeaponLoadout as WeaponLoadoutData,
} from "@hype/contracts/weapon-loadout";
import { QueryClientProvider } from "@tanstack/react-query";
import {
	PathnameContext,
	SearchParamsContext,
} from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import type { ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { createQueryClient } from "@/components/providers";
import {
	presetLoadoutsKey,
	withPayload,
} from "@/components/tf2/loadouts/use-preset-loadouts";

import type { BackSlot } from "./backbling-card";
import { OWN_WEAPONS_KEY, ownWeaponOf } from "./own-tf2-weapons";
import { sampleLoadout } from "./sample-loadout";
import type { ItemCopyDef } from "./types";
import { LOADOUT_QUERY } from "./use-loadout";
import { type LoadoutStart, useLoadoutStart } from "./use-loadout-start";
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

const NOTHING: PresetLoadouts = { enabled: true, loadouts: [] };
/** A Soldier with a Rocket Launcher and a taunt. */
const DRESSED = withPayload(NOTHING, {
	payload: {
		class: "soldier",
		held: "primary",
		items: [
			{ defindex: 18, slot: "primary" },
			{ defindex: 1118, slot: "taunt" },
		],
		schemaVersion: 1,
	},
});

const markup = (
	client: ReturnType<typeof createQueryClient>,
	children: ReactNode
) =>
	renderToStaticMarkup(
		<PathnameContext.Provider value="/loadout">
			<SearchParamsContext.Provider value={new URLSearchParams()}>
				<QueryClientProvider client={client}>{children}</QueryClientProvider>
			</SearchParamsContext.Provider>
		</PathnameContext.Provider>
	);

const card = (preset: number, backbling: BackSlot | null = null) => (
	<WeaponLoadout
		activePreset={0}
		backbling={backbling}
		cls=""
		filter={{ search: "", show: "" }}
		onCls={() => undefined}
		preset={preset}
	/>
);

const render = (
	data: WeaponLoadoutData,
	preset = 0,
	worn = NOTHING,
	backbling: BackSlot | null = null
) => {
	const client = createQueryClient({ me: null });
	client.setQueryData(WEAPONS_KEY, data);
	client.setQueryData(OWN_WEAPONS_KEY, CLASSES);
	client.setQueryData(presetLoadoutsKey(preset), worn);
	return markup(client, card(preset, backbling));
};

/** The card under a page that has read `start` on the server. */
function Started({ preset, start }: { preset: number; start?: LoadoutStart }) {
	useLoadoutStart(start);
	return card(preset);
}
const first = (start?: LoadoutStart, preset = 0) =>
	markup(
		createQueryClient({ me: null }),
		<Started preset={preset} start={start} />
	);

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

describe("the TF2 slots", () => {
	test("a slot shows the player's own item until one is picked", () => {
		const html = render(KEPT);
		expect(html).toContain('aria-label="Primary: your own item, in hand"');
		for (const slot of ["Secondary", "Melee", "Cosmetic 3"]) {
			expect(html).toContain(`aria-label="${slot}: your own item"`);
		}
		expect(html).toContain('aria-label="Taunt 8: empty"');
		expect(html).not.toContain('role="meter"');
	});

	test("the Backbling is the card after the cosmetics (#7004)", () => {
		const back: BackSlot = {
			card: true,
			layer: 0,
			locked: true,
			onPick: () => undefined,
			slot: {
				category: "Backbling",
				favourite: false,
				group: "Backbling",
				item: { itemId: "b", name: "Jetpack", quality: "Rare" } as ItemCopyDef,
				label: "Backbling",
				poolSize: null,
				random: false,
				rolled: null,
				slot: BACKBLING_SLOT_ID,
			},
		};
		const html = render(KEPT, 0, NOTHING, back);
		const at = html.indexOf('aria-label="Backbling: Rare Jetpack, locked"');
		expect(at).toBeGreaterThan(html.indexOf('aria-label="Cosmetic 3:'));
		expect(at).toBeLessThan(html.indexOf('aria-label="Taunt 1:'));
		const filtered = render(KEPT, 0, NOTHING, { ...back, card: false });
		expect(filtered).not.toContain('aria-label="Backbling:');
	});

	test("a picked weapon shows with its wear, in its preset only", () => {
		const data = withPick(KEPT, PICK);
		expect(render(data)).toContain(
			'aria-label="Primary: Rare Robot Scattergun, Field-Tested, 212 of 400, in hand"'
		);
		expect(render(data, 1)).not.toContain("Robot Scattergun");
	});

	test("a picked weapon says its rarity, also a Common one (#1735)", () => {
		const common = { ...COPY, quality: "Common" };
		const data = withPick({ ...KEPT, copies: [common] }, PICK);
		expect(render(data)).toContain("</span>Common</span>");
		expect(render(data, 1)).not.toContain("Common</span>");
	});

	test("opens on a class that wears something, with what it wears", () => {
		const html = render(KEPT, 0, DRESSED);
		expect(html).toContain("/art/classes/soldier-red.webp");
		expect(html).toContain('aria-label="Primary: TF2 item, in hand"');
		expect(html).toContain('aria-label="Taunt 1: TF2 item"');
		expect(html).toContain('aria-label="Melee: your own item"');
	});

	test("a random slot says so, and why it gives the normal item (#2285)", () => {
		const [soldier] = DRESSED.loadouts;
		const random = [
			{ from: "all" as const, items: [], slot: "primary" as const },
			{ from: "own" as const, items: [], slot: "melee" as const },
		];
		const payload = soldier && { ...soldier.payload, random };
		const html = render(KEPT, 0, payload && withPayload(DRESSED, { payload }));
		expect(html).toContain(
			'aria-label="Primary: a random item, in hand, random"'
		);
		expect(html).toContain(
			'aria-label="Melee: your own item, nothing selected"'
		);
	});

	test("the last spawn stays on show while the slot is random (#2285)", () => {
		const [soldier] = DRESSED.loadouts;
		if (!soldier) {
			throw new Error("no loadout");
		}
		const now = [{ defindex: 205, slot: "primary" as const }];
		const before = { ...NOTHING, loadouts: [{ ...soldier, now }] };
		const nowOf = (random: typeof soldier.payload.random) =>
			withPayload(before, { payload: { ...soldier.payload, random } })
				.loadouts[0]?.now;
		expect(nowOf([{ from: "all", items: [], slot: "primary" }])).toEqual(now);
		expect(nowOf([{ from: "all", items: [], slot: "melee" }])).toBeUndefined();
	});

	test("a dot marks each class with something in this preset (#1912)", () => {
		const marked = (html: string) =>
			[...html.matchAll(/title="(\w+), key \d, has items picked"/g)].map(
				([, name]) => name
			);
		expect(marked(render(KEPT))).toEqual([]);
		const both = withPick(KEPT, PICK);
		expect(marked(render(both, 0, DRESSED))).toEqual(["Scout", "Soldier"]);
		expect(marked(render(both, 1))).toEqual([]);
	});

	test("says when a pick is worn", () => {
		expect(render(KEPT)).toContain("from your next spawn");
		expect(render(KEPT, 1)).toContain("once you use Preset B");
		const off = { ...NOTHING, enabled: false };
		expect(render(KEPT, 0, off)).toContain("switched off on our servers");
	});

	test("a player with no kept weapons still sees their class and slots", () => {
		const html = render({ copies: [], presets: [] });
		expect(html).toContain("/art/classes/scout-red.webp");
		expect(html).toContain('aria-label="Primary: your own item');
	});
});

describe("the first HTML (#3116)", () => {
	const START: LoadoutStart = {
		at: Date.now(),
		presets: sampleLoadout({}),
		weapons: KEPT,
		worn: DRESSED,
	};
	const PICTURE = "/art/classes/soldier-red.webp";

	test("has the class picture, asked for first", () => {
		const html = first(START);
		expect(html).toContain(PICTURE);
		expect(html.toLowerCase()).toContain('fetchpriority="high"');
		expect(html).toContain('aria-label="Primary: TF2 item, in hand"');
	});

	test("waits for the browser when a read failed", () => {
		expect(first()).not.toContain("/art/classes/");
		expect(first({ ...START, weapons: undefined })).not.toContain(PICTURE);
		expect(first({ ...START, worn: undefined })).not.toContain(PICTURE);
	});

	test("never gives another preset the items of the one in use", () => {
		expect(first(START, 1)).not.toContain(PICTURE);
		// The player changed to it after the page was read.
		const client = createQueryClient({ me: null });
		client.setQueryData(LOADOUT_QUERY.queryKey, {
			...sampleLoadout({}),
			activePreset: 1,
		});
		expect(markup(client, <Started preset={1} start={START} />)).not.toContain(
			PICTURE
		);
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
		expect(html).toContain("</span>Rare</span>");
		expect(html).toContain("Field-Tested, 212 of 400");
		expect(html).toContain("From a robot");
	});

	test("says in short where it dropped, without a link (#1652)", () => {
		const from = {
			carrier: "Giant Soldier",
			map: { name: "mvm_coaltown", picture: null, title: "Coal Town" },
			mission: { id: "mvm_coaltown", name: "Crash Course" },
			server: "MvM #1",
			wave: 4,
		};
		const html = renderToStaticMarkup(<WeaponFacts copy={{ ...COPY, from }} />);
		expect(html).toContain("Giant Soldier on Coal Town, wave 4");
		expect(html).not.toContain("From a robot");
		expect(html).not.toContain("<a ");
	});

	test("shows no wear for a Legend's weapon", () => {
		const legend = { ...COPY, source: "legend", wear: null };
		const html = renderToStaticMarkup(<WeaponFacts copy={legend} />);
		expect(html).toContain("From a Legend");
		expect(html).not.toContain('role="meter"');
	});
});
