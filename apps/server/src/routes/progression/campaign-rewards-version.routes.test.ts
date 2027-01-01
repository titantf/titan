// The reward list of a battle pass is replaced as a whole: a save over a list
// that changed since it was read is refused, one after the other and both at
// once (#5053).
import { describe, expect, test } from "bun:test";
import { BattlepassRewardModel, CampaignModel, StoreItemModel } from "@hype/db";

import {
	codeOf,
	makeUser,
	send,
	setupProgressionRoutes,
} from "./progression-routes.fixtures";

setupProgressionRoutes();

interface RewardList {
	items: { itemId: string; level: number }[];
	version: string;
}

async function pass(slug: string) {
	const admin = await makeUser();
	const campaign = await CampaignModel.create({
		endsAt: new Date(Date.now() + 3_600_000),
		name: slug,
		slug,
		startsAt: new Date(),
	});
	const campaignId = campaign._id;
	const path = `/admin/campaigns/${String(campaignId)}/rewards`;
	const as = { role: "admin" };
	const item = async (name: string) =>
		String((await StoreItemModel.create({ name, price: 100 }))._id);
	const save = (
		rewards: { itemId: string; level: number }[],
		version?: string
	) => send("PUT", path, admin, { rewards, version }, as);
	const read = async () =>
		(await (await send("GET", path, admin, null, as)).json()) as RewardList;
	return { campaignId, item, read, save };
}

describe("saving battle pass rewards that changed (#5053)", () => {
	test("a reward added in the meantime stays, and the old list is refused", async () => {
		const { campaignId, item, read, save } = await pass("rewards-version");
		const [first, added] = [await item("First"), await item("Added")];
		const empty = await read();
		const saved = await save([{ itemId: first, level: 1 }], empty.version);
		expect(saved.status).toBe(200);
		const opened = await read();
		expect(((await saved.json()) as RewardList).version).toBe(opened.version);

		// An accepted Workshop item goes on the pass while the list is open.
		await BattlepassRewardModel.create({ campaignId, itemId: added, level: 2 });
		const late = await save([{ itemId: first, level: 5 }], opened.version);
		expect(late.status).toBe(409);
		expect(await codeOf(late)).toBe("REWARDS_CHANGED");
		const now = await read();
		expect(now.items.map((r) => [r.itemId, r.level])).toEqual([
			[first, 1],
			[added, 2],
		]);

		// With the new list loaded it saves.
		const again = await save(
			[
				{ itemId: added, level: 2 },
				{ itemId: first, level: 5 },
			],
			now.version
		);
		expect(again.status).toBe(200);
		expect((await read()).items.map((r) => r.level)).toEqual([2, 5]);
	});

	test("two saves at once: one counts", async () => {
		const { campaignId, item, read, save } = await pass("rewards-race");
		const [one, two] = [await item("One"), await item("Two")];
		const { version } = await read();
		const both = await Promise.all([
			save([{ itemId: one, level: 1 }], version),
			save([{ itemId: two, level: 1 }], version),
		]);
		expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
		expect(await BattlepassRewardModel.countDocuments({ campaignId })).toBe(1);
	});

	test("a save that does not say which list it replaces is refused", async () => {
		const { campaignId, item, save } = await pass("rewards-blind");
		const itemId = await item("Blind");
		expect((await save([{ itemId, level: 1 }])).status).toBe(400);
		expect(await BattlepassRewardModel.countDocuments({ campaignId })).toBe(0);
	});

	test("an item that came back is still marked after a save (#5054)", async () => {
		const { campaignId, item, read, save } = await pass("rewards-returned");
		const [back, other] = [await item("Back"), await item("Other")];
		await BattlepassRewardModel.create({
			campaignId,
			itemId: back,
			level: 4,
			returned: true,
		});
		const { version } = await read();
		const saved = await save(
			[
				{ itemId: other, level: 1 },
				{ itemId: back, level: 6 },
			],
			version
		);
		expect(saved.status).toBe(200);
		const rows = await BattlepassRewardModel.find({ campaignId })
			.sort({ level: 1 })
			.lean();
		expect(rows.map((r) => [r.level, r.returned === true])).toEqual([
			[1, false],
			[6, true],
		]);
	});
});

describe("what a battle pass's rewards may be (#6591)", () => {
	test("the rewards of a pass that is on cannot be emptied", async () => {
		const { campaignId, item, read, save } = await pass("rewards-empty");
		const itemId = await item("Only");
		await save([{ itemId, level: 1 }], (await read()).version);
		const { version } = await read();
		const refused = await save([], version);
		expect(refused.status).toBe(409);
		expect(await codeOf(refused)).toBe("PASS_NEEDS_REWARDS");
		expect(await BattlepassRewardModel.countDocuments({ campaignId })).toBe(1);

		await CampaignModel.updateOne({ _id: campaignId }, { enabled: false });
		expect((await save([], version)).status).toBe(200);
		expect(await BattlepassRewardModel.countDocuments({ campaignId })).toBe(0);
	});

	test("a reward at level 0 is refused: it is never paid", async () => {
		const { campaignId, item, read, save } = await pass("rewards-zero");
		const itemId = await item("Zero");
		const { version } = await read();
		expect((await save([{ itemId, level: 0 }], version)).status).toBe(400);
		expect(await BattlepassRewardModel.countDocuments({ campaignId })).toBe(0);
	});
});
