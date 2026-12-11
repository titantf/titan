/// <reference types="bun" />
// What `GET /api/advent` answers over the life of a calendar, at the service
// with a fixed clock: before it is live, on a day in the middle, after the
// 25th (the keepsake wall) and once the wall has come down.
import { describe, expect, test } from "bun:test";

import { BanModel } from "@hype/db";

import { setupTestDb } from "../commerce/test-helpers";
import { openDoor } from "./open";
import { getAdventState } from "./state";
import { makeCalendar, makePlayer, setPlayed } from "./testing";

setupTestDb("advent-state");

const at = (iso: string) => new Date(iso);
const HALF_HOUR = 30 * 60;
const december = (day: number) => `2026-12-${String(day).padStart(2, "0")}`;

const calendar = (liveAt = "2026-12-01T00:00:00.000Z") =>
	makeCalendar({
		firstDate: "2026-12-01",
		liveAt: at(liveAt),
		rewards: { 13: [{ amount: 77, kind: "gems" }] },
	});

async function playAndOpen(
	player: Awaited<ReturnType<typeof makePlayer>>,
	days: number[]
) {
	for (const day of days) {
		// biome-ignore lint/performance/noAwaitInLoops: one door a day, in order
		await setPlayed(player.steamId, december(day), HALF_HOUR);
		await openDoor(player, day, at(`${december(day)}T12:00:00.000Z`));
	}
}

describe("the calendar over time", () => {
	test("before it is live: every door is still to come and nothing is shown", async () => {
		await calendar("2026-12-01T00:00:00.000Z");
		const state = await getAdventState(null, at("2026-11-28T10:00:00Z"));
		expect(state.calendar).toMatchObject({
			nextDoorAt: "2026-12-01T00:00:00.000Z",
			phase: "upcoming",
			snow: null,
			today: null,
		});
		expect(state.calendar?.doors.every((d) => d.state === "future")).toBe(true);
		expect(JSON.stringify(state)).not.toContain('"kind"');
	});

	test("a day in the middle: opened, missed, today, ready and to come", async () => {
		await calendar();
		const player = await makePlayer();
		await playAndOpen(player, [9, 11]);
		const noon = at("2026-12-12T12:00:00Z");
		const before = await getAdventState(player, noon);
		const states = (s: typeof before) =>
			Object.fromEntries(s.calendar?.doors.map((d) => [d.day, d.state]) ?? []);
		expect(states(before)).toMatchObject({
			8: "missed",
			9: "opened",
			10: "missed",
			11: "opened",
			12: "today",
			13: "future",
			25: "future",
		});
		expect(before.calendar?.today).toBe(12);
		expect(before.calendar?.nextDoorAt).toBe("2026-12-13T00:00:00.000Z");
		expect(before.viewer).toMatchObject({
			opened: 2,
			playedTodaySeconds: 0,
			// Door 10 was missed after the first opened door.
			streak: { from: 9, intact: false },
		});
		await setPlayed(player.steamId, december(12), HALF_HOUR);
		const after = await getAdventState(player, noon);
		expect(states(after)[12]).toBe("ready");
		// Door 13 holds gems; nothing of it is in the answer.
		expect(JSON.stringify(after)).not.toContain("gems");
	});

	test("a banned viewer sees the calendar but no door is ready", async () => {
		await calendar();
		const player = await makePlayer();
		await setPlayed(player.steamId, december(12), HALF_HOUR);
		await BanModel.create({
			permanent: true,
			reason: "test",
			steamId: player.steamId,
		});
		const state = await getAdventState(player, at("2026-12-12T12:00:00Z"));
		expect(state.viewer?.banned).toBe(true);
		expect(state.calendar?.doors[11]?.state).toBe("today");
	});

	test("after the 25th: a keepsake wall of what each door gave, nothing to open", async () => {
		await calendar();
		const player = await makePlayer();
		await playAndOpen(player, [24, 25]);
		await setPlayed(player.steamId, december(30), 3 * 3600);
		const now = at("2026-12-30T09:00:00Z");
		const state = await getAdventState(player, now);
		expect(state.calendar).toMatchObject({
			nextDoorAt: null,
			phase: "keepsake",
			today: null,
		});
		const doors = state.calendar?.doors ?? [];
		expect(doors[23]).toMatchObject({
			flavour: "Flavour of door 24",
			reward: [{ amount: 1000, kind: "credits" }],
			state: "opened",
		});
		expect(doors[24]?.state).toBe("opened");
		expect(doors.slice(0, 23).every((d) => d.state === "missed")).toBe(true);
		expect(doors.slice(0, 23).every((d) => d.reward === null)).toBe(true);
		expect(state.viewer?.streak).toEqual({ from: 24, intact: true });
		await expect(openDoor(player, 12, now)).rejects.toMatchObject({
			code: "ADVENT_OVER",
		});
		// The wall is up through 15 January and gone on the 16th.
		const lastDay = await getAdventState(player, at("2027-01-15T23:59:59Z"));
		expect(lastDay.calendar?.phase).toBe("keepsake");
		expect(await getAdventState(player, at("2027-01-16T00:00:00Z"))).toEqual({
			calendar: null,
			viewer: null,
		});
	});
});
