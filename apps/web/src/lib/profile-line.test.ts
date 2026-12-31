import { describe, expect, test } from "bun:test";

import {
	createProfileLine,
	PROFILE_BURST,
	PROFILE_MAX_WAIT_MS,
	PROFILES_PER_SECOND,
	type ProfileVisit,
} from "./profile-line";

const CHROME =
	"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/158.0.0.0 Safari/537.36";

const visit = (over: Partial<ProfileVisit> = {}): ProfileVisit => ({
	agent: CHROME,
	pathname: "/u/76561190000000001",
	signedIn: false,
	...over,
});

function setup() {
	const time = { now: 1_800_000_000_000 };
	const lines: string[] = [];
	const line = createProfileLine(
		(text) => lines.push(text),
		() => time.now
	);
	/** The waits of `count` profiles opened at this moment. */
	const open = (count: number, over: Partial<ProfileVisit> = {}) =>
		Array.from({ length: count }, () => line.waitOf(visit(over)));
	return { lines, open, time };
}

describe("signed-out profile pages take turns", () => {
	test("a few at once open at once", () => {
		const { open } = setup();
		expect(open(PROFILE_BURST)).toEqual(new Array(PROFILE_BURST).fill(0));
	});

	test("a wave is spread out, and nobody waits longer than the limit", () => {
		const { lines, open } = setup();
		const waits = open(60);
		const opened = (from: number, to: number) =>
			waits.filter((ms) => ms > from && ms <= to).length;
		expect(opened(0, 1000)).toBe(PROFILES_PER_SECOND);
		expect(opened(1000, 2000)).toBe(PROFILES_PER_SECOND);
		expect(Math.max(...waits)).toBe(PROFILE_MAX_WAIT_MS);
		expect(lines).toEqual(["[crawl] profile waves, pages that waited: 1"]);
	});

	test("a normal pace never waits, and the line is empty after a wave", () => {
		const { open, time } = setup();
		open(60);
		time.now += PROFILE_MAX_WAIT_MS + 2000;
		expect(open(5)).toEqual([0, 0, 0, 0, 0]);
		for (let page = 0; page < 60; page += 1) {
			time.now += 1000 / PROFILES_PER_SECOND + 1;
			expect(open(1)).toEqual([0]);
		}
	});

	test("players, other pages, link previews and named crawlers never wait", () => {
		const { open } = setup();
		open(60);
		expect(open(1, { signedIn: true })).toEqual([0]);
		expect(open(1, { pathname: "/shop" })).toEqual([0]);
		expect(open(1, { agent: "Discordbot/2.0" })).toEqual([0]);
		expect(open(1, { agent: "Googlebot/2.1" })).toEqual([0]);
	});
});
