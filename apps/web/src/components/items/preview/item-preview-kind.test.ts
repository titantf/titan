/// <reference types="bun" />

/** Which preview each kind of item gets, the same in all four places. */
import { describe, expect, test } from "bun:test";
import { itemTypeExplanation } from "@hype/contracts/item-schema";
import { ITEM_KINDS } from "@hype/contracts/staff-item-kinds";

import {
	hasItemPreview,
	type ItemPreviewKind,
	itemPreviewKind,
	SOUND_WHEN,
	soundWhen,
	spritePicture,
	typeMayPreview,
} from "./item-preview-kind";

const cases: [string, string, string, ItemPreviewKind][] = [
	// [type, function, name, preview]
	["Name Tag", "ff8800", "Name Tag: PRO", "chat"],
	["Limited Name Tag", "ff8800", "Name Tag: OG", "chat"],
	["Signature Name Tag", "ff8800", "Name Tag: Me", "chat"],
	["Name Dye", "aa0000,0000bb", "Royal Dye", "chat"],
	["Chat Dye", "ff8800", "Orange Chat", "chat"],
	["Prefix Divider", "#FFD700|»", "Arrow Divider", "chat"],
	["Dead Tag", "#FFFFFF|RIP", "RIP Tag", "chat"],
	["Spectator Tag", "#FFFFFF|AFK", "AFK Tag", "chat"],
	["Join Message", "#FFFFFF|{name} is here", "Hello", "chat"],
	["Join Team Message", "#FFFFFF|{name} joins {team}", "Hi Team", "chat"],
	["Leave Message", "#FFFFFF|{name} left", "Bye", "chat"],
	["Hud Title", "#4BDEFF|Champion", "Champion", "effect"],
	["Hud Title", "#4BDEFF|", "Blank Title", "effect"],
	["Death Card", "#FFFFFF|Nice shot", "Nice Shot", "effect"],
	["Gravestone Message", "#FFFFFF|Told you so", "Told You So", "effect"],
	["Limited Chat Bubble", "#FFFFFF|Merry Smissmas!", "Smissmas", "effect"],
	["Battle Call", "charge_now", "Charge", "sound"],
	["Death Cry", "wilhelm", "Wilhelm", "sound"],
	["Medic Cry", "help_me", "Help", "sound"],
	["Taunt Reaction", "laugh", "Laugh", "sound"],
	["Ubercharge Reaction", "power_up", "Power", "sound"],
	["REM", "victory", "Victory", "sound"],
	["Dispenser Theme", "lounge,30", "Lounge", "sound"],
	["Spawn Music", "jingle_bells,30", "Jingle Spawn", "sound"],
	["Upgrade Station Music", "machine,30", "Machine", "sound"],
	// A trail or emote without its sprite picture: the normal picture.
	["Trail", "materials/trails/fire.vmt", "Fire Trail", "none"],
	["Emote", "smile", "Smile", "none"],
	["Site Look", "Site_Flair:hat-party", "Party Hat", "site"],
	["Site Look", "Site_Wardrobe:stance-1", "Stance", "site"],
	["Site Look", "Site_Flair:no-such-look", "Nothing", "none"],
	// No preview yet: the normal picture.
	["Weapon", "rocket", "Rocket", "none"],
	["Badge", "", "Badge", "none"],
	["Player Title", "E7B53B", "Title: Admin", "none"],
	["Building Title", "E7B53B", "Building Title: Sentry Nest", "none"],
	["Death Ragdoll", "Burning", "Death Ragdoll: Burning", "none"],
	// Never a preview.
	["Consumable", "Item_Ammo", "Ammo Pack", "none"],
	["Chest", "Item_Chest1", "Crate", "none"],
	["Miscellaneous", "Item_Gift10", "$10 Gift Card", "none"],
	["Miscellaneous", "Item_EXPPack500", "500 EXP", "none"],
	["Miscellaneous", "", "Old Coin", "none"],
	["Trash", "", "Burnt Item", "none"],
];

