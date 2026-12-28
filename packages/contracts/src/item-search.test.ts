import { describe, expect, test } from "bun:test";

import {
	itemSearchMatcher,
	itemSearchPattern,
	itemSearchText,
} from "./item-search";

/** Whether `search` finds the item. */
const finds = (search: string, name: string, quality = "Legendary") =>
	itemSearchMatcher(search)(itemSearchText({ name, quality }));

/** Every multi-colour item of the catalogue on 2026-12-24: stored, as read. */
const MULTI_COLOUR = [
	[
		"Name Tag: #1CB7BAM#1BAEBCa#1BA5BFc#1B9CC1h#1B93C4i#1B8AC7n#1A81C9e #1A78CCM#1A70CEa#1A67D1n#1A5ED4i#1955D6f#194CD9e#1943DBs#193ADEt",
		"Name Tag: Machine Manifest",
	],
	[
		"Name Tag: #E58F00D#E79802e#EAA105a#ECAA07t#EFB40Ah #F2BD0DS#F4C60Fe#F7D012e#F9D914k#FCE217e#FFEC1Ar",
		"Name Tag: Death Seeker",
	],
	[
		"Name Tag: #779bedW#829aech#8d9aeci#989aect#a49aebe #af99ebK#ba99ebn#c599ebi#d098eag#db98eah#e698eat",
		"Name Tag: White Knight",
	],
	[
		"Limited Name Tag: #677afbD#7381f8a#7e88f6r#8a90f3k #9697f1M#a19eeea#ada5ebt#b9ade9t#c4b4e6e#d0bbe4r",
		"Limited Name Tag: Dark Matter",
	],
	[
		"Name Tag: #5773f1B#6073efl#6a74eea#7374ecc#7c74eak #8575e9K#8e75e7n#9875e5i#a176e4g#aa76e2h#b476e0t",
		"Name Tag: Black Knight",
	],
	[
		"Name Tag: #20C4E9N#1CB1D7i#189FC5g#158DB3h#117AA1t #0E688Fo#0A567Df #07436Bt#033159h#001F47e",
		"Name Tag: Night of the",
	],
	[
		"Name Tag: #D4E500W#C7E000r#BADC00a#ADD800t#A0D400h #94CF00o#87CB00f #7AC700t#6DC300h#61BF00e",
		"Name Tag: Wrath of the",
	],
	[
		"Name Tag: #c2a49cR#bc9996i#b48f92c#ab858fk #a07b8cR#93738ao#846b88l#736586l#605f83e#4b597ed",
		"Name Tag: Rick Rolled",
	],
	[
		"Limited Name Tag: #8e9ad6T#9596d6i#9d92d5t#a58ed4a#ac8ad4n#b487d3i#bc83d2t#c37fd2e",
		"Limited Name Tag: Titanite",
	],
	[
		"Name Tag: #FF4040C#FFA500o#FFFF00l#7CFC00o#00BFFFu#7B68EEr#D32CE6f#FF4040u#FFA500l",
		"Name Tag: Colourful",
	],
	[
		"Limited Name Tag: #FFFFFF❄#55FFFFW#FFFFFFi#55FFFFn#FFFFFFt#55FFFFe#FFFFFFr❄",
		"Limited Name Tag: ❄Winter❄",
	],
	[
		"Name Tag: #c2a49cR#b99695i#af8990c#a17d8dk #91728aR#7d6888o#666084l#4b597el",
		"Name Tag: Rick Roll",
	],
	[
		"Limited Name Tag: #8d34dbT#9231dci#982ddet#9d2adfa#a227e0n#a823e2i#ad20e3a",
		"Limited Name Tag: Titania",
	],
	[
		"Limited Name Tag: #55FFFFS#FFFFFFn#55FFFFo#FFFFFFw#55FFFFm#FFFFFFa#55FFFFn",
		"Limited Name Tag: Snowman",
	],
	[
		"Limited Name Tag: #55FFFFF#FFFFFFr#55FFFFo#FFFFFFs#55FFFFt#FFFFFFy",
		"Limited Name Tag: Frosty",
	],
	[
		"Name Tag: #FF4040R#FFA500a#FFFF00i#7CFC00n#00BFFFb#7B68EEo#D32CE6w",
		"Name Tag: Rainbow",
	],
	[
		"#FB8C38Um#f88759a#f58170m#f27b84u#f07496s#ed6ca7u#eb63b7m#e959c6e",
		"Umamusume",
	],
	[
		"Limited Name Tag: #FF4F5CS#FFFFFFa#FF4F5Cn#FFFFFFt#FF4F5Ca",
		"Limited Name Tag: Santa",
	],
	["Name Tag: #cf73362#b165370#9458372#764b360", "Name Tag: 2020"],
	["Name Tag: #3379852#3b9aab0#43bbd42#4bdeff1", "Name Tag: 2021"],
	["Name Tag: #e86af0S#9e379fE#493267X#373854Y", "Name Tag: SEXY"],
	["#FFFFFFPrin#c24b50✘#ffffffe", "Prin✘e"],
	["#42e0ffJ#70ffcfu#00ffaan", "Jun"],
] as const;

