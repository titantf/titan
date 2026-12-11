import { describe, expect, test } from "bun:test";
import { runsOfTag } from "@hype/contracts/name-tags";
import {
	byteLength,
	charLength,
	dyesOfSlots,
	equipTag,
	fitName,
	gameChatFit,
	isBackMade,
	leftOutNotes,
	NAME_ROOM,
	RANDOM_TAG,
	siteListFit,
	tagFromItem,
	tagsOfSlots,
} from "./name-fit";
import type { NameSlots, TagItem } from "./types";

const item = (itemId: string, name: string, fn = ""): TagItem => ({
	function: fn,
	image: "images/items/name_tag.png",
	itemId,
	name,
	quality: "Common",
});

const ESQUIRE = item("t1", "Name Tag: Esquire", "E7B53B");
const DUSTBOWL = item("t2", "Name Tag: *of Dustbowl", "cf7336");
const EMPTY: NameSlots = { back: null, front: null };

describe("tagFromItem", () => {
	test("removes the item prefix and the star, keeps the colour", () => {
		expect(tagFromItem(ESQUIRE)).toEqual({ color: "e7b53b", text: "Esquire" });
		expect(tagFromItem(DUSTBOWL)).toEqual({
			color: "cf7336",
			text: "of Dustbowl",
		});
	});

	test("reads limited tags and doubled quotes like the plugin", () => {
		expect(tagFromItem({ name: "Limited Name Tag: Smissmas ''26" }).text).toBe(
			"Smissmas '26"
		);
	});

	test("an inline colour code colours a tag without its own colour", () => {
		expect(tagFromItem({ name: "Name Tag: #ff0000Hot" })).toEqual({
			color: "ff0000",
			text: "Hot",
		});
	});

	test("inline colour codes are colour switches, as the game draws them", () => {
		// Legacy item 2825: the blue fade of "Black Knight" over a white base.
		expect(
			tagFromItem({
				function: "FFFFFF",
				name: "Name Tag: #5773f1Bl#6a74eea#7374ecck Knight",
			})
		).toEqual({
			color: "ffffff",
			runs: [
				{ color: "5773f1", text: "Bl" },
				{ color: "6a74ee", text: "a" },
				{ color: "7374ec", text: "ck Knight" },
			],
			text: "Black Knight",
		});
		// Legacy item 2506: the base colour runs up to the first code.
		expect(
			tagFromItem({
				function: "55FFFF",
				name: "Limited Name Tag: Snowm#FFFFFFan",
			})
		).toEqual({
			color: "55ffff",
			runs: [
				{ color: "55ffff", text: "Snowm" },
				{ color: "ffffff", text: "an" },
			],
			text: "Snowman",
		});
	});

	test("runsOfTag gives a one-colour tag one run", () => {
		expect(runsOfTag(tagFromItem(ESQUIRE))).toEqual([
			{ color: "e7b53b", text: "Esquire" },
		]);
	});

	test("a bad colour is no colour", () => {
		expect(tagFromItem({ function: "red", name: "Name Tag: Sir" }).color).toBe(
			""
		);
	});

	test("a starred tag was made for after the name", () => {
		expect(isBackMade(DUSTBOWL.name)).toBe(true);
		expect(isBackMade(ESQUIRE.name)).toBe(false);
	});
});

describe("lengths", () => {
	test("letters for the site, bytes for the game", () => {
		expect(charLength("★ Zoë")).toBe(5);
		expect(byteLength("★ Zoë")).toBe(8);
	});
});

describe("fitName", () => {
	const both = { back: "of Dustbowl", front: "Esquire", name: "Kettle Drum" };

	test("both tags when they fit", () => {
		expect(fitName(both, 48)).toEqual({
			back: true,
			front: true,
			need: 31,
			used: 31,
		});
	});

	test("exactly the room still fits", () => {
		expect(fitName(both, 31).back).toBe(true);
		expect(fitName(both, 30).back).toBe(false);
	});

	test("too long: the back tag is left out first", () => {
		expect(fitName(both, 24)).toEqual({
			back: false,
			front: true,
			need: 31,
			used: 19,
		});
	});

	test("the back tag stays when only it fits", () => {
		const fit = fitName(
			{ back: "Jr.", front: "Grand Marshal of Sawmill", name: "Kettle Drum" },
			24
		);
		expect(fit).toMatchObject({ back: true, front: false, used: 15 });
	});

	test("no tag fits: the bare name, never cut", () => {
		const name = "A name that is thirty-one long!";
		const fit = fitName({ back: "Jr.", front: "Sir", name }, 24);
		expect(fit).toEqual({ back: false, front: false, need: 39, used: 31 });
	});

	test("an empty slot is not a tag", () => {
		expect(
			fitName({ back: " ", front: null, name: "Kettle Drum" }, 48)
		).toEqual({ back: false, front: false, need: 11, used: 11 });
	});

	test("the game counts bytes", () => {
		const parts = { back: "★★★★★★", front: "Sir", name: "Zoë" };
		expect(fitName(parts, 16).back).toBe(true);
		expect(fitName(parts, 16, byteLength)).toMatchObject({
			back: false,
			front: true,
			need: 27,
		});
	});
});

