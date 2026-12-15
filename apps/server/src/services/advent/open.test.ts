/// <reference types="bun" />
// Opening a door, at the service with a fixed clock: only on its UTC day (the
// 23:59 and 00:00 edges), the 30 minute gate, one payout per player and door
// (again, and at once), the 5 hour rule, and that credits, gems, lucky coins,
// items, flair and Titan Plus all land where the ledger and the inventory say.
import { beforeEach, describe, expect, test } from "bun:test";

import { ADVENT_CONSOLATION_CENTS } from "@hype/contracts/advent-rules";
import {
	AdventCalendarModel,
	AdventClaimModel,
	BanModel,
	FlairUnlockModel,
	NotificationModel,
	PLUS_MONTH_MS,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";

import { race, setupTestDb } from "../commerce/test-helpers";
import { openDoor } from "./open";
import type { PartLike } from "./rules";
import {
	CREDITS_DOOR,
	holdings,
	makeCalendar,
	makeItem,
	makePlayer,
	setPlayed,
} from "./testing";

setupTestDb("advent-open");

const at = (iso: string) => new Date(iso);
const DAY12 = "2026-12-12";
const NOON12 = at("2026-12-12T12:00:00.000Z");
const HALF_HOUR = 30 * 60;

const calendar = (
	rewards: Record<number, PartLike[]> = {},
	liveAt = "2026-12-01T00:00:00.000Z"
) => makeCalendar({ firstDate: "2026-12-01", liveAt: at(liveAt), rewards });

const transient = (error: unknown) =>
	Boolean(
		(error as { hasErrorLabel?: (label: string) => boolean }).hasErrorLabel?.(
			"TransientTransactionError"
		)
	);

beforeEach(async () => {
	await calendar();
});

describe("today's door", () => {
	test("opens after 30 minutes and pays its credits with a ledger row", async () => {
		const player = await makePlayer();
		await setPlayed(player.steamId, DAY12, HALF_HOUR);
		const out = await openDoor(player, 12, NOON12);
		expect(out.alreadyOpened).toBe(false);
		expect(out.claim).toMatchObject({ day: 12, kind: "door", reduced: false });
		expect(out.keepsake).toBeNull();
		const held = await holdings(player);
		expect(held.balances).toEqual({ credits: 1000, gems: 0, luckycoins: 0 });
		expect(held.claims).toHaveLength(1);
		expect(held.claims[0]).toMatchObject({
			day: 12,
			utcDay: DAY12,
			year: 2026,
		});
		expect(held.ledger).toHaveLength(1);
		expect(held.ledger[0]).toMatchObject({
			currency: "credits",
			delta: 1000,
			reason: "advent.door",
			refId: String(held.claims[0]?._id),
			refType: "AdventClaim",
		});
	});

	test("opening it again pays nothing and answers with what it paid", async () => {
		const player = await makePlayer();
		await setPlayed(player.steamId, DAY12, HALF_HOUR);
		await openDoor(player, 12, NOON12);
		const again = await openDoor(player, 12, at("2026-12-12T18:00:00Z"));
		expect(again.alreadyOpened).toBe(true);
		expect(again.claim.paid).toMatchObject(CREDITS_DOOR);
		const held = await holdings(player);
		expect(held.balances.credits).toBe(1000);
		expect(held.ledger).toHaveLength(1);
		expect(held.claims).toHaveLength(1);
	});

	test("eight opens at once pay once", async () => {
		const player = await makePlayer();
		await setPlayed(player.steamId, DAY12, HALF_HOUR);
		const { failed, ok } = await race(8, () => openDoor(player, 12, NOON12));
		// A racer may run out of transaction retries; none may fail otherwise.
		expect(failed.filter((e) => !transient(e))).toEqual([]);
		expect(ok.filter((o) => !o.alreadyOpened)).toHaveLength(1);
		const held = await holdings(player);
		expect(held.balances.credits).toBe(1000);
		expect(held.ledger).toHaveLength(1);
		expect(held.claims).toHaveLength(1);
	});

	test("needs 30 minutes of play that UTC day; AFK time and other days do not count", async () => {
		const player = await makePlayer();
		await setPlayed(player.steamId, "2026-12-11", 4 * 3600);
		await expect(openDoor(player, 12, NOON12)).rejects.toMatchObject({
			code: "ADVENT_NEED_PLAY",
			details: { neededSeconds: HALF_HOUR, playedSeconds: 0 },
			status: 409,
		});
		await setPlayed(player.steamId, DAY12, HALF_HOUR - 1, 3 * 3600);
		await expect(openDoor(player, 12, NOON12)).rejects.toMatchObject({
			code: "ADVENT_NEED_PLAY",
			details: { playedSeconds: HALF_HOUR - 1 },
		});
		expect((await holdings(player)).claims).toHaveLength(0);
		await setPlayed(player.steamId, DAY12, HALF_HOUR, 3 * 3600);
		expect((await openDoor(player, 12, NOON12)).alreadyOpened).toBe(false);
	});

	test("only on its own UTC day: the 23:59:59.999 and 00:00:00.000 edges", async () => {
		const [early, first, last, late] = await Promise.all([
			makePlayer(),
			makePlayer(),
			makePlayer(),
			makePlayer(),
		]);
		for (const p of [early, first, last, late]) {
			for (const day of ["2026-12-11", DAY12, "2026-12-13"]) {
				// biome-ignore lint/performance/noAwaitInLoops: a few seed rows
				await setPlayed(p.steamId, day, HALF_HOUR);
			}
		}
		await expect(
			openDoor(early, 12, at("2026-12-11T23:59:59.999Z"))
		).rejects.toMatchObject({ code: "ADVENT_DOOR_NOT_YET", status: 409 });
		expect(
			(await openDoor(first, 12, at("2026-12-12T00:00:00.000Z"))).alreadyOpened
		).toBe(false);
		expect(
			(await openDoor(last, 12, at("2026-12-12T23:59:59.999Z"))).alreadyOpened
		).toBe(false);
		await expect(
			openDoor(late, 12, at("2026-12-13T00:00:00.000Z"))
		).rejects.toMatchObject({ code: "ADVENT_DOOR_MISSED", status: 409 });
		expect((await holdings(early)).balances.credits).toBe(0);
		expect((await holdings(late)).balances.credits).toBe(0);
	});

	test("nothing opens before the calendar is live, after the 25th, or without a calendar", async () => {
		const player = await makePlayer();
		for (const day of ["2026-12-05", "2026-12-25", "2026-12-26"]) {
			// biome-ignore lint/performance/noAwaitInLoops: a few seed rows
			await setPlayed(player.steamId, day, HALF_HOUR);
		}
		await calendar({}, "2026-12-05T10:00:00.000Z");
		await expect(
			openDoor(player, 5, at("2026-12-05T09:59:59.999Z"))
		).rejects.toMatchObject({ code: "ADVENT_NOT_LIVE", status: 409 });
		await expect(
			openDoor(player, 25, at("2026-12-26T00:00:00.000Z"))
		).rejects.toMatchObject({ code: "ADVENT_OVER", status: 409 });
		await expect(
			openDoor(player, 25, at("2027-01-16T00:00:00.000Z"))
		).rejects.toMatchObject({ code: "ADVENT_NOT_FOUND", status: 404 });
		await AdventCalendarModel.deleteMany({});
		await expect(openDoor(player, 12, NOON12)).rejects.toMatchObject({
			code: "ADVENT_NOT_FOUND",
		});
		expect(await AdventClaimModel.countDocuments({})).toBe(0);
	});

	test("a banned account cannot open a door", async () => {
		const player = await makePlayer();
		await setPlayed(player.steamId, DAY12, HALF_HOUR);
		await BanModel.create({
			permanent: true,
			reason: "test",
			steamId: player.steamId,
		});
		await expect(openDoor(player, 12, NOON12)).rejects.toMatchObject({
			code: "ADVENT_BANNED",
			status: 403,
		});
		expect((await holdings(player)).balances.credits).toBe(0);
	});
});

describe("the 5 hour rule", () => {
	test("under 5 hours a door pays its credits plus the consolation, and says so", async () => {
		const chest = await makeItem("Five hour chest");
		await calendar({
			12: [
				{ itemId: chest._id, kind: "item", quantity: 1 },
				{ amount: 2500, kind: "credits" },
				{ amount: 15, kind: "gems" },
			],
		});
		const newcomer = await makePlayer({ totalHours: 4.99 });
		const regular = await makePlayer({ totalHours: 5 });
		await setPlayed(newcomer.steamId, DAY12, HALF_HOUR);
		await setPlayed(regular.steamId, DAY12, HALF_HOUR);

		const small = await openDoor(newcomer, 12, NOON12);
		expect(small.claim.reduced).toBe(true);
		expect(small.claim.paid).toMatchObject([
			{ amount: 2500 + ADVENT_CONSOLATION_CENTS, kind: "credits" },
		]);
		const a = await holdings(newcomer);
		expect(a.balances).toEqual({ credits: 3000, gems: 0, luckycoins: 0 });
		expect(a.inventory).toHaveLength(0);

		const full = await openDoor(regular, 12, NOON12);
		expect(full.claim.reduced).toBe(false);
		const b = await holdings(regular);
		expect(b.balances).toEqual({ credits: 2500, gems: 15, luckycoins: 0 });
		expect(b.inventory).toHaveLength(1);
	});
});

describe("every reward kind, and the books", () => {
	test("credits, gems, lucky coins and items: balances equal the ledger, items are in the backpack", async () => {
		const item = await makeItem("Conservation chest");
		await calendar({
			12: [
				{ amount: 700, kind: "credits" },
				{ amount: 12, kind: "gems" },
				{ amount: 9, kind: "luckycoins" },
				{ itemId: item._id, kind: "item", quantity: 3 },
			],
		});
		const player = await makePlayer();
		await setPlayed(player.steamId, DAY12, HALF_HOUR);
		await openDoor(player, 12, NOON12);
		await openDoor(player, 12, NOON12);
		const held = await holdings(player);
		const expected = { credits: 700, gems: 12, luckycoins: 9 };
		expect(held.balances).toEqual(expected);
		expect(held.ledgerSums).toEqual(expected);
		expect(held.ledger).toHaveLength(3);
		expect(
			held.ledger.every(
				(row) =>
					row.refType === "AdventClaim" &&
					row.refId === String(held.claims[0]?._id)
			)
		).toBe(true);
		expect(held.inventory).toHaveLength(3);
		expect(
			held.inventory.every(
				(row) =>
					String(row.itemId) === String(item._id) &&
					row.steamId === player.steamId &&
					row.quantity === 1
			)
		).toBe(true);
	});

	test("a flair door unlocks the item once, also when it is owned already", async () => {
		await calendar({
			12: [{ flairId: "frame-ring", kind: "flair" }],
			13: [{ flairId: "frame-ring", kind: "flair" }],
		});
		const player = await makePlayer();
		await setPlayed(player.steamId, DAY12, HALF_HOUR);
		await setPlayed(player.steamId, "2026-12-13", HALF_HOUR);
		await openDoor(player, 12, NOON12);
		await openDoor(player, 13, at("2026-12-13T12:00:00Z"));
		const unlocks = await FlairUnlockModel.find({
			steamId: player.steamId,
		}).lean();
		expect(unlocks).toHaveLength(1);
		expect(unlocks[0]).toMatchObject({
			itemId: "frame-ring",
			source: "advent",
		});
		const held = await holdings(player);
		expect(held.ledger).toHaveLength(0);
		expect(held.claims).toHaveLength(2);
	});

	test("a Titan Plus door adds its months once, with a notification", async () => {
		await calendar({
			12: [
				{ amount: 100, kind: "credits" },
				{ amount: 1, kind: "plus" },
			],
		});
		const player = await makePlayer();
		await setPlayed(player.steamId, DAY12, HALF_HOUR);
		const before = Date.now();
		const out = await openDoor(player, 12, NOON12);
		await openDoor(player, 12, NOON12);
		expect(out.claim.paid).toContainEqual({ amount: 1, kind: "plus" });
		const profile = await ProfileModel.findOne({
			userId: player.userId,
		}).lean();
		const until = profile?.plusUntil?.getTime() ?? 0;
		expect(until).toBeGreaterThanOrEqual(before + PLUS_MONTH_MS);
		expect(until).toBeLessThanOrEqual(Date.now() + PLUS_MONTH_MS);
		const notes = await NotificationModel.find({
			recipientId: player.userId,
			title: "Titan+ added",
		}).lean();
		expect(notes).toHaveLength(1);
		expect(notes[0]?.message).toContain("Door 12 of the advent calendar");
		const held = await holdings(player);
		expect(held.balances.credits).toBe(100);
	});

	test("Titan Plus from a door goes on top of time already left", async () => {
		await calendar({ 12: [{ amount: 2, kind: "plus" }] });
		const player = await makePlayer();
		const left = new Date(Date.now() + 10 * 86_400_000);
		await ProfileModel.updateOne(
			{ userId: player.userId },
			{ $set: { plusUntil: left } }
		);
		await setPlayed(player.steamId, DAY12, HALF_HOUR);
		await openDoor(player, 12, NOON12);
		const profile = await ProfileModel.findOne({
			userId: player.userId,
		}).lean();
		expect(profile?.plusUntil?.getTime()).toBe(
			left.getTime() + 2 * PLUS_MONTH_MS
		);
	});

	test("an item deleted from the catalogue is paid as the consolation credits", async () => {
		const gone = await makeItem("Gone chest");
		await calendar({ 12: [{ itemId: gone._id, kind: "item", quantity: 2 }] });
		await StoreItemModel.deleteOne({ _id: gone._id });
		const player = await makePlayer();
		await setPlayed(player.steamId, DAY12, HALF_HOUR);
		const out = await openDoor(player, 12, NOON12);
		expect(out.claim.paid).toMatchObject([
			{ amount: ADVENT_CONSOLATION_CENTS, kind: "credits" },
		]);
		const held = await holdings(player);
		expect(held.inventory).toHaveLength(0);
		expect(held.balances.credits).toBe(ADVENT_CONSOLATION_CENTS);
	});
});