describe("itemPreviewKind", () => {
	test.each(cases)("%s (%s, %s) gets %s", (type, fn, name, kind) => {
		expect(itemPreviewKind({ function: fn, name, type })).toBe(kind);
		expect(hasItemPreview({ function: fn, name, type })).toBe(kind !== "none");
	});

	test("every item kind of the item editor is covered", () => {
		const types = new Set(cases.map(([type]) => type));
		for (const kind of ITEM_KINDS) {
			expect(kind.types.some((type) => types.has(type))).toBe(true);
		}
	});

	test("a trail or emote previews when its picture is its sprite", () => {
		const trail = {
			function: "materials/Titan2/Content/Items/trail/icloud.vmt",
			image: "/assets/images/items/trails/icloud.png",
			name: "Trail: iCloud",
			type: "Trail",
		};
		const emote = {
			function: "1857",
			image: "images/items/emotes/1857.png",
			name: "FeelsBadMan",
			type: "Emote",
		};
		expect(itemPreviewKind(trail)).toBe("trail");
		expect(itemPreviewKind(emote)).toBe("emote");
		expect(
			spritePicture({ ...emote, image: "images/items/emotes/1864.gif" })
		).toBe(false);
		expect(
			spritePicture({ ...trail, function: "materials/trails/icloud.vtf" })
		).toBe(false);
		expect(
			spritePicture({ ...trail, image: "/art/items/trail-icloud.webp" })
		).toBe(false);
		expect(spritePicture({ ...trail, image: null })).toBe(false);
		expect(spritePicture({ ...emote, type: "Badge" })).toBe(false);
	});

	test("a chest, gift card or EXP pack function wins over its type", () => {
		expect(
			itemPreviewKind({ function: "Item_Gift5", name: "x", type: "Chat Dye" })
		).toBe("none");
		expect(
			itemPreviewKind({ function: "Item_Chest2", name: "x", type: "Death Cry" })
		).toBe("none");
	});

	test("a broken or missing function gets no preview", () => {
		expect(itemPreviewKind({ function: "", name: "x", type: "Chat Dye" })).toBe(
			"none"
		);
		expect(
			itemPreviewKind({ function: null, name: "x", type: "Death Cry" })
		).toBe("none");
		expect(
			itemPreviewKind({
				function: "#123456|gg",
				name: "x",
				type: "Chat Bubble",
			})
		).toBe("none");
		expect(itemPreviewKind({ name: "x" })).toBe("none");
	});
});

describe("typeMayPreview", () => {
	test("is true for every type that gets a preview", () => {
		for (const [type, , , kind] of cases) {
			if (kind !== "none") {
				expect(typeMayPreview(type)).toBe(true);
			}
		}
	});

	test("is false for types that never do, and true for an unknown type", () => {
		for (const type of ["Hat", "Chest", "Consumable", "Miscellaneous"]) {
			expect(typeMayPreview(type)).toBe(false);
		}
		expect(typeMayPreview(null)).toBe(true);
		expect(typeMayPreview("")).toBe(true);
	});
});

describe("soundWhen", () => {
	test("every sound type has its line, taken from its own explanation", () => {
		for (const kind of ITEM_KINDS.filter((k) => k.soundDir !== undefined)) {
			for (const type of kind.types) {
				const when = SOUND_WHEN[type];
				expect(when).toBeDefined();
				expect(itemTypeExplanation(type)).toContain(when?.clause ?? "?");
				expect(soundWhen(type)).toEndWith(`${when?.clause}.`);
			}
		}
	});

	test("reads as a sentence", () => {
		expect(soundWhen("Death Cry")).toBe("Plays when you die in game.");
		expect(soundWhen(" Battle Call ")).toBe(
			"Replaces your Battle Cry voice lines."
		);
		expect(soundWhen("Hat")).toBeNull();
		expect(soundWhen(null)).toBeNull();
	});
});