describe("places", () => {
	const tags = {
		back: { color: "", text: "of Dustbowl" },
		front: { color: "", text: "Esquire" },
	};

	test("game chat keeps both tags of a usual name", () => {
		const { fit, tags: shown } = gameChatFit(tags, "Kettle Drum");
		expect(fit.used).toBe(31);
		expect(shown).toEqual(tags);
	});

	test("game chat leaves the back tag out for the longest Steam name", () => {
		const { fit, tags: shown } = gameChatFit(
			tags,
			"A name that is thirty-one long!"
		);
		expect(fit.need).toBeGreaterThan(NAME_ROOM.gameChat);
		expect(shown).toEqual({ back: null, front: tags.front });
	});

	test("site rows: a usual name keeps both tags, on a phone too", () => {
		expect(siteListFit(tags, "Kettle Drum")).toEqual({
			back: "always",
			front: "always",
		});
		expect(leftOutNotes(tags, "Kettle Drum")).toEqual([]);
	});

	test("site rows: a longer name loses the back tag on a phone only", () => {
		expect(siteListFit(tags, "Kettle Drum the 2nd")).toEqual({
			back: "wide",
			front: "always",
		});
		const notes = leftOutNotes(tags, "Kettle Drum the 2nd");
		expect(notes).toHaveLength(1);
		expect(notes[0]?.phoneOnly).toBe(true);
		expect(notes[0]?.text).toContain('"of Dustbowl"');
	});

	test("notes name every place that leaves a tag out", () => {
		const notes = leftOutNotes(
			{
				back: tags.back,
				front: { color: "", text: "Grand Marshal of Sawmill" },
			},
			"Kettle Drum, Second of Teufort"
		);
		expect(notes.map((note) => note.phoneOnly)).toEqual([false, false]);
		expect(notes[0]?.text).toStartWith(
			'Too long for game chat: "Grand Marshal of Sawmill" will not show there.'
		);
		expect(notes[0]?.text).toContain("needs 67 characters");
		expect(notes[1]?.text).toContain(
			'"Grand Marshal of Sawmill" and "of Dustbowl"'
		);
	});

	test("a phone never shows a tag the wide screen leaves out", () => {
		// Wide: front + name fits (40), both do not. Phone: only back + name fits.
		const fit = siteListFit(
			{
				back: { color: "", text: "Jr." },
				front: { color: "", text: "Grand Marshal X" },
			},
			"A name of twenty-four..."
		);
		expect(fit).toEqual({ back: "never", front: "wide" });
	});
});

describe("equipTag", () => {
	test("puts a tag in an empty slot", () => {
		expect(equipTag(EMPTY, "back", DUSTBOWL)).toEqual({
			moved: false,
			slots: { back: DUSTBOWL, front: null },
		});
	});

	test("a tag worn in the other slot moves, it is never worn twice", () => {
		const worn: NameSlots = { back: DUSTBOWL, front: ESQUIRE };
		expect(equipTag(worn, "back", ESQUIRE)).toEqual({
			moved: true,
			slots: { back: ESQUIRE, front: null },
		});
	});

	test("unequip and random leave the other slot alone", () => {
		const worn: NameSlots = { back: DUSTBOWL, front: ESQUIRE };
		expect(equipTag(worn, "front", null).slots).toEqual({
			back: DUSTBOWL,
			front: null,
		});
		expect(equipTag(worn, "front", "random")).toEqual({
			moved: false,
			slots: { back: DUSTBOWL, front: "random" },
		});
	});

	test("does not change the slots it was given", () => {
		const worn: NameSlots = { back: null, front: ESQUIRE };
		equipTag(worn, "back", ESQUIRE);
		expect(worn.front).toBe(ESQUIRE);
	});
});

describe("dyesOfSlots", () => {
	const slot = (category: string, fn: string | null) => ({
		category,
		item: fn === null ? null : { function: fn },
	});

	test("reads the name dye as red,blu and the chat dye", () => {
		expect(
			dyesOfSlots([
				slot("Name Tag", "e7b53b"),
				slot("Name Dye", "FF6A00,#00C2FF"),
				slot("Chat Dye", "9be564"),
			])
		).toEqual({ chat: "9be564", nameBlu: "00c2ff", nameRed: "ff6a00" });
	});

	test("half a name dye is no name dye, an empty slot no dye", () => {
		expect(
			dyesOfSlots([slot("Name Dye", "ff6a00,"), slot("Chat Dye", null)])
		).toEqual({ chat: undefined });
	});
});

describe("tagsOfSlots", () => {
	test("the slot decides the side", () => {
		expect(tagsOfSlots({ back: ESQUIRE, front: DUSTBOWL })).toEqual({
			back: { color: "e7b53b", text: "Esquire" },
			front: { color: "cf7336", text: "of Dustbowl" },
		});
	});

	test("today (one slot): a starred tag prints after the name", () => {
		expect(tagsOfSlots({ back: null, front: DUSTBOWL }, false)).toEqual({
			back: { color: "cf7336", text: "of Dustbowl" },
			front: null,
		});
		expect(tagsOfSlots({ back: null, front: ESQUIRE }, false).front?.text).toBe(
			"Esquire"
		);
	});

	test("random shows a stand-in", () => {
		expect(tagsOfSlots({ back: "random", front: null }).back).toBe(RANDOM_TAG);
	});
});
