/// <reference types="bun" />
// The /legends page while the season's API offers no festive contract (the
// read fails, as on a branch without the Christmas season, or answers open
// false): no word about festive contracts or Santa Hat 2026, the snow stays.
// While it answers open true, they are all back. The read is passed in
// (festiveOpenFrom), so no module is mocked.
import { describe, expect, test } from "bun:test";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import { FESTIVE_CONTRACTS_PATH, festiveOpenFrom } from "./festive-gate";
import { LegendsPage } from "./legends-page";

const FESTIVE = /festive|santa hat/iu;
/** The snow button: its label follows reduced motion. */
const SNOW_BUTTON = /Make it stop|Let it snow/u;

/** The season read answering `answer` (an Error makes it fail). */
const answering = (answer: unknown) => {
	const reads: string[] = [];
	const read = () =>
		festiveOpenFrom((path) => {
			reads.push(path);
			return answer instanceof Error
				? Promise.reject(answer)
				: Promise.resolve(answer);
		});
	return { read, reads };
};

/** The page as the route renders it, with the gate the read answered. */
const page = async (answer: unknown) =>
	renderWithSwitches(
		<LegendsPage festiveOpen={await answering(answer).read()} />,
		allSwitches(true)
	);

const OPEN = { daily: [], open: true, santaHat: null, weekly: [] };

describe("festiveOpenFrom", () => {
	test("reads the season's contracts", async () => {
		const { read, reads } = answering(OPEN);
		expect(await read()).toBe(true);
		expect(reads).toEqual([FESTIVE_CONTRACTS_PATH]);
		expect(FESTIVE_CONTRACTS_PATH).toBe("/api/christmas/contracts");
	});

	test("closed unless the answer says open true", async () => {
		const answers = [
			new Error("Not found"),
			{ ...OPEN, open: false },
			{ ...OPEN, open: "true" },
			{ daily: [] },
			null,
		];
		const open = await Promise.all(
			answers.map((answer) => answering(answer).read())
		);
		expect(open).toEqual(answers.map(() => false));
	});
});

describe("/legends", () => {
	test("closed: no festive contract and no Santa Hat 2026, snow stays", async () => {
		const pages = await Promise.all(
			[new Error("Not found"), { ...OPEN, open: false }].map(page)
		);
		for (const html of pages) {
			expect(html).not.toMatch(FESTIVE);
			expect(html).not.toContain("One hat. No shortcuts.");
			expect(html).toContain("Snow is falling now.");
			expect(html).toContain(
				"Snow falls on titan from 1 December to 15 January."
			);
			expect(html).toContain("Snow settings");
			expect(html).toMatch(SNOW_BUTTON);
		}
	});

	test("open: the contracts, the hat and its note are back", async () => {
		const html = await page(OPEN);
		expect(html).toContain("Finish five different festive contracts");
		expect(html).toContain("Santa Hat 2026 for five different ones");
		expect(html).toContain("Five festive contracts. One hat. No shortcuts.");
		expect(html).toContain('aria-label="Festive contract 5"');
		expect(html).toContain("The plaque says: Earned, never sold.");
		expect(html).toContain(
			"Added Santa Hat 2026, the Christmas 2026 season reward"
		);
	});
});
