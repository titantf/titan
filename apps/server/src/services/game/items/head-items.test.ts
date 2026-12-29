// Every head is in the catalog and in the collection book (#4163, #4593).
//
// Run: bun test src/services/game/items/head-items.test.ts (test env, see BRIEF)
import { beforeEach, describe, expect, test } from "bun:test";
import { BOSS_HEADS } from "@hype/contracts/boss-heads";
import { collectorProgress } from "@hype/contracts/collector-levels";
import { SLENDER_HEADS } from "@hype/contracts/slender-heads";
import { CollectionSlotModel, ProfileModel, StoreItemModel } from "@hype/db";
import { ROBOT_HEAD_ITEM_TYPE } from "@hype/game-contract";

import type { StoreItemLike } from "../../inventory/catalog";
import { invalidateStoreCatalog } from "../../inventory/catalog-cache";
import { slotIntoCollection } from "../../inventory/collection";
import { collectionBook } from "../../inventory/collection-book";
import { collectionSetCounts } from "../../inventory/collection-sections";
import {
	giveCopy,
	makePlayer,
	makeStoreItem,
	type Oid,
	setupHistoryDb,
} from "../../inventory/history-test-helpers";
import { itemDetails } from "../../inventory/item-details";
import { ensureHeadItems } from "./head-items";

/** Nine classes as robot, giant and boss, and the Sentry Buster. */
const ROBOTS = 28;
const ALL = ROBOTS + BOSS_HEADS.length + SLENDER_HEADS.length;

setupHistoryDb();
beforeEach(invalidateStoreCatalog);

const headOf = async (weaponKey: string) => {
	const def = await StoreItemModel.findOne({ weaponKey }).lean<
		StoreItemLike & { _id: Oid }
	>();
	if (!def) {
		throw new Error(`no head ${weaponKey}`);
	}
	return def;
};

describe("ensureHeadItems", () => {
	test("adds every head once and leaves the ones there are", async () => {
		await StoreItemModel.create({
			description: "Mine.",
			name: "Soldier Robot Head",
			quality: "Uncommon",
			type: ROBOT_HEAD_ITEM_TYPE,
			weaponKey: "head:robot:3",
		});
		expect(await ensureHeadItems()).toBe(ALL - 1);
		expect(await ensureHeadItems()).toBe(0);
		expect(
			await StoreItemModel.countDocuments({ type: ROBOT_HEAD_ITEM_TYPE })
		).toBe(ALL);
		expect((await headOf("head:robot:3")).description).toBe("Mine.");
		expect(await headOf("head:boss:9")).toMatchObject({
			image: "art/items/robot-head-engineer-giant.webp",
			isTradable: true,
			name: "Boss Engineer Robot Head",
			price: 0,
			quality: "Legendary",
		});
	});

	test("two at the same time make no head twice", async () => {
		const added = await Promise.all([ensureHeadItems(), ensureHeadItems()]);
		expect(added[0] + added[1]).toBe(ALL);
	});
});

describe("heads in the collection book", () => {
	test("each kind has a section that shows every head", async () => {
		const player = await makePlayer("reader");
		await ensureHeadItems();
		// An item of the type without a head's key has no place in the book.
		await makeStoreItem({ price: 0, type: ROBOT_HEAD_ITEM_TYPE });
		const { sections } = await collectionBook(player.userId, "book", true);
		expect(
			sections
				.filter(({ total }) => total > 0)
				.map(({ key, title, total }) => [key, title, total])
		).toEqual([
			["heads-robots", "Robot Heads", ROBOTS],
			["heads-ff2", "Freak Fortress Heads", BOSS_HEADS.length],
			["heads-sf", "Slender Fortress Heads", SLENDER_HEADS.length],
		]);
	});

	test("a head can be slotted, pays its XP and names its section", async () => {
		const player = await makePlayer("finder");
		await ensureHeadItems();
		const def = await headOf("head:ff2:saxtonhale");
		const { id } = await giveCopy(player, def._id);
		await slotIntoCollection(player, id);
		const { sections } = await collectionBook(player.userId, "book", true);
		expect(sections.find(({ key }) => key === "heads-ff2")?.count).toBe(1);
		const profile = await ProfileModel.findOne({
			userId: player.userId,
		}).lean();
		expect(profile?.score).toBeGreaterThanOrEqual(5000);
		expect((await itemDetails(def, null, null))?.collection).toBe(
			"Freak Fortress Heads"
		);
	});

	test("nobody's collector level drops when the heads come", async () => {
		const player = await makePlayer("collector");
		const emote = await makeStoreItem({ name: "Emote: Wave", type: "Emote" });
		await CollectionSlotModel.create({
			itemId: emote._id,
			steamId: player.steamId,
			userId: player.userId,
		});
		const progress = async () => {
			invalidateStoreCatalog();
			const { sets, unique } = await collectionSetCounts(player.userId);
			return collectorProgress("items", sets, unique);
		};
		const before = await progress();
		expect(before).toMatchObject({ points: 26, setsDone: 1 });
		await ensureHeadItems();
		const { level, points, setsDone } = await progress();
		expect({ level, points, setsDone }).toEqual({
			level: before.level,
			points: before.points,
			setsDone: before.setsDone,
		});
	});
});
