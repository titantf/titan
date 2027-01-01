// A look that is sold at the moment it is put on is not worn: putting it on
// writes the copy, so the two cannot both go through.
// Requires the local replica set: bun test apps/server/src/services/flair
import { beforeAll, describe, expect, test } from "bun:test";
import { FlairUnlockModel, InventoryItemModel } from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";
import { sleep } from "bun";

import { makeUser, profileOf, setupTestDb } from "../commerce/test-helpers";
import { ensureSiteItems } from "../inventory/site-items";
import { itemiseFlairUnlocks } from "../inventory/site-unlocks";
import { equipFlair, equipFlairSet, equippedFlair } from "./flair";
import { takeOffLostLook } from "./lost-look";

setupTestDb("flair-sold-while-worn");

const RING = "frame-ring";

beforeAll(async () => {
	await ensureSiteItems();
}, 60_000);

async function owner() {
	const userId = await makeUser();
	const steamId = (await profileOf(userId))?.steamId ?? "";
	await FlairUnlockModel.create({ itemId: RING, steamId });
	await itemiseFlairUnlocks(steamId);
	expect(await InventoryItemModel.countDocuments({ userId })).toBe(1);
	return { steamId, userId };
}

const WAYS = {
	"a whole set": (steamId: string) => equipFlairSet(steamId, [RING], true),
	"one piece": (steamId: string) => equipFlair(steamId, "frame", RING),
};

describe("a look with a copy", () => {
	for (const [what, wear] of Object.entries(WAYS)) {
		test(`${what} is worn, and comes off when it is sold`, async () => {
			const { steamId, userId } = await owner();
			expect(await wear(steamId)).toEqual({ equipped: { frame: RING } });
			await InventoryItemModel.deleteMany({ userId });
			await takeOffLostLook(userId);
			expect(await equippedFlair(steamId)).toEqual({});
		});

		test(`${what} that is sold while it is put on is not worn`, async () => {
			const { steamId, userId } = await owner();
			let worn: Promise<string | undefined> = Promise.resolve("never ran");
			await withTransaction(async (session) => {
				await InventoryItemModel.deleteMany({ userId }, { session });
				await takeOffLostLook(userId, session);
				worn = wear(steamId).then(
					() => "worn",
					(error: { code?: string }) => error.code
				);
				// Time to put it on before the sale commits.
				await Promise.race([worn, sleep(150)]);
			});
			expect(await worn).toBe("FLAIR_NOT_OWNED");
			expect(await equippedFlair(steamId)).toEqual({});
		});
	}
});
