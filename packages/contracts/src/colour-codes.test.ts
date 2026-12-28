import { describe, expect, test } from "bun:test";

import {
	colouredName,
	colourRuns,
	firstColour,
	hasColourCodes,
	plainPlayerName,
	plainText,
	shownName,
	stripNameTags,
} from "./colour-codes";
import { tagFromItem } from "./name-tags";

// The Titanium Name Tag that showed its codes in the inventory tooltip.
const TAG_2021 = "#3379852#3b9aab0#43bbd42#4bdeff1";

describe("colour codes", () => {
	test("the 2021 tag is 2021 in four blues", () => {
		expect(plainText(TAG_2021)).toBe("2021");
		expect(colourRuns(TAG_2021)).toEqual([
			{ color: "337985", text: "2" },
			{ color: "3b9aab", text: "0" },
			{ color: "43bbd4", text: "2" },
			{ color: "4bdeff", text: "1" },
		]);
		expect(hasColourCodes(TAG_2021)).toBe(true);
		expect(firstColour(TAG_2021)).toBe("337985");
	});

	test("the full item name reads as a name tag", () => {
		const name = `Name Tag: ${TAG_2021}`;
		expect(plainText(name)).toBe("Name Tag: 2021");
		expect(colourRuns(name, "ffffff")).toEqual([
			{ color: "ffffff", text: "Name Tag: " },
			{ color: "337985", text: "2" },
			{ color: "3b9aab", text: "0" },
			{ color: "43bbd4", text: "2" },
			{ color: "4bdeff", text: "1" },
		]);
		const tag = tagFromItem({ function: "", name });
		expect(tag.text).toBe("2021");
		expect(tag.runs?.map((r) => r.color)).toEqual([
			"337985",
			"3b9aab",
			"43bbd4",
			"4bdeff",
		]);
	});

	test("upper case codes and codes mid word", () => {
		expect(colourRuns("#5773F1Bl#6a74eea#7374ecck Knight")).toEqual([
			{ color: "5773f1", text: "Bl" },
			{ color: "6a74ee", text: "a" },
			{ color: "7374ec", text: "ck Knight" },
		]);
	});

	test("text without codes is one run in the base colour", () => {
		expect(colourRuns("Strange Scattergun", "CF6A32")).toEqual([
			{ color: "cf6a32", text: "Strange Scattergun" },
		]);
		expect(colourRuns("Strange Scattergun")).toEqual([
			{ color: "", text: "Strange Scattergun" },
		]);
		expect(colourRuns("")).toEqual([]);
		expect(colourRuns(null)).toEqual([]);
	});

	describe("malformed input is left as text", () => {
		test("a lone #", () => {
			expect(plainText("#")).toBe("#");
			expect(plainText("Tag #")).toBe("Tag #");
			expect(colourRuns("#")).toEqual([{ color: "", text: "#" }]);
			expect(hasColourCodes("#")).toBe(false);
		});

		test("a short hex", () => {
			expect(plainText("#abc")).toBe("#abc");
			expect(plainText("#12345")).toBe("#12345");
			expect(plainText("#fff Fan")).toBe("#fff Fan");
			expect(hasColourCodes("#abcde")).toBe(false);
		});

		test("a # inside normal text", () => {
			expect(plainText("Fan #1")).toBe("Fan #1");
			expect(plainText("C# Developer")).toBe("C# Developer");
			expect(plainText("#hashtag")).toBe("#hashtag");
			expect(plainText("Top #2021 player")).toBe("Top #2021 player");
			expect(colourRuns("Team #1 & #ffcc00Gold")).toEqual([
				{ color: "", text: "Team #1 & " },
				{ color: "ffcc00", text: "Gold" },
			]);
		});

		test("a code with nothing after it colours nothing", () => {
			expect(plainText("Gold#ffcc00")).toBe("Gold");
			expect(colourRuns("Gold#ffcc00")).toEqual([{ color: "", text: "Gold" }]);
		});

		test("seven hex digits keep the seventh as text", () => {
			expect(plainText("#1234567")).toBe("7");
		});
	});

	test("TF2 chat colour bytes and the legacy doubled quote", () => {
		expect(plainText("\u0007FF0000Red\u000800FF00FFGreen")).toBe("RedGreen");
		expect(plainText("Engineer''s Hat")).toBe("Engineer's Hat");
		expect(colourRuns("Engineer''s #ff0000Hat")).toEqual([
			{ color: "", text: "Engineer's " },
			{ color: "ff0000", text: "Hat" },
		]);
	});

	test("player names lose chat colour tags and codes", () => {
		expect(plainPlayerName("<#ef8141>Poot Man")).toBe("Poot Man");
		expect(plainPlayerName("<#EF8141>Red <#00ff00ff>Green")).toBe("Red Green");
		expect(plainPlayerName("#ef8141Poot Man")).toBe("Poot Man");
		expect(plainPlayerName("\u0007FF0000Red")).toBe("Red");
		expect(plainPlayerName("<#ef8141>")).toBe("");
		expect(plainPlayerName(null)).toBe("");
		expect(plainPlayerName("<3 Medic #1 <#abc>")).toBe("<3 Medic #1 <#abc>");
		expect(plainPlayerName("Don''t")).toBe("Don''t");
	});

	test("a staff log line loses the tags and keeps its numbers", () => {
		expect(stripNameTags("banned <#ef8141>Poot Man, report #123456")).toBe(
			"banned Poot Man, report #123456"
		);
		expect(stripNameTags(null)).toBe("");
	});
});

describe("colouredName", () => {
	const knight = "Name Tag: #5773f1Bl#6a74eea#7374ecck Knight";

	test("keeps the codes of a name, nothing for a name without them", () => {
		expect(colouredName({ name: ` ${knight} `, type: "Name Tag" })).toBe(
			knight
		);
		expect(colouredName({ name: "Name Tag: Esquire", type: "Name Tag" })).toBe(
			undefined
		);
		expect(colouredName({ name: "#1 Fan", type: "Badge" })).toBe(undefined);
	});

	test("the letters before a tag's first code get the tag's own colour", () => {
		const item = { function: "E7B53B", type: "Limited Name Tag" };
		expect(
			colouredName({ ...item, name: "Limited Name Tag: *Sun#ff0000set" })
		).toBe("Limited Name Tag: *#E7B53BSun#ff0000set");
		expect(colouredName({ ...item, name: knight })).toBe(knight);
		expect(
			colouredName({ function: "E7B53B", name: "Sun#ff0000set", type: "Hat" })
		).toBe("Sun#ff0000set");
	});

	test("the name to draw is the coloured one when there is one", () => {
		expect(shownName({ colouredName: knight, name: "Black Knight" })).toBe(
			knight
		);
		expect(shownName({ name: "Esquire" })).toBe("Esquire");
	});
});
