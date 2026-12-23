// What each class has equipped, from Steam's item list and the site's TF2
// item data: names, slots, icons, paints, effects and killstreaks; items or
// effects the item data does not know left out; one item per weapon slot; a
// private backpack answered as nothing equipped.
import { beforeEach, describe, expect, test } from "bun:test";

import { TF_CLASSES } from "@hype/contracts/tf2-creations/common";
import {
	type EquippedItem,
	playerEquippedSchema,
	toLoadoutItems,
} from "@hype/contracts/tf2-steam";

import { createEquippedReader, nothingEquipped } from "./equipped";
import { DEFINDEX, EFFECT, fixtureClassItems } from "./testing/catalog";
import {
	ATTRIBUTE,
	createFakeSteam,
	fakeSteamReader,
	steamItem,
} from "./testing/fake-steam";

const PLAYER = "76561198000000201";
const TEAM_SPIRIT = { blu: 5_801_378, red: 12_073_019 } as const;
const PURPLE = 8_208_497;
const STRANGE = 11;
const UNUSUAL = 5;

const steam = createFakeSteam();

function readEquipped(items: unknown[]) {
	steam.setBackpack(PLAYER, items);
	return createEquippedReader({
		items: fixtureClassItems(),
		steam: fakeSteamReader(steam),
	})(PLAYER);
}

beforeEach(() => {
	steam.reset();
});

const rocketLauncher = steamItem({
	attributes: {
		[ATTRIBUTE.killstreakTier]: 3,
		[ATTRIBUTE.sheen]: 4,
	},
	defindex: DEFINDEX.rocketLauncher,
	equipped: [["soldier", "primary"]],
	id: 1,
	quality: STRANGE,
});

const teamCaptain = steamItem({
	attributes: {
		[ATTRIBUTE.effect]: EFFECT.burningFlames,
		[ATTRIBUTE.paintRed]: TEAM_SPIRIT.red,
		[ATTRIBUTE.paintBlu]: TEAM_SPIRIT.blu,
	},
	defindex: DEFINDEX.teamCaptain,
	equipped: [
		["soldier", "head"],
		["demoman", "head"],
	],
	id: 2,
	quality: UNUSUAL,
});

const TEAM_CAPTAIN_WORN: EquippedItem = {
	defindex: DEFINDEX.teamCaptain,
	icon: "backpack/player/items/all_class/team_captain",
	name: "The Team Captain",
	paint: TEAM_SPIRIT.red,
	paintBlu: TEAM_SPIRIT.blu,
	position: "head",
	quality: UNUSUAL,
	slot: "cosmetic",
	unusual: EFFECT.burningFlames,
	unusualName: "Burning Flames",
};