const CODE = /#[0-9A-F]{6}/;
const TAG = "Name Tag: #5773f1Bl#6a74eea#7374ecck Knight";

describe("an item search never sees a colour code (#1744)", () => {
	test.each(MULTI_COLOUR)("%s is found by its words", (stored, plain) => {
		const text = itemSearchText({ name: stored, quality: "Mythic" });
		expect(text).toBe(`MYTHIC ${plain.toUpperCase()}`);
		expect(text).not.toMatch(CODE);
		const words = plain.replace("Name Tag: ", "");
		for (const search of [
			plain,
			words,
			words.toLowerCase(),
			words.split(" ").toReversed().join(" "),
			`mythic ${words}`,
			stored,
		]) {
			expect([search, finds(search, stored, "Mythic")]).toEqual([search, true]);
		}
	});

	test("a code in the middle of a word", () => {
		for (const search of ["black knight", "Black", "lack kni", "KNIGHT"]) {
			expect([search, finds(search, TAG)]).toEqual([search, true]);
		}
		expect(finds("white knight", TAG)).toBe(false);
		expect(finds("5773f1", TAG)).toBe(false);
	});

	test("titles and other items with a code", () => {
		expect(finds("title: ghost", "Title: #ff0000Gh#00ff00ost")).toBe(true);
		expect(finds("ghost", "Title: #ff0000Gh#00ff00ost")).toBe(true);
		expect(finds("titan", "Name Tag: *TITAN")).toBe(true);
	});

	test("a search of nothing but a code finds nothing", () => {
		expect(finds("#5773f1", TAG)).toBe(false);
	});
});

describe("the words of a search", () => {
	test("match in any order, any case and with any spaces, and all of them", () => {
		expect(finds("  knight   BLACK ", "Name Tag: Black Knight")).toBe(true);
		expect(finds("legendary knight", "Name Tag: Black Knight")).toBe(true);
		expect(finds("black trail", "Name Tag: Black Knight")).toBe(false);
	});

	test("a later number starts where a number starts", () => {
		expect(finds("item 1", "Item 10")).toBe(true);
		expect(finds("item 1", "Item 21")).toBe(false);
		expect(
			finds("tag 2021", "Name Tag: #3379852#3b9aab0#43bbd42#4bdeff1")
		).toBe(true);
	});

	test("a type is found by its old and its new name (#846)", () => {
		expect(finds("Battle Cry: Trager", "Battle Call: Trager")).toBe(true);
		expect(finds("Battle Call: Trager", "Battle Cry: Trager")).toBe(true);
	});

	test("the signs of a regular expression are plain text", () => {
		expect(finds("(b.b)", "Bob")).toBe(false);
		expect(finds("what?! (new)", "What?! (New)")).toBe(true);
		expect(finds("#1 fan", "#1 Fan")).toBe(true);
	});

	test("an accent or a curly quote is no reason to miss a name", () => {
		for (const [search, name] of [
			["pinata", "Piñata"],
			["PIÑATA", "Piñata"],
			["piñata", "Pinata"],
			["uber", "Trail: Über"],
			["you’re", "Battle Cry: You're"],
			["you're", "Battle Cry: You’re"],
			["“hi”", 'Battle Cry: "Hi"'],
		] as const) {
			expect([search, finds(search, name)]).toEqual([search, true]);
		}
		// Another letter is still another letter, and other scripts stay as typed.
		expect(finds("pimata", "Piñata")).toBe(false);
		expect(finds("привет", "Привет")).toBe(true);
		expect(finds("❄winter", "❄Winter❄")).toBe(true);
	});

	test("a blank search finds everything", () => {
		for (const blank of ["", "  ", null, undefined]) {
			expect(itemSearchPattern(blank)).toBeNull();
			expect(itemSearchMatcher(blank)("COMMON NUKE")).toBe(true);
		}
	});

	test("more words than the name: what the list also searches", () => {
		const text = itemSearchText({ name: "Sparkles" }, "Trail");
		expect(itemSearchMatcher("trail sparkles")(text)).toBe(true);
	});
});
