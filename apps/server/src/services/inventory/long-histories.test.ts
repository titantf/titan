// A long item history is added up once, and each look adds only the copies with
// a new entry (#4195). What comes out is always what the whole history says.
import { describe, expect, test } from "bun:test";
import {
	type ItemHistoryEvent,
	type ItemHistoryLocation,
	ItemHistoryModel,
} from "@hype/db";

import {
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Oid,
	setupHistoryDb,
} from "./history-test-helpers";
import {
	type HistoryCount,
	type HistoryPart,
	keepLongHistories,
} from "./long-histories";
import { historyCounts } from "./ownership-counts";

setupHistoryDb();

const HOUR = 60 * 60 * 1000;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * HOUR);

interface Step {
	at?: Date;
	event: ItemHistoryEvent;
	fromUserId?: Oid;
	holderId?: Oid | null;
	itemId: Oid;
	location?: ItemHistoryLocation;
	seq?: number;
	serial: number;
	toUserId?: Oid;
	userIds: Oid[];
	via?: string;
}

/** One entry as the item history writes it. */
const write = (step: Step) =>
	ItemHistoryModel.create({
		at: new Date(),
		holderId: null,
		location: "inventory",
		seq: 0,
		...step,
	});

/** A copy the player got a day ago. */
const oldCopy = (userId: Oid, itemId: Oid, serial: number) =>
	write({
		at: hoursAgo(24),
		event: "created",
		holderId: userId,
		itemId,
		serial,
		toUserId: userId,
		userIds: [userId],
	});

const used = (
	userId: Oid,
	itemId: Oid,
	serial: number,
	more: Partial<Step> = {}
) =>
	write({
		event: "used",
		fromUserId: userId,
		itemId,
		location: "gone",
		seq: 1,
		serial,
		userIds: [userId],
		...more,
	});

/** The counts by item, without the items that add up to nothing. */
const byItem = (counts: HistoryCount[]) =>
	Object.fromEntries(
		counts
			.map(({ _id, ...sums }) => [String(_id), sums] as const)
			.filter(([, sums]) => Object.values(sums).some((n) => n !== 0))
			.sort(([a], [b]) => a.localeCompare(b))
	);

/** The kept counts, and how often everything was added up. */
function counter(longFrom: number, newCopies?: number) {
	const parts: (HistoryPart | undefined)[] = [];
	const count = keepLongHistories(
		(userId, part) => {
			parts.push(part);
			return historyCounts(userId, part);
		},
		longFrom,
		newCopies
	);
	return {
		count,
		same: async (userId: Oid) =>
			expect(byItem(await count(userId))).toEqual(
				byItem(await historyCounts(userId))
			),
		whole: () => parts.filter((part) => !part?.serial).length,
	};
}

describe("a long item history", () => {
	test("is added up once, and new entries go on top", async () => {
		const player = await makePlayer("Collector");
		const other = await makePlayer("Other");
		const hat = (await makeStoreItem())._id;
		const gun = (await makeStoreItem({ name: "History Gun" }))._id;
		const me = player.userId;
		await Promise.all([1, 2, 3, 4].map((serial) => oldCopy(me, hat, serial)));
		await oldCopy(other.userId, hat, 5);
		const { count, same, whole } = counter(1);
		await same(me);
		await same(me);
		expect(whole()).toBe(1);

		// One is used up, one breaks, one goes into the book, one comes in.
		await used(me, hat, 1);
		await same(me);
		expect(byItem(await count(me))[String(hat)]?.gone).toBe(1);
		await write({
			event: "broken",
			holderId: me,
			itemId: hat,
			seq: 1,
			serial: 2,
			userIds: [me],
		});
		await write({
			event: "banked",
			holderId: me,
			itemId: hat,
			location: "bank",
			seq: 1,
			serial: 3,
			userIds: [me],
			via: "collection",
		});
		await write({
			event: "traded",
			fromUserId: other.userId,
			holderId: me,
			itemId: hat,
			seq: 1,
			serial: 5,
			toUserId: me,
			userIds: [other.userId, me],
		});
		await same(me);
		expect(byItem(await count(me))[String(hat)]).toEqual({
			broken: 1,
			gone: 2,
			received: 3,
			slotted: 1,
		});

		// An enchanted copy is the new item from then on, also when it is used.
		await write({
			event: "enchanted",
			holderId: me,
			itemId: gun,
			seq: 1,
			serial: 4,
			userIds: [me],
		});
		await same(me);
		await used(me, gun, 4, { seq: 2 });
		await same(me);
		expect(whole()).toBe(1);

		// Another player has a result of their own.
		await same(other.userId);
		expect(whole()).toBe(2);
	});

	test("is added up again after an entry that came in late", async () => {
		const { userId } = await makePlayer("Late");
		const hat = (await makeStoreItem())._id;
		await oldCopy(userId, hat, 1);
		await oldCopy(userId, hat, 2);
		const { same, whole } = counter(1);
		await same(userId);
		await used(userId, hat, 1, { at: hoursAgo(12) });
		await same(userId);
		expect(whole()).toBe(2);
		await same(userId);
		expect(whole()).toBe(2);
	});

	test("is added up again when many copies are new", async () => {
		const player = await makePlayer("Busy");
		const hat = (await makeStoreItem())._id;
		await oldCopy(player.userId, hat, 1_000_001);
		const { same, whole } = counter(1, 1);
		await same(player.userId);
		await giveCopy(player, hat);
		await same(player.userId);
		expect(whole()).toBe(1);
		await giveCopy(player, hat);
		await same(player.userId);
		expect(whole()).toBe(2);
	});

	test("that is short is read each time", async () => {
		const { userId } = await makePlayer("Newcomer");
		await oldCopy(userId, (await makeStoreItem())._id, 1);
		const { same, whole } = counter(2);
		await same(userId);
		await same(userId);
		expect(whole()).toBe(2);
	});

	test("is asked for again after a failed read", async () => {
		const { userId } = await makePlayer("Unlucky");
		await oldCopy(userId, (await makeStoreItem())._id, 1);
		let reads = 0;
		const count = keepLongHistories((user, part) => {
			reads += 1;
			return reads === 1
				? Promise.reject(new Error("database away"))
				: historyCounts(user, part);
		}, 1);
		await expect(count(userId)).rejects.toThrow("database away");
		expect(await count(userId)).toHaveLength(1);
	});
});
