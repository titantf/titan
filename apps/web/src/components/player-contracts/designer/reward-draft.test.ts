/// <reference types="bun" />

import { describe, expect, test } from "bun:test";
import type { RewardItemChoice } from "@hype/contracts/item-rewards";
import { playerContractCreateSchema } from "@hype/contracts/player-contracts";

import { contrackerText, heldText, rewardText } from "../format";
import { type Draft, receipt, toInput } from "./draft";
import {
	itemsProblem,
	picksOf,
	pickView,
	playersPaid,
	type RewardStock,
	withHeld,
} from "./reward-draft";
import { CONTRACT_TEMPLATES } from "./templates";

const HAT = "a".repeat(24);
const TAUNT = "b".repeat(24);

const item = (id: string, available: number | null): RewardItemChoice => ({
	available,
	id,
	image: "",
	legacyItemId: null,
	name: "Party Hat",
	quality: "Rare",
	type: "Miscellaneous",
});

const own = (...items: RewardItemChoice[]): RewardStock => ({
	items,
	source: "inventory",
});

const start = CONTRACT_TEMPLATES[0]?.draft as Draft;

describe("how many players the items pay", () => {
	test("the item that runs out first decides", () => {
		const hat = item(HAT, 7);
		const taunt = item(TAUNT, 20);
		const picks = [
			{ item: hat, quantity: 2 },
			{ item: taunt, quantity: 1 },
		];
		expect(playersPaid(picks, own(hat, taunt))).toBe(3);
		expect(itemsProblem(picks, 3, own(hat, taunt))).toBeNull();
		expect(itemsProblem(picks, 5, own(hat, taunt))).toBe(
			"Your items pay 3 players, not 5"
		);
	});

	test("one contract holds a limited number of items", () => {
		const hat = item(HAT, 1000);
		expect(itemsProblem([{ item: hat, quantity: 100 }], 3, own(hat))).toBe(
			"At most 250 items can be held at once"
		);
	});

	test("copies that are already held count when it is saved again", () => {
		const hat = item(HAT, 1);
		const stock = withHeld(own(hat), [{ copies: 4, itemId: HAT }]);
		expect(playersPaid([{ item: hat, quantity: 1 }], stock)).toBe(5);
		const staff: RewardStock = { items: [], source: "catalogue" };
		expect(withHeld(staff, [{ copies: 4, itemId: HAT }])).toBe(staff);
	});

	test("staff items have no limit", () => {
		const picks = [{ item: item(HAT, null), quantity: 5 }];
		const stock: RewardStock = { items: [], source: "catalogue" };
		expect(playersPaid(picks, stock)).toBeNull();
		expect(itemsProblem(picks, 25, stock)).toBeNull();
	});

	test("an item of a duplicated contract that is gone pays nobody", () => {
		const picks = picksOf([pickView({ item: item(HAT, 3), quantity: 2 })]);
		expect(playersPaid(picks, own())).toBe(0);
	});
});

describe("a draft that pays items", () => {
	const hat = item(HAT, 10);
	const draft: Draft = {
		...start,
		items: [{ item: hat, quantity: 2 }],
		reward: "",
		slots: "5",
	};

	test("needs no credits and says what leaves the inventory", () => {
		const money = receipt(draft, 100_000, 0, own(hat));
		expect(money.ok).toBe(true);
		expect(money.lines).toContainEqual({
			label: "Taken from your inventory",
			problem: null,
			value: "10 items",
		});
		const input = playerContractCreateSchema.parse(toInput(draft));
		expect(input.rewardCents).toBe(0);
		expect(input.itemRewards).toEqual([{ itemId: HAT, quantity: 2 }]);
	});

	test("without items the credits stay required", () => {
		expect(receipt({ ...draft, items: [] }, 100_000, 0).ok).toBe(false);
	});
});

describe("the words of a reward", () => {
	const itemRewards = [pickView({ item: item(HAT, null), quantity: 2 })];

	test("credits, items or both", () => {
		expect(rewardText({ itemRewards, rewardCents: 2000 })).toBe(
			"$20 and 2 Rare Party Hats"
		);
		expect(rewardText({ itemRewards, rewardCents: 0 })).toBe(
			"2 Rare Party Hats"
		);
		expect(rewardText({ itemRewards: [], rewardCents: 2000 })).toBe("$20");
		expect(heldText(0, 1)).toBe("1 item");
	});

	test("the ConTracker preview lists every reward", () => {
		const text = contrackerText({
			author: "Host",
			description: "",
			itemRewards,
			name: "Hats",
			rewardCents: 0,
			runLimitHours: 24,
			tasks: [],
		});
		expect(text).toContain("∟ 2 Rare Party Hats");
		expect(text).not.toContain("Credits");
	});
});
