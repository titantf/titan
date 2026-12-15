/// <reference types="bun" />
// The snowed-in rule (one door per day played, oldest first, shut after 7
// days), the streak keepsake (once), the reminder before the last door and
// the default calendar, at the service with a fixed clock.
import { describe, expect, test } from "bun:test";

import {
	AdventCalendarModel,
	AdventClaimModel,
	FlairUnlockModel,
	mongoose,
	NotificationModel,
	StoreItemModel,
} from "@hype/db";

import { race, setupTestDb } from "../commerce/test-helpers";
import { ensureDefaultCalendar } from "./calendar";
import { openDoor } from "./open";
import { sendLastDoorReminder } from "./reminder";
import type { PartLike } from "./rules";
import { type AdventViewerRef, getAdventState } from "./state";
import { holdings, makeCalendar, makePlayer, setPlayed } from "./testing";

setupTestDb("advent-snow");

const at = (iso: string) => new Date(iso);
const HALF_HOUR = 30 * 60;
const december = (day: number) => `2026-12-${String(day).padStart(2, "0")}`;
const noon = (day: number) => at(`${december(day)}T12:00:00.000Z`);

/** Went live on 4 December 14:20 UTC: doors 1 to 3 are snowed in. */
const lateCalendar = () =>
	makeCalendar({
		firstDate: "2026-12-01",
		liveAt: at("2026-12-04T14:20:00.000Z"),
	});

const playOn = async (player: AdventViewerRef, days: number[]) => {
	for (const day of days) {
		// biome-ignore lint/performance/noAwaitInLoops: a few seed rows
		await setPlayed(player.steamId, december(day), HALF_HOUR);
	}
};

describe("snowed-in doors", () => {
	test("one per day played, oldest first, next to today's door", async () => {
		await lateCalendar();
		const player = await makePlayer();
		await playOn(player, [4]);
		const evening = at("2026-12-04T20:00:00Z");
		await expect(openDoor(player, 2, evening)).rejects.toMatchObject({
			code: "ADVENT_SNOW_ORDER",
			details: { next: 1 },
			status: 409,
		});
		const dug = await openDoor(player, 1, evening);
		expect(dug).toMatchObject({
			alreadyOpened: false,
			claim: { day: 1, kind: "snowed" },
		});
		// The played day is spent: door 2 has to wait for another one.
		await expect(openDoor(player, 2, evening)).rejects.toMatchObject({
			code: "ADVENT_SNOW_NEED_PLAY",
			status: 409,
		});
		// Today's own door is separate from the snow.
		expect((await openDoor(player, 4, evening)).claim.kind).toBe("door");
		// The next day without play: still shut. With play: door 2.
		await expect(openDoor(player, 2, noon(5))).rejects.toMatchObject({
			code: "ADVENT_SNOW_NEED_PLAY",
		});
		await playOn(player, [5]);
		expect((await openDoor(player, 2, noon(5))).claim.day).toBe(2);
		const held = await holdings(player);
		expect(held.claims).toHaveLength(3);
		expect(held.balances.credits).toBe(3000);
		expect(held.ledgerSums.credits).toBe(3000);
	});

	test("played days add up and can be spent later inside the 7 days", async () => {
		await lateCalendar();
		const player = await makePlayer();
		await playOn(player, [4, 5, 6]);
		for (const day of [1, 2, 3]) {
			// biome-ignore lint/performance/noAwaitInLoops: opened in order
			const out = await openDoor(player, day, noon(7));
			expect(out.claim.kind).toBe("snowed");
		}
		expect((await holdings(player)).balances.credits).toBe(3000);
	});

	test("a player who has not played 30 minutes on any of the days digs out nothing", async () => {
		await lateCalendar();
		const player = await makePlayer();
		await setPlayed(player.steamId, december(4), HALF_HOUR - 1);
		await setPlayed(player.steamId, december(3), 6 * 3600);
		await expect(openDoor(player, 1, noon(5))).rejects.toMatchObject({
			code: "ADVENT_SNOW_NEED_PLAY",
		});
		expect((await holdings(player)).claims).toHaveLength(0);
	});

	test("they shut after 7 days: the 10th is the last day", async () => {
		await lateCalendar();
		const [inTime, tooLate] = await Promise.all([makePlayer(), makePlayer()]);
		await playOn(inTime, [10]);
		await playOn(tooLate, [4, 5, 6, 7, 8, 9, 10, 11]);
		expect(
			(await openDoor(inTime, 1, at("2026-12-10T23:59:59.999Z"))).claim.kind
		).toBe("snowed");
		await expect(
			openDoor(tooLate, 1, at("2026-12-11T00:00:00.000Z"))
		).rejects.toMatchObject({ code: "ADVENT_DOOR_MISSED", status: 409 });
	});

	test("three digs at once spend one played day once", async () => {
		await lateCalendar();
		const player = await makePlayer();
		await playOn(player, [4]);
		const evening = at("2026-12-04T20:00:00Z");
		await race(3, (i) => openDoor(player, i + 1, evening));
		await race(3, () => openDoor(player, 2, evening));
		const held = await holdings(player);
		expect(held.claims.map((c) => c.day)).toEqual([1]);
		expect(held.balances.credits).toBe(1000);
		expect(held.ledger).toHaveLength(1);
	});
});

