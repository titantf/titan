/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import type { InventoryEntry } from "../types";
import type { OfferDraft } from "./offer-draft";
import {
	autoAddError,
	availableEntries,
	EMPTY_DRAFT,
	isOfferEmpty,
	lockedAmounts,
	offerBlocker,
	sendOfferBody,
} from "./offer-draft";

const entry = (
	id: string,
	name: string,
	quality = "Unique"
): InventoryEntry => ({
	favourite: false,
	inventoryItemId: id,
	item: {
		description: "",
		id: `item-${id}`,
		image: "",
		legacyId: null,
		name,
		price: 0,
		quality,
		type: "weapon",
	},
});

const draft = (d: {
	mine?: Partial<OfferDraft["mine"]>;
	theirs?: Partial<OfferDraft["theirs"]>;
}): OfferDraft => ({
	mine: { ...EMPTY_DRAFT.mine, ...d.mine },
	theirs: { ...EMPTY_DRAFT.theirs, ...d.theirs },
});

describe("offer draft", () => {
	test("an offer is empty until either side adds an item, credits or gems", () => {
		expect(isOfferEmpty(EMPTY_DRAFT)).toBe(true);
		expect(isOfferEmpty(draft({ mine: { credits: "0", gems: "0" } }))).toBe(
			true
		);
		expect(isOfferEmpty(draft({ theirs: { items: ["a"] } }))).toBe(false);
		expect(isOfferEmpty(draft({ mine: { credits: "0.50" } }))).toBe(false);
		expect(isOfferEmpty(draft({ theirs: { gems: "10" } }))).toBe(false);
	});

	test("the request body sends empty amounts as 0 and gems as numbers", () => {
		expect(
			sendOfferBody(
				draft({
					mine: { credits: "1.50", items: ["a"] },
					theirs: { gems: "25" },
				}),
				"hi",
				"partner-ref",
				"s3cret"
			)
		).toEqual({
			message: "hi",
			myCredits: "1.50",
			myGems: 0,
			myItems: ["a"],
			partner: "partner-ref",
			secret: "s3cret",
			theirCredits: 0,
			theirGems: 25,
			theirItems: [],
		});
	});

	test("available entries skip offered items and match quality and name in any case", () => {
		const entries = [
			entry("1", "Bonk! Atomic Punch"),
			entry("2", "Scattergun", "Strange"),
			entry("3", "Bonk Boy"),
		];
		expect(
			availableEntries(entries, ["3"], " bonk ").map((e) => e.inventoryItemId)
		).toEqual(["1"]);
		expect(availableEntries(entries, [], "strange scat")).toHaveLength(1);
		expect(availableEntries(entries, [], "")).toHaveLength(3);
	});

	test("auto add needs a positive whole count within the available items", () => {
		expect(autoAddError("3", 5)).toBeNull();
		expect(autoAddError("5", 5)).toBeNull();
		expect(autoAddError("6", 5)).toBe("Not enough items to add.");
		expect(autoAddError("0", 5)).toBe("Invalid input specified.");
		expect(autoAddError("1.5", 5)).toBe("Invalid input specified.");
		expect(autoAddError("", 5)).toBe("Invalid input specified.");
	});
});

describe("credits never buy gems", () => {
	test("credits on one side lock gems on the other, and the reverse", () => {
		const d = draft({ mine: { credits: "1.50" } });
		expect(lockedAmounts(d, "theirs")).toEqual({ credits: false, gems: true });
		expect(lockedAmounts(d, "mine")).toEqual({ credits: false, gems: false });
		const g = draft({ theirs: { gems: "10" } });
		expect(lockedAmounts(g, "mine")).toEqual({ credits: true, gems: false });
	});

	test("an offer swapping credits for gems cannot be sent", () => {
		expect(offerBlocker(EMPTY_DRAFT)).toContain("Add an item");
		expect(
			offerBlocker(draft({ mine: { credits: "1" }, theirs: { gems: "5" } }))
		).toContain("can't be traded");
		expect(
			offerBlocker(draft({ mine: { gems: "5" }, theirs: { credits: "1" } }))
		).toContain("can't be traded");
		// Items for either currency, credits for credits and gems for gems are fine.
		expect(
			offerBlocker(draft({ mine: { credits: "1" }, theirs: { items: ["a"] } }))
		).toBeNull();
		expect(
			offerBlocker(draft({ mine: { gems: "5" }, theirs: { gems: "9" } }))
		).toBeNull();
		expect(
			offerBlocker(draft({ mine: { credits: "1" }, theirs: { credits: "2" } }))
		).toBeNull();
	});
});
