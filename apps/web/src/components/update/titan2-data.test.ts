import { describe, expect, test } from "bun:test";
import { GUILD_BASE_SEATS } from "@hype/contracts/guilds-rules";

import { secondsToLaunch } from "./launch-countdown";
import {
	CHANGES,
	CHAPTERS,
	NUMBERS,
	PROMISES,
	SEASONS,
	statusNow,
} from "./titan2-data";

const OFF = { auctions: false };
const ON = { auctions: true };

describe("statuses on the TITAN 2.0 page", () => {
	test("the auction house follows its flag", () => {
		const chapter = CHAPTERS.find((c) => c.id === "auction");
		const promise = PROMISES.find((p) => p.id === "auction");
		for (const part of [chapter, promise]) {
			if (!part) {
				throw new Error("the auction house is not on the page");
			}
			expect(statusNow(part, OFF)).toBe("later");
			expect(statusNow(part, ON)).toBe("live");
		}
	});

	test("a part without a flag keeps its own status", () => {
		expect(statusNow({ status: "partly" }, ON)).toBe("partly");
	});

	test("a promise and its chapter say the same", () => {
		for (const p of PROMISES) {
			const chapter = CHAPTERS.find((c) => c.id === p.chapter);
			expect([p.id, chapter?.status, chapter?.flag]).toEqual([
				p.id,
				p.status,
				p.flag,
			]);
		}
	});

	test("the full list has every line once", () => {
		const lines = CHANGES.flatMap((g) => g.items.map(([line]) => line));
		expect(new Set(lines).size).toBe(lines.length);
	});
});

describe("what the page says about guilds and birthdays", () => {
	const lines = CHANGES.flatMap((g) => g.items);

	test("a guild has the seats that every guild has today", () => {
		const seats = String(GUILD_BASE_SEATS);
		expect(NUMBERS.find(([, name]) => name === "Mercs")?.[0]).toBe(seats);
		expect(PROMISES.find((p) => p.id === "factions")?.line).toContain(seats);
		expect(lines.find(([l]) => l.startsWith("Factions"))?.[0]).toContain(
			`${seats} members`
		);
	});

	test("Titan's yearly birthday package is live", () => {
		expect(PROMISES.find((p) => p.id === "birthdays")?.status).toBe("live");
		const gift = lines.find(([l]) => l.startsWith("A birthday package"));
		expect(gift?.[1]).toBe("live");
	});
});

describe("the seasons on the page", () => {
	test("Season 1 is December 2026, Season 2 March 2027, then one a month", () => {
		const months = SEASONS.map((s) => `${s.number} ${s.startsAt.slice(0, 7)}`);
		expect(months.slice(0, 3)).toEqual(["1 2026-12", "2 2027-03", "3 2027-04"]);
		expect(months.at(-1)).toBe("11 2027-12");
	});

	test("the number of seasons is the number of crests on the page", () => {
		const row = NUMBERS.find(([, name]) => name === "Seasons");
		expect(row?.[0]).toBe(String(SEASONS.length));
	});
});

describe("the launch", () => {
	test("a minute before, at, and after 1 January 2027, 00:00 UTC", () => {
		expect(secondsToLaunch(Date.UTC(2026, 11, 31, 23, 59))).toBe(60);
		expect(secondsToLaunch(Date.UTC(2027, 0, 1))).toBe(0);
		expect(secondsToLaunch(Date.UTC(2027, 0, 1, 0, 1))).toBe(-60);
	});
});
