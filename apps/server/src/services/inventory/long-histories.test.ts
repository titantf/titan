// A long item history is added up once per new entry (#4195), and what is kept
// is never behind.
import { describe, expect, test } from "bun:test";
import { ItemHistoryModel } from "@hype/db";

import {
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Oid,
	setupHistoryDb,
} from "./history-test-helpers";
import { keepLongHistories } from "./long-histories";

setupHistoryDb();

/** Counts the entries of a player, and how often it was asked to. */
function counter(longFrom: number) {
	const asked: string[] = [];
	const count = keepLongHistories((userId: Oid) => {
		asked.push(String(userId));
		return ItemHistoryModel.find({ userIds: userId })
			.lean()
			.then((rows) => rows.length);
	}, longFrom);
	return { asked, count };
}

describe("a long item history", () => {
	test("is read again only after a new entry", async () => {
		const player = await makePlayer("Collector");
		const other = await makePlayer("Other");
		const hat = await makeStoreItem();
		await giveCopy(player, hat._id);
		await giveCopy(other, hat._id);
		const { asked, count } = counter(1);
		expect(await count(player.userId)).toBe(1);
		expect(await count(player.userId)).toBe(1);
		expect(asked).toHaveLength(1);
		await giveCopy(player, hat._id);
		expect(await count(player.userId)).toBe(2);
		expect(await count(player.userId)).toBe(2);
		expect(asked).toHaveLength(2);
		// Another player has a result of their own.
		expect(await count(other.userId)).toBe(1);
		expect(asked).toHaveLength(3);
	});

	test("that is short is read each time", async () => {
		const player = await makePlayer("Newcomer");
		await giveCopy(player, (await makeStoreItem())._id);
		const { asked, count } = counter(2);
		await count(player.userId);
		await count(player.userId);
		expect(asked).toHaveLength(2);
	});

	test("is asked for again after a failed read", async () => {
		const player = await makePlayer("Unlucky");
		await giveCopy(player, (await makeStoreItem())._id);
		let reads = 0;
		const count = keepLongHistories(() => {
			reads += 1;
			return reads === 1
				? Promise.reject(new Error("database away"))
				: Promise.resolve(reads);
		}, 1);
		await expect(count(player.userId)).rejects.toThrow("database away");
		expect(await count(player.userId)).toBe(2);
	});
});
