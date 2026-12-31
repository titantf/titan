/// <reference types="bun" />
import { describe, expect, test } from "bun:test";

import {
	CRASH_TOP,
	crashMultiplierAt,
	crashTimeOf,
} from "@hype/contracts/crash-rules";

import {
	boardingAt,
	CRASH_RATE,
	flightOf,
	parseMultiplier,
	readBet,
} from "./crash-state";

describe("parseMultiplier", () => {
	test("reads whole and broken numbers", () => {
		expect(parseMultiplier("2")).toBe(200);
		expect(parseMultiplier("2.5")).toBe(250);
		expect(parseMultiplier(" 2,05x ")).toBe(205);
		expect(parseMultiplier("1.01")).toBe(101);
		expect(parseMultiplier("100")).toBe(10_000);
	});

	test("refuses what the server would refuse", () => {
		for (const text of ["", "1", "1.00", "100.01", "2.555", "-2", "2e1", "x"]) {
			expect(parseMultiplier(text)).toBeNull();
		}
	});
});

describe("readBet", () => {
	const form = {
		autoText: "",
		balance: 1000,
		coinsText: "10",
		table: "scrap" as const,
	};

	test("no automatic cash-out when its field is empty", () => {
		expect(readBet(form)).toEqual({ auto: null, coins: 10, error: null });
		expect(readBet({ ...form, autoText: "3.5" })).toEqual({
			auto: 350,
			coins: 10,
			error: null,
		});
	});

	test("a bet over the limit or the balance has a reason", () => {
		expect(readBet({ ...form, coinsText: "51" }).error).toContain("50");
		expect(readBet({ ...form, coinsText: "0" }).error).toContain("1");
		expect(readBet({ ...form, balance: 9 }).error).toContain("enough");
		// The balance is not known yet: the server decides.
		expect(readBet({ ...form, balance: null }).error).toBeNull();
	});

	test("text that is no number is refused", () => {
		expect(readBet({ ...form, coinsText: "" }).error).not.toBeNull();
		expect(readBet({ ...form, coinsText: "1.5" }).error).not.toBeNull();
		expect(readBet({ ...form, autoText: "fast" }).error).toContain("1.01x");
	});
});

describe("flightOf", () => {
	const seat = {
		auto: null,
		cashout: null,
		coins: 10,
		crash: null,
		id: "seat",
		number: 8,
		payout: 0,
		settledAt: null,
		status: "open" as const,
		table: "scrap" as const,
	};
	const player = (id: string, cashout: number | null) => ({
		cashout,
		coins: 10,
		user: { avatar: "", id, name: id, nameColor: "", steamId: "" },
	});
	const view = {
		last: [
			{ crash: 231, number: 7 },
			{ crash: 100, number: 6 },
		],
		mine: null,
		mineLast: null,
		round: {
			coins: 0,
			hash: "",
			number: 8,
			players: [],
			publicSeed: "",
			startsAt: null,
		},
	} satisfies Parameters<typeof flightOf>[0]["view"];
	const calm = { boarding: false, flying: false, ms: 0 };
	const running = { boarding: true, flying: true, ms: 9500 };

	test("before the next takeoff the last crash stays", () => {
		expect(flightOf({ ...calm, view })).toEqual({
			cashed: null,
			others: [],
			phase: "crashed",
			round: 7,
			seconds: crashTimeOf(231) / 1000,
			shown: 231,
			target: null,
		});
	});

	test("the viewer's cash-out counts only for the round on the stage", () => {
		const mineLast = { ...seat, cashout: 180, number: 7 };
		expect(flightOf({ ...calm, view: { ...view, mineLast } }).cashed).toBe(180);
		const older = { ...mineLast, number: 6 };
		expect(
			flightOf({ ...calm, view: { ...view, mineLast: older } }).cashed
		).toBeNull();
	});

	test("a new plane waits at 1.00x, also before the first crash", () => {
		const parked = { phase: "parked", round: 8, seconds: 0, shown: 100 };
		expect(flightOf({ ...calm, boarding: true, view })).toMatchObject(parked);
		expect(flightOf({ ...calm, view: { ...view, last: [] } })).toMatchObject(
			parked
		);
		const mine = { ...seat, auto: 300 };
		expect(
			flightOf({ ...calm, boarding: true, view: { ...view, mine } }).target
		).toBe(300);
	});

	test("a running round is drawn from the server's clock alone", () => {
		expect(flightOf({ ...running, view })).toEqual({
			cashed: null,
			others: [],
			phase: "flying",
			round: 8,
			seconds: 9.5,
			shown: crashMultiplierAt(9500),
			target: null,
		});
	});

	test("the automatic cash-out is ahead until the server says it is paid", () => {
		const mine = { ...seat, auto: 150 };
		expect(flightOf({ ...running, view: { ...view, mine } })).toMatchObject({
			cashed: null,
			target: 150,
		});
		const paid = { ...mine, cashout: 150 };
		expect(
			flightOf({ ...running, view: { ...view, mine: paid } })
		).toMatchObject({ cashed: 150, target: null });
	});

	test("the plane is never behind the viewer's own cash-out", () => {
		const mine = { ...seat, cashout: 200 };
		const flight = flightOf({ ...running, ms: 100, view: { ...view, mine } });
		expect(flight.seconds).toBe(crashTimeOf(200) / 1000);
	});

	test("other players get one dot a number, without the viewer's", () => {
		const players = [
			player("a", 120),
			player("b", null),
			player("c", 120),
			player("d", 200),
			player("e", 131),
		];
		const mine = { ...seat, cashout: 200 };
		const round = { ...view.round, players };
		expect(
			flightOf({ ...running, view: { ...view, mine, round } }).others
		).toEqual([120, 131]);
		const many = Array.from({ length: 50 }, (_, n) => player(`${n}`, 101 + n));
		expect(
			flightOf({
				...running,
				view: { ...view, round: { ...round, players: many } },
			}).others
		).toHaveLength(12);
	});

	test("standing still it moves once a second, the number stays exact", () => {
		expect(flightOf({ ...running, still: true, view })).toMatchObject({
			seconds: 9,
			shown: crashMultiplierAt(9500),
		});
	});

	test("the flight ends at 100x, also when the answer is late", () => {
		expect(flightOf({ ...running, ms: 90_000, view })).toMatchObject({
			seconds: crashTimeOf(CRASH_TOP) / 1000,
			shown: CRASH_TOP,
		});
	});
});

test("the drawing climbs as fast as the rules say", () => {
	for (const ms of [1000, 9000, 30_000, 59_000]) {
		const drawn = Math.exp((CRASH_RATE * ms) / 1000) * 100;
		expect(Math.abs(drawn - crashMultiplierAt(ms))).toBeLessThan(1.5);
	}
});

test("boarding starts five seconds before the takeoff", () => {
	expect(boardingAt(null)).toBeNull();
	expect(boardingAt("2026-12-31T12:00:05.000Z")).toBe(
		"2026-12-31T12:00:00.000Z"
	);
});
