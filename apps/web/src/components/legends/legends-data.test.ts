import { describe, expect, test } from "bun:test";

import {
	allRaised,
	CHAPTERS,
	chapterCopy,
	hallStatus,
	LEGENDS,
	PATCH_NOTES,
	patchNotes,
	raise,
	raiseAll,
} from "./legends-data";

const FUTURE_PROMISE = /\b(?:soon|coming|not yet|later|comes next)\b/iu;

const FESTIVE = /festive|santa hat/iu;

/** Every chapter and note as the page shows them, festive contracts open or not. */
const pageCopy = (festiveOpen: boolean) =>
	JSON.stringify([
		CHAPTERS.map((c) => {
			const { festive: _festive, ...shown } = chapterCopy(c, festiveOpen);
			return shown;
		}),
		patchNotes(festiveOpen),
	]);

const WINTER = CHAPTERS.find((c) => c.id === "winter");

describe("hall of legends", () => {
	test("starts dark and counts each banner once", () => {
		const none = new Set<string>();
		expect(hallStatus(none)).toContain("Raise them");
		const one = raise(none, "grand-quest");
		expect(hallStatus(one)).toBe("1 of 7 banners raised.");
		expect(raise(one, "grand-quest")).toBe(one);
	});

	test("ignores names that are not legends", () => {
		const none = new Set<string>();
		expect(raise(none, "not-a-legend")).toBe(none);
	});

	test("all seven raised brings the legends home", () => {
		let up: ReadonlySet<string> = new Set<string>();
		for (const l of LEGENDS) {
			expect(allRaised(up)).toBe(false);
			up = raise(up, l.id);
		}
		expect(allRaised(up)).toBe(true);
		expect(allRaised(raiseAll())).toBe(true);
		expect(hallStatus(up)).toBe("Every legend is home.");
	});

	test("banners take turns between the teams, oldest first", () => {
		LEGENDS.forEach((l, i) => {
			expect(l.team).toBe(i % 2 === 0 ? "red" : "blu");
		});
		const years = LEGENDS.map((l) => l.year);
		expect([...years].sort()).toEqual(years);
	});

	test("copy keeps the house rules: no em dashes", () => {
		const text = JSON.stringify([LEGENDS, CHAPTERS, PATCH_NOTES]);
		expect(text.includes(String.fromCodePoint(0x20_14))).toBe(false);
	});

	test("copy tells what players have today, never what comes later", () => {
		// Every chapter, the winter one included, with the festive contracts
		// closed (as today) and open.
		expect(pageCopy(false)).not.toMatch(FUTURE_PROMISE);
		expect(pageCopy(true)).not.toMatch(FUTURE_PROMISE);
	});

	test("festive contracts closed: no festive contract or Santa Hat 2026", () => {
		expect(pageCopy(false)).not.toMatch(FESTIVE);
		expect(WINTER).toBeDefined();
		const winter = chapterCopy(WINTER ?? CHAPTERS[0], false);
		expect(winter.body).toContain("Snow falls on titan");
		expect(winter.points).toEqual(["Snow on the site, with an off switch"]);
		expect(winter.statusNote).toBe("Snow is falling now.");
	});

	test("festive contracts open: the contracts and the hat are back", () => {
		const text = pageCopy(true);
		expect(text).toContain("Finish five different festive contracts");
		expect(text).toContain("Santa Hat 2026 for five different ones");
		expect(text).toContain(
			"Added Santa Hat 2026, the Christmas 2026 season reward"
		);
	});

	test("chapters: unique ids, numerals in order after the hall (I)", () => {
		expect(new Set(CHAPTERS.map((c) => c.id)).size).toBe(CHAPTERS.length);
		const numerals = ["II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];
		CHAPTERS.forEach((c, i) => {
			expect(c.numeral).toBe(numerals[i] ?? "");
			expect(c.statusNote.length).toBeGreaterThan(0);
		});
	});
});
