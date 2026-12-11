import { describe, expect, test } from "bun:test";

import {
	byteLength,
	charLength,
	fitName,
	isBackMade,
	NAME_TAG_SLOT,
	nameDyeFunction,
	otherNameTagSlot,
	parseNameDye,
	tagFromItem,
} from "./name-tags";

describe("tagFromItem", () => {
	test("removes the item prefix and the star, keeps the colour", () => {
		expect(
			tagFromItem({ function: "E7B53B", name: "Name Tag: Esquire" })
		).toEqual({ color: "e7b53b", text: "Esquire" });
		expect(
			tagFromItem({ function: "cf7336", name: "Name Tag: *of Dustbowl" })
		).toEqual({ color: "cf7336", text: "of Dustbowl" });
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

	test("a bad colour is no colour", () => {
		expect(tagFromItem({ function: "red", name: "Name Tag: Sir" }).color).toBe(
			""
		);
	});

	test("a starred tag was made for after the name", () => {
		expect(isBackMade("Name Tag: *of Dustbowl")).toBe(true);
		expect(isBackMade("Name Tag: Esquire")).toBe(false);
	});
});

describe("slots", () => {
	test("each name tag slot knows the other one", () => {
		expect(otherNameTagSlot(NAME_TAG_SLOT.front)).toBe(NAME_TAG_SLOT.back);
		expect(otherNameTagSlot(NAME_TAG_SLOT.back)).toBe(NAME_TAG_SLOT.front);
		expect(otherNameTagSlot(44)).toBeNull();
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

describe("name dyes", () => {
	test("the function is written and read RED first", () => {
		const fn = nameDyeFunction("ff6a00", "00c2ff");
		expect(fn).toBe("ff6a00,00c2ff");
		expect(parseNameDye(fn)).toEqual({ blu: "00c2ff", red: "ff6a00" });
	});

	test("accepts a leading # and upper case, needs both colours", () => {
		expect(parseNameDye("#FF6A00, #00C2FF")).toEqual({
			blu: "00c2ff",
			red: "ff6a00",
		});
		expect(parseNameDye("ff6a00,")).toBeNull();
		expect(parseNameDye("")).toBeNull();
		expect(parseNameDye(null)).toBeNull();
	});
});
