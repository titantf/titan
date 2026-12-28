// The show contract says when the shows are, and says it right.
import { expect, test } from "bun:test";

import { challengeLaw } from "../game/challenges-contracts/bot-tasks";
import { NEWYEAR_SHOW } from "./mode-modules";
import { NEW_YEAR_2027 } from "./new-year-pack";
import { SHOW_HOURS, withShowHours } from "./newyear-hours";
import { isNewYearShowTime } from "./newyear-show";

const HOUR_MS = 3_600_000;
/** What the game keeps of a task in its pack menu (menus_packs.sp). */
const GAME_TASK_BYTES = 191;

test("the hours in the text are the first and the last show that count", () => {
	const start = Date.UTC(2026, 11, 30);
	const shows = Array.from(
		{ length: 96 },
		(_, hour) => new Date(start + hour * HOUR_MS)
	).filter(isNewYearShowTime);
	const words = (at: Date | undefined) => {
		const [, day, month, , time] = at?.toUTCString().split(" ") ?? [];
		return `${Number(day)} ${month}, ${time?.slice(0, 5)} UTC`;
	};
	expect(SHOW_HOURS).toBe(
		`First show: ${words(shows[0])}. Last: ${words(shows.at(-1))}.`
	);
});

test("the show contract of the pack says them, the others stay", () => {
	for (const contract of NEW_YEAR_2027.challenges) {
		const { description } = challengeLaw(contract, contract.module);
		expect(description.includes(SHOW_HOURS)).toBe(
			contract.module === NEWYEAR_SHOW
		);
		expect(Buffer.byteLength(description)).toBeLessThanOrEqual(GAME_TASK_BYTES);
	}
});

test("a text with its own hours, and no text, stay as they are", () => {
	const own = "Be there at 16:00 UTC.";
	expect(withShowHours(own, NEWYEAR_SHOW)).toBe(own);
	expect(withShowHours("", NEWYEAR_SHOW)).toBe("");
});
