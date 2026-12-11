/// <reference types="bun" />
// Every web surface that lists flair, by the one listing rule
// (@hype/contracts/flair-listing): while no contract of its season is
// enabled (no progress entry, a failed read, or `open` false) an unowned
// season item is not listed and no festive word shows; while one is enabled
// the item is back with the player's progress; an owned one is listed in both
// states. Surfaces: the Loadout's item picker (FlairChoices), the Flair
// settings view, the season reward cards and the legends dressing room.
import { describe, expect, test } from "bun:test";
import type { FlairSeasonProgress } from "@hype/contracts/flair";
import { FLAIR, findFlairItem } from "@hype/contracts/flair-catalog";

import { surprisePool } from "@/components/legends/scenes/loadout-scene";
import { SeasonRewardsView } from "@/components/progression/season-reward";
import { renderWithSwitches } from "@/lib/testing/render-with-switches";

import { lockedReason, seasonProgressMap } from "./flair-preview";
import { FlairSettingsView } from "./flair-settings";
import { FlairChoices } from "./look-picker";

const SANTA = "hat-santa-2026";
const SANTA_NAME = "Santa Hat 2026";
const FESTIVE = /festive|santa hat/iu;
const STALE_CLOSED_LINE = /not on offer/iu;
const OWNER = "76561198000000001";
const HOUR = 60 * 60 * 1000;
const SOME_OWNED = new Set(["hat-party"]);
const noop = () => undefined;

/** Progress entries as GET /api/flair/mine answers them. */
const entry = (open: boolean, done = 2): FlairSeasonProgress => ({
	done,
	itemId: SANTA,
	need: 5,
	open,
});

/** Every closed answer: no read yet or a failed one, none, open false. */
const CLOSED: readonly (FlairSeasonProgress[] | undefined)[] = [
	undefined,
	[],
	[entry(false)],
];

const picker = (
	progress: FlairSeasonProgress[] | undefined,
	owned: ReadonlySet<string> = SOME_OWNED
) =>
	renderWithSwitches(
		<FlairChoices
			equipped={{}}
			kind="hat"
			onLocked={noop}
			onPick={noop}
			onTry={noop}
			owned={owned}
			owner={OWNER}
			pending={false}
			progress={seasonProgressMap(progress)}
		/>,
		null
	);

const settings = (
	progress: FlairSeasonProgress[] | undefined,
	owned: ReadonlySet<string> = SOME_OWNED
) =>
	renderWithSwitches(
		<FlairSettingsView
			equipped={{}}
			onEquip={noop}
			onShowOthers={noop}
			owned={owned}
			seasonProgress={progress}
			self={{ avatar: "", name: "Kettle Drum", steamId: OWNER }}
			showOthers
		/>,
		null
	);

const rewards = (
	progress: FlairSeasonProgress[] | undefined,
	owned: readonly string[] = []
) =>
	renderWithSwitches(
		<SeasonRewardsView
			mine={{ owned: [...owned], seasonProgress: progress ?? [] }}
			steamId={OWNER}
		/>,
		null
	);

describe("the Loadout's item picker", () => {
	test("closed: no unowned season item, no festive word, the rest listed", () => {
		for (const progress of CLOSED) {
			const html = picker(progress);
			expect(html).not.toMatch(FESTIVE);
			expect(html).toContain("Party hat");
			expect(html).toContain("Little crown");
		}
	});

	test("open: the season item is listed with its progress", () => {
		const html = picker([entry(true)]);
		expect(html).toContain(SANTA_NAME);
		expect(html).toContain("2 of 5 contracts");
		expect(html).not.toMatch(STALE_CLOSED_LINE);
	});

	test("owned: listed and wearable, closed and open", () => {
		const owned = new Set([SANTA]);
		for (const progress of [...CLOSED, [entry(true, 5)]]) {
			const html = picker(progress, owned);
			expect(html).toContain(SANTA_NAME);
			expect(html).toContain(`aria-label="${SANTA_NAME}"`);
			expect(html).not.toContain("of 5 contracts");
		}
	});

	test("the locked tile's sentence while open: the goal and the count", () => {
		const santa = findFlairItem(SANTA);
		expect(santa).toBeDefined();
		if (santa) {
			const reason = lockedReason(santa, entry(true));
			expect(reason).toBe(
				"Santa Hat 2026 is the Christmas 2026 season reward: complete 5 festive contracts during the season and it is yours to keep. You have completed 2 of 5."
			);
			expect(reason).not.toMatch(STALE_CLOSED_LINE);
		}
	});
});

describe("the Flair settings view", () => {
	test("closed: no unowned season item, no festive word", () => {
		for (const progress of CLOSED) {
			const html = settings(progress);
			expect(html).not.toMatch(FESTIVE);
			expect(html).toContain("Little crown");
		}
	});

	test("open: listed with its progress and the goal", () => {
		const html = settings([entry(true)]);
		expect(html).toContain(SANTA_NAME);
		expect(html).toContain("2 of 5 contracts");
		expect(html).toContain("You have completed 2 of 5.");
		expect(html).not.toMatch(STALE_CLOSED_LINE);
	});

	test("owned: listed closed and open", () => {
		const owned = new Set([SANTA]);
		for (const progress of [...CLOSED, [entry(true, 5)]]) {
			const html = settings(progress, owned);
			expect(html).toContain(SANTA_NAME);
			expect(html).not.toContain(`${SANTA_NAME}, locked.`);
		}
	});
});

describe("the season reward cards", () => {
	test("closed: nothing at all", () => {
		for (const progress of CLOSED) {
			expect(rewards(progress)).toBe("");
		}
	});

	test("open: the reward, the goal and the count", () => {
		const html = rewards([entry(true)]);
		expect(html).toContain(`Christmas 2026 reward: ${SANTA_NAME}`);
		expect(html).toContain(
			"Complete 5 festive contracts by 15 January to earn it."
		);
		expect(html).toContain("2 of 5");
		expect(html).not.toMatch(STALE_CLOSED_LINE);
	});

	test("owned: the earned card while closed and while open", () => {
		for (const progress of [[entry(false, 5)], [entry(true, 5)]]) {
			const html = rewards(progress, [SANTA]);
			expect(html).toContain("Earned. It is yours to keep.");
		}
	});
});

describe("the legends dressing room", () => {
	test("Surprise me never picks a season item or a birthday hat still to come", () => {
		// The birthday year turns first in UTC+14 (flairListed).
		const latestYear = new Date(Date.now() + 14 * HOUR).getUTCFullYear();
		for (const kind of ["hat", "frame", "backdrop"] as const) {
			const pool = surprisePool(kind, undefined);
			expect(pool.length).toBeGreaterThan(0);
			expect(pool.some((i) => i.season !== undefined)).toBe(false);
			expect(pool.some((i) => (i.birthday ?? 0) > latestYear)).toBe(false);
		}
		expect(surprisePool("hat", undefined).map((i) => i.id)).not.toContain(
			SANTA
		);
		expect(FLAIR.some((i) => i.id === SANTA)).toBe(true);
	});
});