describe("streak keepsake", () => {
	const keepsake: PartLike[] = [
		{ amount: 2000, kind: "credits" },
		{ flairId: "frame-laurel", kind: "flair" },
	];
	const streakCalendar = (streakReward: PartLike[] = keepsake) =>
		makeCalendar({
			firstDate: "2026-12-01",
			liveAt: at("2026-12-01T00:00:00.000Z"),
			streakReward,
		});
	const openAll = async (player: AdventViewerRef, days: number[]) => {
		await playOn(player, days);
		let last: Awaited<ReturnType<typeof openDoor>> | null = null;
		for (const day of days) {
			// biome-ignore lint/performance/noAwaitInLoops: one door a day, in order
			last = await openDoor(player, day, noon(day));
		}
		return last;
	};

	test("every door from the first opened through the 25th: the keepsake, once", async () => {
		await streakCalendar();
		const player = await makePlayer();
		const last = await openAll(player, [20, 21, 22, 23, 24, 25]);
		expect(last?.keepsake).toMatchObject({ day: 0, kind: "keepsake" });
		const again = await openDoor(player, 25, at("2026-12-25T20:00:00Z"));
		expect(again.alreadyOpened).toBe(true);
		expect(again.keepsake).toMatchObject({ day: 0 });
		await race(4, () => openDoor(player, 25, noon(25)));
		const held = await holdings(player);
		expect(held.claims.filter((c) => c.day === 0)).toHaveLength(1);
		expect(held.balances.credits).toBe(6 * 1000 + 2000);
		expect(held.ledgerSums.credits).toBe(8000);
		expect(
			held.ledger.filter((r) => r.reason === "advent.keepsake")
		).toHaveLength(1);
		expect(
			await FlairUnlockModel.countDocuments({
				itemId: "frame-laurel",
				steamId: player.steamId,
			})
		).toBe(1);
	});

	test("one missed door in between: no keepsake", async () => {
		await streakCalendar();
		const player = await makePlayer();
		const last = await openAll(player, [20, 21, 23, 24, 25]);
		expect(last?.keepsake).toBeNull();
		const held = await holdings(player);
		expect(held.claims.some((c) => c.day === 0)).toBe(false);
		expect(held.balances.credits).toBe(5000);
		expect(
			await FlairUnlockModel.countDocuments({ steamId: player.steamId })
		).toBe(0);
	});

	test("the rule as written: a streak may start on the 25th itself", async () => {
		await streakCalendar();
		const player = await makePlayer();
		expect((await openAll(player, [25]))?.keepsake).not.toBeNull();
	});

	test("under 5 hours the keepsake's flair is held back like any other reward", async () => {
		await streakCalendar();
		const player = await makePlayer({ totalHours: 1 });
		const last = await openAll(player, [24, 25]);
		expect(last?.keepsake).toMatchObject({ reduced: true });
		expect(
			await FlairUnlockModel.countDocuments({ steamId: player.steamId })
		).toBe(0);
	});

	test("no keepsake is set: nothing is given", async () => {
		await streakCalendar([]);
		const player = await makePlayer();
		expect((await openAll(player, [24, 25]))?.keepsake).toBeNull();
		expect((await holdings(player)).claims).toHaveLength(2);
	});
});

describe("the reminder before the last door", () => {
	test("24 December 18:00 UTC, once, to players with at least 10 doors", async () => {
		const cal = await makeCalendar({
			firstDate: "2026-12-01",
			liveAt: at("2026-12-01T00:00:00.000Z"),
		});
		const [keen, casual] = await Promise.all([makePlayer(), makePlayer()]);
		const claims = (player: AdventViewerRef, doors: number) =>
			Array.from({ length: doors }, (_, i) => ({
				day: i + 1,
				kind: "door" as const,
				paid: [],
				steamId: player.steamId,
				userId: new mongoose.Types.ObjectId(player.userId),
				utcDay: december(i + 1),
				year: cal.year,
			}));
		await AdventClaimModel.insertMany([
			...claims(keen, 10),
			...claims(casual, 9),
		]);

		expect(await sendLastDoorReminder(at("2026-12-23T18:00:00Z"))).toEqual({
			reason: "not-the-eve",
			sent: 0,
		});
		expect(await sendLastDoorReminder(at("2026-12-24T18:00:00Z"))).toEqual({
			sent: 1,
		});
		expect(await sendLastDoorReminder(at("2026-12-24T18:10:00Z"))).toEqual({
			reason: "already-sent",
			sent: 0,
		});
		const sent = await NotificationModel.find({
			type: "advent.last_door",
		}).lean();
		expect(sent).toHaveLength(1);
		expect(String(sent[0]?.recipientId)).toBe(keen.userId);
		expect(sent[0]).toMatchObject({
			message: "The last door opens at 00:00 UTC.",
			payload: { href: "/advent" },
			title: "Advent calendar",
		});
	});
});