describe("createEquippedReader", () => {
	test("names every equipped item by class, in loadout order, with what it shows", async () => {
		const equipped = await readEquipped([
			teamCaptain,
			steamItem({
				customName: "Boomstick",
				defindex: DEFINDEX.shotgun,
				equipped: [["soldier", "secondary"]],
				id: 3,
			}),
			rocketLauncher,
			// In the backpack but not equipped: not answered.
			steamItem({ defindex: DEFINDEX.bat, id: 4 }),
		]);
		expect(equipped.classes.soldier).toEqual([
			{
				defindex: DEFINDEX.rocketLauncher,
				icon: "backpack/weapons/w_models/w_rocketlauncher",
				killstreak: 3,
				name: "Rocket Launcher",
				position: "primary",
				quality: STRANGE,
				sheen: 4,
				slot: "primary",
			},
			{
				customName: "Boomstick",
				defindex: DEFINDEX.shotgun,
				name: "Shotgun",
				position: "secondary",
				quality: 6,
				slot: "secondary",
			},
			TEAM_CAPTAIN_WORN,
		]);
		expect(equipped.classes.demoman).toEqual([TEAM_CAPTAIN_WORN]);
		for (const tfClass of TF_CLASSES) {
			if (tfClass !== "soldier" && tfClass !== "demoman") {
				expect(equipped.classes[tfClass]).toEqual([]);
			}
		}
		expect(equipped).toMatchObject({
			private: false,
			stale: false,
			steamId: PLAYER,
		});
		expect(playerEquippedSchema.parse(equipped)).toEqual(equipped);
	});

	test("one paint for both teams has no BLU colour of its own", async () => {
		const { classes } = await readEquipped([
			steamItem({
				attributes: { [ATTRIBUTE.paintRed]: PURPLE },
				defindex: DEFINDEX.billsHat,
				equipped: [["scout", "head"]],
				id: 5,
			}),
		]);
		expect(classes.scout).toEqual([
			{
				defindex: DEFINDEX.billsHat,
				name: "Bill's Hat",
				paint: PURPLE,
				position: "head",
				quality: 6,
				slot: "cosmetic",
			},
		]);
	});

	test("an item or an effect the item data does not know is left out", async () => {
		const { classes } = await readEquipped([
			steamItem({
				defindex: DEFINDEX.unknownHat,
				equipped: [["soldier", "misc"]],
				id: 6,
			}),
			steamItem({
				attributes: { [ATTRIBUTE.effect]: 4242 },
				defindex: DEFINDEX.teamCaptain,
				equipped: [["soldier", "head"]],
				id: 7,
				quality: UNUSUAL,
			}),
		]);
		expect(classes.soldier).toHaveLength(1);
		expect(classes.soldier[0]).not.toHaveProperty("unusual");
		expect(classes.soldier[0]).not.toHaveProperty("unusualName");
		expect(classes.soldier[0]?.defindex).toBe(DEFINDEX.teamCaptain);
	});

	test("a name tag that is not plain text is left out; a plain one stays", async () => {
		const named = (customName: string, id: number) =>
			steamItem({
				customName,
				defindex: DEFINDEX.shotgun,
				equipped: [["soldier", "secondary"]],
				id,
			});
		const nameOf = async (customName: string, id: number) => {
			const { classes } = await readEquipped([named(customName, id)]);
			return classes.soldier[0]?.customName;
		};
		expect(await nameOf("<b>Boomstick</b>", 20)).toBeUndefined();
		expect(await nameOf("<img src=x onerror=alert(1)>", 21)).toBeUndefined();
		expect(await nameOf("Boom\u0000stick", 22)).toBeUndefined();
		expect(await nameOf("Boom\u0085stick", 23)).toBeUndefined();
		expect(await nameOf("Boomstick <3", 24)).toBe("Boomstick <3");
	});

	test("Australium and Festive stay on weapons only", async () => {
		const { classes } = await readEquipped([
			steamItem({
				attributes: {
					[ATTRIBUTE.australium]: 1,
					[ATTRIBUTE.festivized]: 1,
				},
				defindex: DEFINDEX.scattergun,
				equipped: [["scout", "primary"]],
				id: 8,
			}),
			steamItem({
				attributes: {
					[ATTRIBUTE.australium]: 1,
					[ATTRIBUTE.festivized]: 1,
				},
				defindex: DEFINDEX.billsHat,
				equipped: [["scout", "head"]],
				id: 9,
			}),
		]);
		expect(classes.scout[0]).toMatchObject({ australium: true, festive: true });
		expect(classes.scout[1]).not.toHaveProperty("australium");
		expect(classes.scout[1]).not.toHaveProperty("festive");
	});

	test("a weapon slot holds one item: the first in loadout order wins", async () => {
		// Steam lists the Scattergun as the secondary; the item data says primary.
		const { classes } = await readEquipped([
			steamItem({
				defindex: DEFINDEX.scattergun,
				equipped: [["scout", "primary"]],
				id: 10,
			}),
			steamItem({
				defindex: DEFINDEX.scattergun,
				equipped: [["scout", "secondary"]],
				id: 11,
			}),
		]);
		expect(classes.scout.map((item) => item.position)).toEqual(["primary"]);
	});

	test("what each class wears is a loadout the creations accept", async () => {
		const { classes } = await readEquipped([rocketLauncher, teamCaptain]);
		expect(toLoadoutItems(classes.soldier)).toEqual([
			{
				defindex: DEFINDEX.rocketLauncher,
				killstreak: 3,
				sheen: 4,
				slot: "primary",
			},
			{
				defindex: DEFINDEX.teamCaptain,
				paint: TEAM_SPIRIT.red,
				slot: "cosmetic",
				unusual: EFFECT.burningFlames,
			},
		]);
	});

	test("a sheen the loadouts don't know is left off, its killstreak stays", async () => {
		const { classes } = await readEquipped([
			steamItem({
				attributes: {
					[ATTRIBUTE.killstreakTier]: 2,
					[ATTRIBUTE.sheen]: 99,
				},
				defindex: DEFINDEX.rocketLauncher,
				equipped: [["soldier", "primary"]],
				id: 30,
			}),
		]);
		expect(toLoadoutItems(classes.soldier)).toEqual([
			{ defindex: DEFINDEX.rocketLauncher, killstreak: 2, slot: "primary" },
		]);
	});

	test("a private backpack is nothing equipped, marked private", async () => {
		steam.setPrivate(PLAYER);
		const equipped = await createEquippedReader({
			items: fixtureClassItems(),
			steam: fakeSteamReader(steam),
		})(PLAYER);
		expect(equipped.private).toBe(true);
		expect(Object.values(equipped.classes).flat()).toEqual([]);
	});

	test("asks Steam for the equipped items only, and again on a refresh after a minute", async () => {
		steam.setBackpack(PLAYER, [rocketLauncher]);
		let now = 1_800_000_000_000;
		const read = createEquippedReader({
			items: fixtureClassItems(),
			steam: fakeSteamReader(steam, { now: () => now }),
		});
		await read(PLAYER);
		await read(PLAYER, { refresh: true });
		expect(steam.calls).toHaveLength(1);
		now += 60_000;
		const again = await read(PLAYER, { refresh: true });
		expect(steam.calls).toHaveLength(2);
		expect(again.fetchedAt).toBe(new Date(now).toISOString());
	});
});

describe("nothingEquipped", () => {
	test("lists all nine classes empty, as the contract wants", () => {
		const at = new Date("2026-12-08T12:00:00.000Z");
		const answer = nothingEquipped(PLAYER, at);
		expect(Object.keys(answer.classes).sort()).toEqual([...TF_CLASSES].sort());
		expect(answer).toEqual(
			playerEquippedSchema.parse({
				classes: Object.fromEntries(TF_CLASSES.map((c) => [c, []])),
				fetchedAt: at.toISOString(),
				private: true,
				stale: false,
				steamId: PLAYER,
			})
		);
	});

	test("hands out a fresh object each time", () => {
		const first = nothingEquipped(PLAYER, new Date());
		first.classes.scout.push(TEAM_CAPTAIN_WORN);
		expect(nothingEquipped(PLAYER, new Date()).classes.scout).toEqual([]);
	});
});
