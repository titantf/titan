// Chemistry Sets for Pyrolysis (u06, the e2e user): sets on the bench at 0,
// 137 and full (200 of 200), one completed craft on the shelf and one
// unopened set. Sets are granted by the root user through the staff API and
// run through the player API; only the copies poured in are granted with the
// inventory service (in game they come from drops, which have no API).
import { CHEMISTRY_RULES } from "@hype/contracts/chemistry-rules";
import { StoreItemModel } from "@hype/db";

import { grantItems } from "../../../services/inventory/items";
import type { Seeder, SeedUser } from "../context";

type Rarity = "Holy" | "Divine" | "Grand" | "Sacred";

/** [target item name, rarity, copies poured in, complete it]. */
const RUNS: [string, Rarity, number, boolean][] = [
	["Battlefield Trail", "Holy", CHEMISTRY_RULES.copiesNeeded.Holy, true],
	["Fire Trail", "Holy", 0, false],
	["Kirby Trail", "Divine", 137, false],
	["Battle Cry", "Grand", CHEMISTRY_RULES.copiesNeeded.Grand, false],
];
const UNOPENED: [string, Rarity] = ["Okami Trail", "Sacred"];

async function itemId(name: string): Promise<string> {
	const item = await StoreItemModel.findOne(
		{ name, parentId: null },
		{ _id: 1 }
	).lean();
	if (!item) {
		throw new Error(`Missing catalogue item ${name}`);
	}
	return String(item._id);
}

async function grantSet(
	s: Seeder,
	user: SeedUser,
	target: string,
	rarity: Rarity
): Promise<string> {
	const res = await s.call<{ inventoryId: string }>(
		s.user("root"),
		"POST",
		"/chemistry/admin/grants",
		{
			rarity,
			reason: "Demo seed",
			steamId: user.steamId,
			targetItemId: await itemId(target),
		},
		{ key: `chemistry:grant:${target}:${rarity}` }
	);
	return res.inventoryId;
}

export async function seedChemistry(s: Seeder): Promise<void> {
	const user = s.user("u06");
	const owner = { steamId: user.steamId, userId: user.id };
	for (const [target, rarity, copies, complete] of RUNS) {
		const inventoryId = await grantSet(s, user, target, rarity);
		const run = await s.call<{ id: string }>(
			user,
			"POST",
			"/chemistry/sets",
			{ inventoryId },
			{ key: `chemistry:start:${target}` }
		);
		if (copies > 0) {
			// Copies of the target come from play: history records them as drops.
			await grantItems(owner, await itemId(target), copies, undefined, {
				cause: { origin: "drop" },
			});
			await s.call(
				user,
				"POST",
				`/chemistry/sets/${run.id}/copies`,
				{ count: copies, includeProtected: false },
				{ key: `chemistry:add:${target}` }
			);
		}
		if (complete) {
			await s.call(
				user,
				"POST",
				`/chemistry/sets/${run.id}/complete`,
				{},
				{ key: `chemistry:complete:${target}` }
			);
		}
	}
	await grantSet(s, user, ...UNOPENED);
	s.log("chemistry: 3 sets on the bench, 1 crafted, 1 unopened");
}