describe("the default 2026 calendar", () => {
	test("is created once, live from the moment it lands, with items the catalogue has", async () => {
		await AdventCalendarModel.deleteMany({});
		await StoreItemModel.deleteMany({});
		const [rare, legendary] = await StoreItemModel.create([
			{
				function: "Chest",
				legacyId: 2516,
				name: "Rare Chest",
				quality: "Rare",
			},
			{
				function: "Chest",
				legacyId: 2518,
				name: "Legendary Chest",
				quality: "Legendary",
			},
		]);
		const landed = at("2026-12-04T14:20:00.000Z");
		expect(await ensureDefaultCalendar(landed)).toEqual({
			created: true,
			liveAt: landed.toISOString(),
			missingItems: [2330, 2331, 2515, 2517],
			year: 2026,
		});
		expect(await ensureDefaultCalendar(at("2026-12-04T14:30:00Z"))).toEqual({
			created: false,
			reason: "exists",
			year: 2026,
		});
		const cal = await AdventCalendarModel.findOne({ year: 2026 }).lean();
		expect(cal?.doors).toHaveLength(25);
		expect(cal?.doors[0]?.date).toBe("2026-12-01");
		expect(cal?.doors[24]?.date).toBe("2026-12-25");
		expect(cal?.closesAt.toISOString()).toBe("2027-01-16T00:00:00.000Z");
		expect(String(cal?.doors[11]?.reward[0]?.itemId)).toBe(String(rare?._id));
		const last = cal?.doors[24]?.reward ?? [];
		expect(last.map((p) => p.kind).sort()).toEqual([
			"credits",
			"gems",
			"item",
			"plus",
		]);
		expect(String(last.find((p) => p.kind === "item")?.itemId)).toBe(
			String(legendary?._id)
		);
	});

	test("a calendar stored before the Titan Plus month gets it on the last door, once", async () => {
		await makeCalendar({
			firstDate: "2026-12-01",
			liveAt: at("2026-12-04T14:20:00Z"),
			rewards: {
				25: [
					{ amount: 10_000, kind: "credits" },
					{ amount: 50, kind: "gems" },
				],
			},
		});
		await AdventCalendarModel.updateOne(
			{ year: 2026 },
			{ $unset: { plusBonusAt: 1 } }
		);
		const now = at("2026-12-12T10:00:00Z");
		expect(await ensureDefaultCalendar(now)).toEqual({
			created: false,
			plusAdded: true,
			reason: "exists",
			year: 2026,
		});
		const cal = await AdventCalendarModel.findOne({ year: 2026 }).lean();
		expect(cal?.plusBonusAt?.toISOString()).toBe(now.toISOString());
		expect(cal?.doors[24]?.reward.map((p) => p.kind)).toEqual([
			"credits",
			"gems",
			"plus",
		]);
		expect(cal?.doors[24]?.reward[2]?.amount).toBe(1);
		expect(cal?.doors[23]?.reward.map((p) => p.kind)).toEqual(["credits"]);
		// The page says so before the door opens (its reward stays hidden).
		const view = await getAdventState(null, now);
		expect(view.calendar?.lastDoorPlusMonths).toBe(1);
		expect(view.calendar?.doors.at(-1)?.reward).toBeNull();
		// Staff take it out again: the next run leaves the door alone.
		await AdventCalendarModel.updateOne(
			{ year: 2026 },
			{ $pull: { "doors.24.reward": { kind: "plus" } } }
		);
		expect(await ensureDefaultCalendar(now)).toEqual({
			created: false,
			reason: "exists",
			year: 2026,
		});
		const again = await AdventCalendarModel.findOne({ year: 2026 }).lean();
		expect(again?.doors[24]?.reward).toHaveLength(2);
		expect((await getAdventState(null, now)).calendar?.lastDoorPlusMonths).toBe(
			0
		);
	});

	test("made before December it goes live on 1 December; none is made after the 25th", async () => {
		await AdventCalendarModel.deleteMany({});
		const early = await ensureDefaultCalendar(at("2026-11-20T09:00:00Z"));
		expect(early.liveAt).toBe("2026-12-01T00:00:00.000Z");
		await AdventCalendarModel.deleteMany({});
		expect(await ensureDefaultCalendar(at("2026-12-26T00:00:00Z"))).toEqual({
			created: false,
			reason: "over",
			year: 2026,
		});
		expect(await AdventCalendarModel.countDocuments({})).toBe(0);
	});
});
