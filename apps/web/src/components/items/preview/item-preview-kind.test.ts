/// <reference types="bun" />

/** Which preview each kind of item gets, the same in all four places. */
import { describe, expect, test } from "bun:test";
import { itemTypeExplanation } from "@hype/contracts/item-schema";
import { ITEM_KINDS, SOUND_ITEM_TYPES } from "@hype/contracts/staff-item-kinds";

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
	["Join Location", "#FFD700|the Moon", "The Moon", "chat"],
	["Voice Line Message", "#FFFFFF|Much obliged!", "Thanks", "chat"],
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
	["Mention Sound", "wood_knock", "Wood Knock", "sound"],
	["Taunt Reaction", "laugh", "Laugh", "sound"],
	// A blast with TF2's own sound (#2277).
	["Taunt Reaction", "143", "Explosion", "sound"],
	["Ubercharge Reaction", "power_up", "Power", "sound"],
	["REM", "victory", "Victory", "sound"],
	["Dispenser Theme", "lounge,30", "Lounge", "sound"],
	["Spawn Music", "jingle_bells,30", "Jingle Spawn", "sound"],
	["Upgrade Station Music", "machine,30", "Machine", "sound"],
	// TF2's own sounds, of a list: nothing else has a file to play (#7062).
	["Say Sound", "nope", "Say Sound: Nope", "sound"],
	["Entrance Theme", "ship_horn", "Entrance Theme: Ship Horn", "sound"],
	["Spray Sound", "banana_slip", "Spray Sound: Banana Slip", "sound"],
	["Round Start Music", "conga", "Round Start Music: Conga", "sound"],
	["Round Music", "more_gun", "Round Music: More Gun", "sound"],
	["Round Music", "no_such_track", "Round Music: Nothing", "none"],
	["Backbling", "lantern", "Backbling: Lantern", "back"],
	["Backbling", "no_such_thing", "Backbling: Nothing", "none"],
	["Taunt", "floss", "Taunt: Floss", "taunt"],
	["Taunt", "", "Taunt: Floss", "none"],
	["Mini Hat", "dueler", "Mini Hat: Dueler", "hat"],
	["Limited Mini Hat", "dueler", "Mini Hat: Dueler", "hat"],
	["Mini Hat", "no_such_hat", "Mini Hat: Nothing", "none"],
	// A trail or emote without its sprite picture: the normal picture.
	["Trail", "materials/trails/fire.vmt", "Fire Trail", "none"],
	["Emote", "smile", "Smile", "none"],
	["AFK Sprite", "Sandvich", "AFK Sprite: Sandvich Break", "afk"],
	["AFK Sprite", "Moonwalk", "AFK Sprite: Moonwalk", "none"],
	["Site Look", "Site_Flair:hat-party", "Party Hat", "site"],
	["Site Look", "Site_Wardrobe:stance-1", "Stance", "site"],
	["Site Look", "Site_Flair:no-such-look", "Nothing", "none"],
	["Profile Theme", "Site_Flair:theme-titan", "Saturnrise", "site"],
	["Site Theme", "Site_Flair:site-mann-co", "Mann Co. Catalog", "site"],
	["Player Title", "E7B53B", "Title: Admin", "title"],
	// No preview yet: the normal picture.
	["Weapon", "rocket", "Rocket", "none"],
	// The item itself: which weapon it is belongs to each copy.
	["Custom Weapon", "", "Giant Heavy's Minigun", "none"],
	["Badge", "", "Badge", "none"],
	["Building Title", "E7B53B", "Building Title: Sentry Nest", "none"],
	["Charge Reaction", "shield_roar", "Charge", "sound"],
	["Paint Can", "titan-teal", "Paint Can: Titan Teal", "none"],
	["Death Ragdoll", "Burning", "Death Ragdoll: Burning", "none"],
	["Pet Egg", "", "Pet Egg", "egg"],
	["Pet Egg", "PetEgg_epic", "Epic Pet Egg", "egg"],
	["Pet Title", "E7B53B", "Pet Title: Loud Lunchbox", "none"],
	["Pet Food", "PetFood_bread", "Bread", "none"],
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

	test("a name tag without a colour previews once it is painted", () => {
		const tag = { function: "", name: "Name Tag: Sir", type: "Name Tag" };
		expect(itemPreviewKind(tag)).toBe("none");
		const paint = { key: "titan-teal", spec: "4FE3D0" };
		expect(itemPreviewKind({ ...tag, paint })).toBe("chat");
	});

	test("a robot head shows its model, once it has its own picture", () => {
		const head = { name: "Giant Soldier Robot Head", type: "Robot Head" };
		const image = "art/items/robot-head-soldier-giant.webp";
		expect(itemPreviewKind({ ...head, image })).toBe("model");
		expect(typeMayPreview(head.type)).toBe(true);
		expect(
			itemPreviewKind({ ...head, image: "art/items/bounty-head.webp" })
		).toBe("none");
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
		expect(
			itemPreviewKind({
				...trail,
				function: "materials/Titan2/Content/Items/trail/goldrails.vmt",
				image: "/art/items/trails/goldrails.webp",
			})
		).toBe("trail");
		expect(itemPreviewKind(emote)).toBe("emote");
		expect(
			spritePicture({
				...emote,
				function: "buffering",
				image: "/art/items/emotes/buffering.webp",
			})
		).toBe(true);
		expect(
			spritePicture({ ...emote, image: "images/items/emotes/1864.gif" })
		).toBe(false);
		// A moving emote: its material's name ends in _3, its picture's does not.
		const dipper = {
			function: "2704_3",
			image: "/assets/images/items/emotes/2704.gif",
			name: "Cuddle Dipper",
			type: "Emote",
		};
		expect(itemPreviewKind(dipper)).toBe("emote");
		expect(spritePicture({ ...dipper, function: "2705_3" })).toBe(false);
		expect(
			spritePicture({ ...trail, function: "materials/trails/icloud.vtf" })
		).toBe(false);
		expect(
			spritePicture({ ...trail, image: "/art/items/trail-icloud.webp" })
		).toBe(false);
		expect(spritePicture({ ...trail, image: null })).toBe(false);
		expect(spritePicture({ ...emote, type: "Badge" })).toBe(false);
		// Made in the Item Designer: its files carry the upload's last 6 digits.
		const upload = `https://media.example.test/uploads/${"0".repeat(26)}ab12cd.webp`;
		const designed = {
			function: "ws_rubber_duck_ab12cd",
			image: upload,
			name: "Rubber Duck",
			type: "Emote",
		};
		const path = "materials/Titan2/Content/Items/trail/ws_ab12cd.vmt";
		expect(itemPreviewKind(designed)).toBe("emote");
		expect(
			itemPreviewKind({ ...designed, function: path, type: "Trail" })
		).toBe("trail");
		expect(spritePicture({ ...designed, function: "ws_duck_ffffff" })).toBe(
			false
		);
		expect(spritePicture({ ...designed, type: "Badge" })).toBe(false);
		const drawn = { ...emote, function: "SapperSmile" };
		expect(
			itemPreviewKind({ ...drawn, image: "art/items/emote-sappersmile.webp" })
		).toBe("emote");
		expect(
			spritePicture({ ...drawn, image: "art/items/emote-spray.webp" })
		).toBe(false);
	});

	test("a copy of a kept weapon previews by its serial", () => {
		const weapon = {
			function: "",
			name: "Giant Heavy's Minigun",
			type: "Custom Weapon",
		};
		expect(itemPreviewKind({ ...weapon, serial: 12_045 })).toBe("weapon");
		expect(itemPreviewKind({ ...weapon, serial: null })).toBe("none");
		expect(itemPreviewKind({ ...weapon, serial: 0 })).toBe("none");
		expect(typeMayPreview(weapon.type)).toBe(true);
		expect(itemPreviewKind({ ...weapon, serial: 12_045, type: "Weapon" })).toBe(
			"none"
		);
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

describe("an Unusual copy (#1727)", () => {
	const unusual = { id: 13 };

	test("always has a preview, with its effect", () => {
		for (const [type, fn] of [
			["Building Title", "E7B53B"],
			["Pet Title", "E7B53B"],
			["Emote", "smile"],
		] as const) {
			const item = { function: fn, name: "x", type };
			expect(itemPreviewKind(item)).toBe("none");
			expect(itemPreviewKind({ ...item, unusual })).toBe("unusual");
		}
	});

	test("keeps the preview its kind has", () => {
		for (const [type, fn, kind] of [
			["Player Title", "E7B53B", "title"],
			["Backbling", "lantern", "back"],
			["Gravestone Message", "#FFFFFF|Told you so", "effect"],
			["AFK Sprite", "Sandvich", "afk"],
			["Taunt", "floss", "taunt"],
			["Mini Hat", "dueler", "hat"],
		] as const) {
			expect(itemPreviewKind({ function: fn, name: "x", type, unusual })).toBe(
				kind
			);
		}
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
		for (const type of SOUND_ITEM_TYPES) {
			const when = SOUND_WHEN[type];
			expect(when).toBeDefined();
			expect(itemTypeExplanation(type)).toContain(when?.clause ?? "?");
			expect(soundWhen(type)).toEndWith(`${when?.clause}.`);
		}
	});

	test("an item that does not work like its type has its own line", () => {
		expect(soundWhen("Taunt Reaction", "143")).toBe(
			"Goes off in a blast every time you taunt in game."
		);
		expect(soundWhen("Taunt Reaction", "laugh")).toBe(
			soundWhen("Taunt Reaction")
		);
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
