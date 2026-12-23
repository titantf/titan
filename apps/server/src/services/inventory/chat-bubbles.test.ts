// Chat Bubble items (owner seq 2286): the starter phrases pass the shared
// rules, the public item views carry a bubble's phrase and never a player's
// own text. Runs against the shared test replica set (src/testing/db.ts).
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
import { mongoose, StoreItemModel } from "@hype/db";

import { clearTestDatabase, SERVER_TEST_DB_URL } from "../../testing/db";
import { serializeItem } from "../commerce/items";
import { toItemView } from "../market/common";
import {
	STARTER_BUBBLES,
	starterFunction,
	starterItemFields,
} from "./chat-bubbles";

const seedStarters = () =>
	StoreItemModel.create(STARTER_BUBBLES.map(starterItemFields));

beforeAll(async () => {
	await mongoose.connect(SERVER_TEST_DB_URL);
	await StoreItemModel.createCollection();
	await StoreItemModel.syncIndexes();
}, 60_000);

afterAll(async () => {
	await clearTestDatabase();
	await mongoose.disconnect();
}, 60_000);

beforeEach(async () => {
	await StoreItemModel.collection.deleteMany({});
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
