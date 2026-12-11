// The found-items inbox in game: `items.found.claim` on join returns the
// player's unseen entries once (never what the website showed), and the
// reward kernel writes live grants seen in game and grants to absent players
// unseen with one notification.
//
// Run: bun test src/services/game/items/found.test.ts (test env, see BRIEF)
import { beforeAll, beforeEach, describe, expect, test } from "bun:test";

import {
	FoundEntryModel,
	InventoryItemModel,
	mongoose,
	NotificationModel,
	ProfileModel,
	StoreItemModel,
} from "@hype/db";
import { withTransaction } from "@hype/db/lib/tx";

import type { App } from "../../../app";
import { markFoundSeen, recordFound } from "../../inventory/found";
import { foundMethodForReason } from "../core/found";
import type { EventCtx } from "../core/registry";
import { grantRewards } from "../core/rewards";
import { clearGameDb, setupGameTests } from "../testing/setup";
import type { SimServer } from "../testing/sim";
import { createSimServer } from "../testing/sim";

const A = "76561198000004321";
const B = "76561198000000001";

let app: App;

beforeAll(async () => {
	app = await setupGameTests(["FoundEntry", "Notification"]);
}, 120_000);

beforeEach(async () => {
	await clearGameDb();
});

async function joined(sim: SimServer, ...steamIds: string[]) {
	for (const id of steamIds) {
		sim.connect(id);
	}
	await sim.flush();
}

async function ownerOf(steamId: string) {
	const p = await ProfileModel.findOne({ steamId }).lean();
	if (!p?.userId) {
		throw new Error(`no profile for ${steamId}`);
	}
	return { steamId, userId: p.userId as mongoose.Types.ObjectId };
}

async function hat(name: string) {
	return await StoreItemModel.create({
		function: "",
		name,
		price: 0,
		quality: "Epic",
		type: "Hat",
	});
}

/** One unseen gift for a player; returns the entry id. */
async function giftTo(steamId: string, name: string) {
	const owner = await ownerOf(steamId);
	const item = await hat(name);
	const row = await InventoryItemModel.create({ itemId: item._id, ...owner });
	await recordFound({
		from: { name: "Santa" },
		method: "gift",
		recipients: [
			{
				...owner,
				refs: [{ id: String(row._id), itemId: item._id, kind: "item" }],
			},
		],
	});
	return String(
		(await FoundEntryModel.findOne({ "ref.id": String(row._id) }).lean())?._id
	);
}

async function claim(sim: SimServer, steamId: string) {
	const row = sim.emit("items.found.claim", steamId, {}, { immediate: true });
	const { results } = await sim.flush();
	return results.get(sim.eventId(row.seq));
}

describe("items.found.claim", () => {
	test("returns the unseen items once and marks them seen in game", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A, B);
		const first = await giftTo(A, "Gift Hat");
		await giftTo(B, "Not Yours");
		const res = await claim(sim, A);
		expect(res?.status).toBe("applied");
		expect(res?.result).toEqual({
			items: [
				{
					from: "Santa",
					id: first,
					method: "gift",
					name: "Gift Hat",
					quality: "Epic",
				},
			],
		});
		expect((await FoundEntryModel.findById(first).lean())?.seenOn).toBe("game");
		// The website never shows it, and a second join returns nothing.
		const owner = await ownerOf(A);
		expect((await markFoundSeen(owner, [first])).seen).toBe(0);
		expect((await claim(sim, A))?.result).toEqual({ items: [] });
		// B's entry is untouched by A's claim.
		expect(await FoundEntryModel.countDocuments({ seenAt: null })).toBe(1);
	});

	test("what the website showed first is never returned in game", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const id = await giftTo(A, "Seen Online");
		expect((await markFoundSeen(await ownerOf(A), [id])).seen).toBe(1);
		expect((await claim(sim, A))?.result).toEqual({ items: [] });
	});
});

describe("reward kernel grants", () => {
	/** The slice of the event context the kernel's item grant uses. */
	function fakeCtx(sim: SimServer, session: mongoose.ClientSession): EventCtx {
		return {
			budget: () => undefined,
			eventId: "test:1",
			gameEventId: new mongoose.Types.ObjectId(),
			hot: () => undefined,
			// The item history names the calling server and its map (item-cause.ts).
			install: { firstSeenAt: new Date(), installId: sim.installId },
			notice: () => undefined,
			occurredAt: new Date(),
			server: { _id: new mongoose.Types.ObjectId(sim.serverId) },
			session,
			steamId: A,
			touch: () => undefined,
			type: "test.grant",
		} as unknown as EventCtx;
	}

	test("a live player's drop is seen in game; an absent player's waits with one notification", async () => {
		const sim = await createSimServer(app);
		await joined(sim, A);
		const away = await createSimServer(app);
		await joined(away, B);
		const item = await hat("Drop Hat");
		const a = await ownerOf(A);
		const b = await ownerOf(B);
		await withTransaction(async (session) => {
			const ctx = fakeCtx(sim, session);
			await grantRewards(
				ctx,
				a.userId,
				[{ itemRef: String(item._id), kind: "item", qty: 1 }],
				{
					reason: "loot:item",
				}
			);
			await grantRewards(
				ctx,
				b.userId,
				[
					{
						found: {
							from: { name: "Player A", userId: a.userId },
							method: "gift",
						},
						itemRef: String(item._id),
						kind: "item",
						qty: 2,
					},
				],
				{ reason: "Item_StackOfChests" }
			);
		});
		const live = await FoundEntryModel.find({ userId: a.userId }).lean();
		expect(live).toHaveLength(1);
		expect(live[0]).toMatchObject({ method: "drop", seenOn: "game" });
		const waiting = await FoundEntryModel.find({ userId: b.userId }).lean();
		expect(waiting).toHaveLength(2);
		expect(waiting.every((e) => e.seenAt === null && e.method === "gift")).toBe(
			true
		);
		const notes = await NotificationModel.find({
			recipientId: b.userId,
		}).lean();
		expect(notes).toHaveLength(1);
		expect(notes[0]).toMatchObject({
			category: "items",
			message: "Player A has sent you: Drop Hat and 1 more",
		});
		expect(
			await NotificationModel.countDocuments({ recipientId: a.userId })
		).toBe(0);
	});

	test("grant reasons map to the way an item was found", () => {
		expect(foundMethodForReason("loot:item")).toBe("drop");
		expect(foundMethodForReason("battlepass.levelUp")).toBe("season");
		expect(foundMethodForReason("contracts.turnIn")).toBe("contract");
		expect(foundMethodForReason("Chest_SupplyDrop_Fragment")).toBe("crate");
		expect(foundMethodForReason("Item_StackOfChests")).toBe("crate");
		expect(foundMethodForReason("weekly-10h")).toBe("reward");
		expect(foundMethodForReason("levelUp")).toBe("reward");
		expect(foundMethodForReason("missions.complete")).toBe("reward");
	});
});
