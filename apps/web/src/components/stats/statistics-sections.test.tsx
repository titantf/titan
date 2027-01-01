/// <reference types="bun" />
// The statistics dashboard's series and server sections: real rows render,
// a source with nothing recorded shows a plain empty state.
//   cd apps/web && bun test src/components/stats/statistics-sections.test.tsx
import { describe, expect, test } from "bun:test";
import type {
	RangeSeries,
	ServerSessionRow,
	StatisticsData,
} from "@hype/contracts/stats";
import { SearchParamsContext } from "next/dist/shared/lib/hooks-client-context.shared-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import {
	defaultRange,
	hasPlayerCounts,
	hasPoints,
	hasServerSessions,
	rangeNames,
	seriesKeys,
} from "./series-data";
import { RangePanels } from "./series-panels";
import { ServerSessions } from "./server-sessions";

/** The shape the live snapshot sends while no game session was recorded. */
const NO_SESSIONS: RangeSeries = {
	"1M": { byHour: [], byWeekday: [] },
	"1w": { byDay: [], byHour: [] },
	"24h": { byHour: [] },
	all: { byHour: [], byWeekday: [] },
};

const point = (key: string, values: Record<string, number>) => ({
	key,
	label: key,
	values,
});

const SOME_SESSIONS: RangeSeries = {
	...NO_SESSIONS,
	all: {
		byHour: [point("20:00", { sessions: 4 })],
		byWeekday: [point("1", { playtimeHours: 2.5, sessions: 4 })],
	},
};

const EMPTY = { description: "Shown once players join.", title: "Nothing yet" };

const NO_SERVERS: StatisticsData["servers"] = { all: [], month: [], table: [] };

const window = { avgSeconds: 600, seconds: 1200, sessions: 2 };
const SERVER_ROW: ServerSessionRow = {
	country: "SG",
	gamemode: "pl",
	ip: "1.2.3.4:27015",
	live: true,
	name: "Titan #1",
	windows: {
		"1M": window,
		"1w": window,
		"1y": window,
		"24h": window,
		all: window,
	},
};

describe("series data", () => {
	test("ranges go from short to long and skip unknown keys", () => {
		expect(
			rangeNames({ ...NO_SESSIONS, "1y": {}, "3M": {}, "6M": {}, weird: {} })
		).toEqual(["24h", "1w", "1M", "3M", "6M", "1y", "all"]);
	});

	test("the last month is open at first, without it the shortest range", () => {
		expect(defaultRange(["24h", "1w", "1M", "all"])).toBe("1M");
		expect(defaultRange(["1w", "all"])).toBe("1w");
		expect(defaultRange([])).toBe("24h");
	});

	test("a series has points once any bucket of any range has one", () => {
		expect(hasPoints(NO_SESSIONS)).toBe(false);
		expect(hasPoints({})).toBe(false);
		expect(hasPoints(SOME_SESSIONS)).toBe(true);
	});

	test("value keys are listed in first-seen order", () => {
		expect(
			seriesKeys([
				point("a", { sessions: 1 }),
				point("b", { playtimeHours: 1, sessions: 2 }),
			])
		).toEqual(["sessions", "playtimeHours"]);
	});

	test("players come before bots, so their bars are the solid ones", () => {
		expect(seriesKeys([point("a", { bots: 3, players: 5 })])).toEqual([
			"players",
			"bots",
		]);
	});

	test("server sessions and player counts report whether anything is recorded", () => {
		expect(hasServerSessions(NO_SERVERS)).toBe(false);
		expect(hasServerSessions({ ...NO_SERVERS, table: [SERVER_ROW] })).toBe(
			true
		);
		const noCounts = { daily: [], last24h: [], windows: NO_SESSIONS };
		expect(hasPlayerCounts(noCounts)).toBe(false);
		expect(
			hasPlayerCounts({
				...noCounts,
				daily: [point("2026-12-07", { bots: 0, players: 0 })],
			})
		).toBe(true);
	});
});

const drawPanels = (ranges: RangeSeries, query = "") =>
	renderToStaticMarkup(
		<SearchParamsContext.Provider value={new URLSearchParams(query)}>
			<RangePanels empty={EMPTY} ranges={ranges} />
		</SearchParamsContext.Provider>
	);

describe("RangePanels", () => {
	test("nothing recorded shows the empty state, not empty charts", () => {
		const html = drawPanels(NO_SESSIONS);
		expect(html).toContain("Nothing yet");
		expect(html).toContain("Shown once players join.");
		expect(html).not.toContain("Last month");
	});

	test("recorded points render the range picker and one chart per bucket", () => {
		const html = drawPanels(SOME_SESSIONS);
		expect(html).not.toContain("Nothing yet");
		expect(html).toContain("All time");
		expect(html).toContain("Last month, by hour");
		expect(html).toContain("Last month, by day of the week");
	});

	test("the range of the address is open, an unknown one is the last month", () => {
		expect(drawPanels(SOME_SESSIONS, "range=all")).toContain(
			"All time, by hour"
		);
		expect(drawPanels(SOME_SESSIONS, "range=never")).toContain(
			"Last month, by hour"
		);
	});
});

describe("ServerSessions", () => {
	test("no sessions shows the empty state", () => {
		const html = renderToStaticMarkup(<ServerSessions s={NO_SERVERS} />);
		expect(html).toContain("No server sessions recorded yet");
	});

	test("session rows render per server", () => {
		const html = renderToStaticMarkup(
			<ServerSessions
				s={{
					all: [
						{
							ip: SERVER_ROW.ip,
							playtimeHours: 3,
							server: "Titan #1",
							sessions: 7,
						},
					],
					month: [],
					table: [SERVER_ROW],
				}}
			/>
		);
		expect(html).toContain("Titan #1");
		expect(html).toContain("1.2.3.4:27015");
		// The numbers that do not fit a phone are in the sort menu.
		expect(html).toContain("max-w-0");
		// Two tables, two counts: the name of each says which (#6471).
		expect(html).toContain("Finished sessions per server");
		expect(html).toContain("Joins and playtime, all time");
		expect(html).not.toContain("No server sessions recorded yet");
	});
});
