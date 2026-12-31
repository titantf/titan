// What account deletion does with an open Fort Fortune raid (#6158): the coins
// it holds go back to the player they came from, once.
//
// Run: bun test src/services/core/account-data/fortune-raids.test.ts
import { beforeEach, expect, setDefaultTimeout, test } from "bun:test";

import { SERVER_TEST_DB_URL } from "../../../testing/db";

process.env.DATABASE_URL = SERVER_TEST_DB_URL;
process.env.JOBS_ENABLED = "false";

const { setupTestDb } = await import("../../commerce/test-helpers");
const { pickFortuneCrate, spinFortune } = await import("../../fortune/fortune");
const { boardOf, hitsOn, opts, player, resetFortune, rival, rolls, T0 } =
	await import("../../fortune/test-helpers");
const { eraseAccount } = await import("./delete");

setDefaultTimeout(60_000);

setupTestDb("account-fortune-raids");
beforeEach(resetFortune);

test("a raid of a deleted account gives back the crates it did not open", async () => {
	const gone = await player();
	const target = await rival({ coins: 10_400 });
	await spinFortune(gone.id, 1, opts(T0, rolls(["knife", "knife", "knife"])));
	const { coins } = await pickFortuneCrate(gone.id, 1, opts(T0));
	expect((await boardOf(target.userId))?.coins).toBe(10_400 - 1200);

	const erase = () =>
		eraseAccount({ steamId: gone.steamId, userId: gone.userId });
	expect((await erase()).failed).toEqual([]);
	expect(await boardOf(gone.userId)).toBeNull();
	const after = await boardOf(target.userId);
	expect(after?.coins).toBe(10_400 - coins);
	expect(after?.hitsUnread).toBe(0);
	expect(await hitsOn(target.userId)).toEqual([]);

	// A second run finds no raid any more.
	expect((await erase()).failed).toEqual([]);
	expect((await boardOf(target.userId))?.coins).toBe(10_400 - coins);
});
