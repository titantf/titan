// Deleting the account of a faction member gives their place back: the
// faction's member count is what the cap is checked against.
import { describe, expect, test } from "bun:test";

import {
	crew,
	FactionMemberModel,
	FactionModel,
	mongoose,
	rankOf,
} from "./factions-test-kit";

const { eraseAccount } = await import("../services/core/account-data/delete");
const { leaveFactionForDeletion } = await import(
	"../services/factions/account-deletion"
);

const oid = (id: string) => new mongoose.Types.ObjectId(id);

const placesTaken = async (factionId: string) => ({
	counted: (await FactionModel.findById(factionId).lean())?.memberCount,
	rows: await FactionMemberModel.countDocuments({ factionId: oid(factionId) }),
});

describe("deleting the account of a faction member", () => {
	test("gives the place back, once", async () => {
		const { faction, member, officer } = await crew();
		expect(await placesTaken(faction.id)).toEqual({ counted: 3, rows: 3 });
		for (const [user, left] of [
			[member, 2],
			[officer, 1],
		] as const) {
			const subject = { steamId: user.steamId, userId: oid(user.id) };
			// biome-ignore lint/performance/noAwaitInLoops: one account after another
			expect((await eraseAccount(subject)).failed).toEqual([]);
			const places = { counted: left, rows: left };
			expect(await placesTaken(faction.id)).toEqual(places);
			// A run that is repeated finds nobody to take out.
			await leaveFactionForDeletion(oid(user.id));
			expect(await placesTaken(faction.id)).toEqual(places);
		}
	});

	test("leaves an owner and a player without a faction alone", async () => {
		const { faction, owner } = await crew();
		await leaveFactionForDeletion(oid(owner.id));
		await leaveFactionForDeletion(new mongoose.Types.ObjectId());
		expect(await rankOf(owner)).toBe("owner");
		expect(await placesTaken(faction.id)).toEqual({ counted: 3, rows: 3 });
	});
});
