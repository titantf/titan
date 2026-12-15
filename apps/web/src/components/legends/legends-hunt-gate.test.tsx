/// <reference types="bun" />
// Chapter I of the update page while the hunt's API serves no open hunt (the
// route 404s with the flag off, the read fails, another shape, open false):
// the seven legends' posters. While it answers open with all seven legends,
// the hunt's live cards come first and the posters stay under them. The read is passed in
// (legendsHuntFrom), so no module is mocked. Every name here is made up.
import { describe, expect, test } from "bun:test";
import type { Legend, LegendsHunt } from "@hype/contracts/legends-hunt";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { LEGENDS_HUNT_PATH, legendsHuntFrom } from "./legends-hunt-gate";
import { LegendsPage } from "./legends-page";

/** TF2 item lines the designer ruled out on the cards. */
const ITEM_DRESSING = /Strange|Level \d/;

/** Chapter I of the page markup (from the legends to the next chapter). */
const chapterOne = (html: string) =>
	html.slice(html.indexOf('id="legends"'), html.indexOf('id="then-now"'));

const NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII"] as const;
const WORDS = ["One", "Two", "Three", "Four", "Five", "Six", "Seven"];

/** A sleeping legend in `slot` (1 to 7). */
const legend = (slot: number): Legend => ({
	art: null,
	beatenAt: null,
	className: "soldier",
	finalBlow: null,
	health: 2_000_000,
	maxHealth: 2_000_000,
	name: `Legend ${WORDS[slot - 1]}`,
	numeral: NUMERALS[slot - 1] ?? "I",
	power: "Jumps on rockets over the front line.",
	slot,
	status: "asleep",
	team: slot % 2 === 1 ? "red" : "blu",
	top: [],
	wakesAt: `2026-12-${String(12 + slot * 2).padStart(2, "0")}T12:00:00.000Z`,
	weapons: ["Rocket Launcher", "Shovel"],
});

/** One beaten, one awake, five asleep (served out of slot order). */
const OPEN: LegendsHunt = {
	allBeaten: false,
	endsAt: "2027-01-15T12:00:00.000Z",
	legends: [
		...[7, 6, 5, 4, 3].map(legend),
		{
			...legend(2),
			art: "https://cdn.example.com/legend-two.png",
			className: null,
			health: 1_234_567,
			status: "awake",
			top: [
				{
					damage: 45_000,
					name: "Player One",
					rank: 1,
					steamId: "76561190000000001",
				},
			],
		},
		{
			...legend(1),
			beatenAt: "2026-12-15T09:30:00.000Z",
			finalBlow: { name: "Player Two", steamId: "76561190000000002" },
			health: 0,
			status: "beaten",
		},
	],
	open: true,
	season: 1,
};

/** The hunt read answering `answer` (an Error makes it fail). */
const answering = (answer: unknown) => {
	const reads: string[] = [];
	const read = () =>
		legendsHuntFrom((path) => {
			reads.push(path);
			return answer instanceof Error
				? Promise.reject(answer)
				: Promise.resolve(answer);
		});
	return { read, reads };
};

/** The page as the route renders it, with the hunt the read answered. */
const page = async (answer: unknown) =>
	renderWithSwitches(
		<LegendsPage festiveOpen={false} hunt={await answering(answer).read()} />,
		allSwitches(true)
	);

describe("legendsHuntFrom", () => {
	test("reads the hunt and serves it in slot order", async () => {
		const { read, reads } = answering(OPEN);
		const hunt = await read();
		expect(reads).toEqual([LEGENDS_HUNT_PATH]);
		expect(LEGENDS_HUNT_PATH).toBe("/api/legends");
		expect(hunt?.legends.map((l) => l.slot)).toEqual([1, 2, 3, 4, 5, 6, 7]);
		expect(hunt?.legends[0]?.name).toBe("Legend One");
	});

	test("closed on a failed read, another shape, open false or not seven", async () => {
		const answers = [
			new Error("Not found"),
			{ ...OPEN, open: false },
			{ ...OPEN, open: "true" },
			{ ...OPEN, legends: OPEN.legends.slice(0, 6) },
			{ ...OPEN, legends: [{ ...legend(1), status: "sleeping" }] },
			{ open: true },
			null,
		];
		const hunts = await Promise.all(
			answers.map((answer) => answering(answer).read())
		);
		expect(hunts).toEqual(answers.map(() => null));
	});
});

describe("/return-of-the-legends chapter I", () => {
	test("closed: the seven legends' posters", async () => {
		const pages = await Promise.all(
			[new Error("Not found"), { ...OPEN, open: false }].map(page)
		);
		for (const html of pages) {
			expect(chapterOne(html)).toContain("The seven legends");
			expect(chapterOne(html)).toContain("Up close");
			expect(html).not.toContain("Raise them all");
			expect(html).not.toContain("data-hunt");
			expect(html).not.toContain("Legend One");
			expect(html).not.toContain("Fight now");
		}
	});

	test("open: seven legend cards with their states", async () => {
		const html = await page(OPEN);
		expect(html).toContain("Seven legends are back. Knock them down.");
		expect(html).not.toContain("Raise them all");
		for (const word of WORDS) {
			expect(html).toContain(`Legend ${word}`);
		}
		// Beaten: raised, when, and who landed the last hit.
		expect(html).toContain("Banner raised");
		expect(html).toContain("15 Dec 2026, 09:30 UTC");
		expect(html).toContain("Final blow: Player Two");
		// Awake: the shared bar, the fight, the art and the board.
		expect(html).toContain('role="progressbar"');
		expect(html).toContain("1,234,567 / 2,000,000");
		expect(html).toContain("Fight now");
		expect(html).toContain('href="/servers"');
		expect(html).toContain('alt="Legend Two"');
		expect(html).toContain("Class not known yet");
		expect(html).toContain("Player One");
		// Asleep: when it wakes, class and weapons in plain words.
		expect(html).toContain("Wakes ");
		expect(html).toContain("18 Dec 2026, 12:00 UTC");
		expect(html).toContain("Soldier");
		expect(html).toContain("Rocket Launcher");
		expect(html).toContain("1 of 7 beaten. 1 awake now.");
		expect(html).toContain("Beat all seven and the crest flies.");
		// No TF2 item dressing on the cards (chapter I only: the "then and
		// now" chapter after it plays with item lines on purpose).
		expect(chapterOne(html)).toContain("Legend Seven");
		expect(chapterOne(html)).not.toMatch(ITEM_DRESSING);
	});

	test("all beaten: every legend is home", async () => {
		const html = await page({
			...OPEN,
			allBeaten: true,
			legends: OPEN.legends.map((l) => ({
				...l,
				beatenAt: "2026-12-30T12:00:00.000Z",
				health: 0,
				status: "beaten",
			})),
		});
		expect(html).toContain("Every legend is home.");
		expect(html).toContain("7 of 7 beaten.");
		expect(html).not.toContain("Fight now");
	});
});
