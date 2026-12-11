// Chat Bubble items (owner seq 2286): the starter phrases pass the shared
// rules, the free claim grants once (also when two claims race), the public
// item views carry a bubble's phrase and never a player's own text. Runs
// against the shared test replica set (src/testing/db.ts).
import {
	afterAll,
	beforeAll,
	beforeEach,
	describe,
	expect,
	test,
} from "bun:test";

import {
	effectiveEffectFunction,
	isValidEffectFunction,
	publicEffectFunction,
} from "@hype/contracts/item-effect-functions";
import { CHAT_BUBBLE_MAX, itemEffectOf } from "@hype/contracts/item-effects";
import {
	InventoryItemModel,
	ItemClaimModel,
	ItemCounterModel,
	ItemHistoryModel,
	mongoose,
	StoreItemModel,
} from "@hype/db";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";
import { serializeItem } from "../commerce/items";
import { toItemView } from "../market/common";
import {
	ChatBubbleError,
	claimStarterBubbles,
	hasClaimedStarterBubbles,
	STARTER_BUBBLES,
	starterFunction,
	starterItemFields,
} from "./chat-bubbles";
import { resetItemCounterCache } from "./item-counter";
import type { Owner } from "./items";

const oid = () => new mongoose.Types.ObjectId();
let owner: Owner & { userId: mongoose.Types.ObjectId };

const seedStarters = () =>
	StoreItemModel.create(STARTER_BUBBLES.map(starterItemFields));

async function claimError(p: Promise<unknown>): Promise<string | null> {
	const error = await p.then(
		() => null,
		(e: unknown) => e
	);
	if (error === null) {
		return null;
	}
	expect(error).toBeInstanceOf(ChatBubbleError);
	return (error as ChatBubbleError).code;
}

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await Promise.all(
		[
			StoreItemModel,
			InventoryItemModel,
			ItemClaimModel,
			ItemCounterModel,
			ItemHistoryModel,
		].map((m) => m.createCollection().then(() => m.syncIndexes()))
	);
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	await Promise.all(
		[
			StoreItemModel,
			InventoryItemModel,
			ItemClaimModel,
			ItemCounterModel,
			ItemHistoryModel,
		].map((m) => m.collection.deleteMany({}))
	);
	resetItemCounterCache();
	owner = { steamId: "76561198000000001", userId: oid() };
});

describe("starter phrases", () => {
	test("24 starters and one seasonal bubble, all valid and distinct", () => {
		expect(STARTER_BUBBLES.filter((b) => b.group !== "Season")).toHaveLength(
			24
		);
		const seen = new Set<string>();
		for (const b of STARTER_BUBBLES) {
			const spec = itemEffectOf(b.type);
			expect(spec?.type).toBe("Chat Bubble");
			if (!spec) {
				continue;
			}
			expect(isValidEffectFunction(spec, starterFunction(b))).toBe(true);
			expect(Array.from(b.phrase).length).toBeLessThanOrEqual(CHAT_BUBBLE_MAX);
			// No two bubbles with the same phrase (case and spaces ignored).
			const key = b.phrase.toLowerCase().replaceAll(" ", "");
			expect(seen.has(key)).toBe(false);
			seen.add(key);
		}
	});

	test("free bubbles cost nothing and cannot be traded, priced ones can", () => {
		const free = STARTER_BUBBLES.filter((b) => b.free);
		expect(free.length).toBeGreaterThanOrEqual(3);
		for (const b of STARTER_BUBBLES) {
			const fields = starterItemFields(b);
			const sellable = b.price > 0;
			expect(fields.isTradable).toBe(sellable);
			expect(fields.isMarketable).toBe(sellable);
		}
		for (const b of free) {
			expect(b.price).toBe(0);
		}
	});

	test("a bubble is never blank: an empty phrase is refused", () => {
		const spec = itemEffectOf("Chat Bubble");
		expect(spec).not.toBeNull();
		if (spec) {
			expect(isValidEffectFunction(spec, "#FFFFFF|")).toBe(false);
			// A player's own text never reaches a bubble.
			expect(effectiveEffectFunction(spec, "#FFFFFF|", "my text")).toBe("");
		}
	});
});

describe("free starter claim", () => {
	test("grants one copy of each free bubble, once", async () => {
		await seedStarters();
		expect(await hasClaimedStarterBubbles(owner)).toBe(false);
		const { granted } = await claimStarterBubbles(owner);
		const free = STARTER_BUBBLES.filter((b) => b.free).map((b) => b.phrase);
		expect(granted.sort()).toEqual([...free].sort());
		expect(
			await InventoryItemModel.countDocuments({ userId: owner.userId })
		).toBe(free.length);
		expect(await hasClaimedStarterBubbles(owner)).toBe(true);
		expect(await claimError(claimStarterBubbles(owner))).toBe(
			"ALREADY_CLAIMED"
		);
		expect(
			await InventoryItemModel.countDocuments({ userId: owner.userId })
		).toBe(free.length);
	});

	test("two claims at once grant one set", async () => {
		await seedStarters();
		const codes = await Promise.all(
			Array.from({ length: 4 }, () => claimError(claimStarterBubbles(owner)))
		);
		expect(codes.filter((c) => c === null)).toHaveLength(1);
		expect(codes.filter((c) => c === "ALREADY_CLAIMED")).toHaveLength(3);
		const free = STARTER_BUBBLES.filter((b) => b.free).length;
		expect(
			await InventoryItemModel.countDocuments({ userId: owner.userId })
		).toBe(free);
		expect(await ItemClaimModel.countDocuments({ userId: owner.userId })).toBe(
			1
		);
	});

	test("nothing is granted while the free bubbles are not set up", async () => {
		expect(await claimError(claimStarterBubbles(owner))).toBe(
			"STARTERS_MISSING"
		);
		expect(await ItemClaimModel.countDocuments({})).toBe(0);
	});

	test("a priced bubble with a free phrase is never handed out", async () => {
		// Staff price a free phrase: the claim refuses instead of granting it.
		const free = STARTER_BUBBLES.filter((b) => b.free);
		await StoreItemModel.create(
			free.map((b, i) => ({
				...starterItemFields(b),
				price: i === 0 ? 100 : 0,
			}))
		);
		expect(await claimError(claimStarterBubbles(owner))).toBe(
			"STARTERS_MISSING"
		);
		expect(await InventoryItemModel.countDocuments({})).toBe(0);
	});
});

describe("public item views", () => {
	test("shop and Black Market views carry a bubble's phrase", async () => {
		const [bubble] = await seedStarters();
		if (!bubble) {
			throw new Error("seed failed");
		}
		const lean = await StoreItemModel.findById(bubble._id).lean();
		if (!lean) {
			throw new Error("missing");
		}
		expect(serializeItem(lean).effect).toBe(lean.function);
		expect(toItemView(lean as never).effect).toBe(lean.function);
	});

	test("other items and broken functions carry no effect", () => {
		expect(publicEffectFunction({ function: "Chest", type: "Chest" })).toBe(
			null
		);
		expect(
			publicEffectFunction({ function: "#123456|gg", type: "Chat Bubble" })
		).toBe(null);
		expect(
			publicEffectFunction({ function: "#FFFFFF|", type: "Hud Title" })
		).toBe("#FFFFFF|");
	});
});
