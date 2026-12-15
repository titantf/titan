/// <reference types="bun" />
// The advent calendar on the update page: shown while the season's calendar
// runs, with the real doors, today's line and the last door's Titan Plus;
// gone with no calendar, in the keepsake days after it and for a banned
// viewer.
import { describe, expect, test } from "bun:test";
import type { AdventDoor, AdventState } from "@hype/contracts/advent";

import {
	allSwitches,
	renderWithSwitches,
} from "@/lib/testing/render-with-switches";

import {
	adventLine,
	featuredAdvent,
	LegendsAdvent,
	LegendsAdventPill,
	plusMonthsText,
} from "./legends-advent";
import { LegendsPage } from "./legends-page";

const door = (day: number, state: AdventDoor["state"]): AdventDoor => ({
	date: `2026-12-${String(day).padStart(2, "0")}`,
	day,
	flavour: null,
	openedAt: null,
	reduced: false,
	reward: null,
	snowReady: false,
	state,
});

/** Door 12 is today's; doors before it opened, after it still to come. */
function season(
	over: Partial<NonNullable<AdventState["calendar"]>> = {},
	who: AdventState["viewer"] = null
): AdventState {
	return {
		calendar: {
			closesAt: "2027-01-01T00:00:00.000Z",
			doors: Array.from({ length: 25 }, (_, i) => {
				const day = i + 1;
				if (day < 12) {
					return door(day, who ? "opened" : "missed");
				}
				return door(day, day === 12 ? "today" : "future");
			}),
			firstDate: "2026-12-01",
			lastDate: "2026-12-25",
			lastDoorPlusMonths: 1,
			liveAt: "2026-12-01T00:00:00.000Z",
			nextDoorAt: "2026-12-13T00:00:00.000Z",
			phase: "open",
			snow: null,
			streakKeepsake: false,
			today: 12,
			todayDate: "2026-12-12",
			year: 2026,
			...over,
		},
		viewer: who,
	};
}

const viewer = (over: Partial<NonNullable<AdventState["viewer"]>> = {}) =>
	({
		banned: false,
		fullRewards: true,
		keepsake: null,
		opened: 11,
		playedTodaySeconds: 600,
		snowAllowance: 0,
		streak: { from: 1, intact: true },
		totalPlaySeconds: 36_000,
		...over,
	}) as NonNullable<AdventState["viewer"]>;

const open = (node: React.ReactNode) =>
	renderWithSwitches(node, allSwitches(true));

describe("featuredAdvent", () => {
	test("features the calendar while it is upcoming or open", () => {
		expect(featuredAdvent(season())).not.toBeNull();
		expect(featuredAdvent(season({ phase: "upcoming" }))).not.toBeNull();
	});

	test("hides with no calendar, in the keepsake days and for a banned viewer", () => {
		expect(featuredAdvent(null)).toBeNull();
		expect(featuredAdvent({ calendar: null, viewer: null })).toBeNull();
		expect(featuredAdvent(season({ phase: "keepsake" }))).toBeNull();
		expect(featuredAdvent(season({}, viewer({ banned: true })))).toBeNull();
	});
});

describe("words", () => {
	test("months of Titan+", () => {
		expect(plusMonthsText(1)).toBe("1 month");
		expect(plusMonthsText(12)).toBe("12 months");
	});

	test("today's line starts with a capital", () => {
		expect(adventLine(season())).toBe("Door 12 is today's. Sign in to open it");
	});
});

/** The title, with "One a day." on its orange tag. */
const ONE_A_DAY =
	/25 doors\.(<!-- -->)? <mark class="rotl-tag">One a day\.<\/mark>/;

describe("LegendsAdvent", () => {
	test("shows every door, the season's dates and the last door's Plus", () => {
		const html = open(<LegendsAdvent state={season()} />);
		expect(html).toContain('id="advent"');
		expect(html).toMatch(ONE_A_DAY);
		expect(html).toContain("1 to 25 December");
		expect(html).toContain(
			"The last door, on 25 December, also gives 1 month of Titan+."
		);
		expect(html.match(/class="rotl-advent-door /g)?.length).toBe(25);
		expect(html).toContain("Door 12, 12 December, today, sign in to open");
		expect(html).toContain('href="/advent"');
	});

	test("counts the viewer's opened doors", () => {
		const html = open(<LegendsAdvent state={season({}, viewer())} />);
		expect(html).toContain("You have opened 11 of 25.");
		expect(html).toContain("10 of 30 minutes played today for door 12");
	});

	test("says nothing about Titan+ when the last door has none", () => {
		const html = open(
			<LegendsAdvent state={season({ lastDoorPlusMonths: 0 })} />
		);
		expect(html).not.toContain("Titan+");
	});

	test("renders nothing outside the season", () => {
		expect(open(<LegendsAdvent state={null} />)).toBe("");
		expect(open(<LegendsAdvent state={season({ phase: "keepsake" })} />)).toBe(
			""
		);
	});
});

describe("the update page", () => {
	test("features the calendar in the hero and its own band", () => {
		const html = open(<LegendsPage advent={season()} festiveOpen={false} />);
		expect(html).toContain('class="rotl-advent-pill"');
		expect(html).toContain('id="advent"');
		expect(html).toContain('href="#advent"');
	});

	test("leaves both out with no calendar", () => {
		const html = open(<LegendsPage festiveOpen={false} />);
		expect(html).not.toContain("rotl-advent");
		expect(html).not.toContain('href="#advent"');
	});

	test("the hero pill points at the calendar", () => {
		const html = open(<LegendsAdventPill state={season()} />);
		expect(html).toContain("Advent calendar:");
		expect(html).toContain('href="/advent"');
	});
});
