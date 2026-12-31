/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import { readDraft } from "@/lib/form-draft";

import type { InventoryEntry } from "../types";
import {
	autoAddEntries,
	autoAddError,
	availableEntries,
	EMPTY_DRAFT,
	isOfferEmpty,
	lockedAmounts,
	type OfferDraft,
	offerBlocker,
	sendOfferBody,
	sideCount,
	startOffer,
	unlistedItems,
	withItems,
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

	test("available entries skip offered items and match like the item picker", () => {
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
		expect(availableEntries(entries, [], "WEAPON bonk")).toHaveLength(2);
	});

	test("auto add leaves your favourites and untradable items out (#5008)", () => {
		const entries = [
			{ ...entry("1", "Ambassador"), favourite: true },
			entry("2", "Batsaber"),
			{ ...entry("3", "Cleaver"), refusals: { trade: "On hold." } },
			entry("4", "Dalokohs Bar"),
		];
		const added = (side: "mine" | "theirs", search = "") =>
			autoAddEntries(entries, ["4"], search, side).map(
				(e) => e.inventoryItemId
			);
		expect(added("mine")).toEqual(["2"]);
		expect(added("mine", "ambassador")).toEqual([]);
		// What the partner favourited is theirs to refuse.
		expect(added("theirs")).toEqual(["1", "2"]);
	});

	test("auto add needs a positive whole count within the available items", () => {
		expect(autoAddError("3", 5, 0)).toBeNull();
		expect(autoAddError("5", 5, 0)).toBeNull();
		expect(autoAddError("6", 5, 0)).toBe("Not enough items to add.");
		expect(autoAddError("0", 5, 0)).toBe("Invalid input specified.");
		expect(autoAddError("1.5", 5, 0)).toBe("Invalid input specified.");
		expect(autoAddError("", 5, 0)).toBe("Invalid input specified.");
	});
});

describe("at most 200 items per side", () => {
	const ids = (n: number, from = 0) =>
		Array.from({ length: n }, (_, i) => `i${from + i}`);

	test("a side takes items up to the limit and no further", () => {
		expect(withItems(ids(199), ["last"])).toHaveLength(200);
		expect(withItems(ids(200), ["over"])).toEqual(ids(200));
		expect(withItems(ids(150), ids(100, 150))).toEqual(ids(200));
		expect(sideCount(200)).toBe("200 / 200 items");
	});

	test("auto add: exactly the room left, one over, and a full side", () => {
		expect(autoAddError("200", 500, 0)).toBeNull();
		expect(autoAddError("201", 500, 0)).toBe(
			"At most 200 items per side: you can add 200 more."
		);
		expect(autoAddError("5", 500, 195)).toBeNull();
		expect(autoAddError("6", 500, 195)).toBe(
			"At most 200 items per side: you can add 5 more."
		);
		expect(autoAddError("1", 500, 200)).toContain("Limit reached: at most 200");
	});

	test("200 on either side can be sent; one over says which side to change", () => {
		expect(offerBlocker(draft({ mine: { items: ids(200) } }))).toBeNull();
		expect(
			offerBlocker(
				draft({ mine: { items: ids(200) }, theirs: { items: ids(200) } })
			)
		).toBeNull();
		expect(offerBlocker(draft({ mine: { items: ids(201) } }))).toBe(
			"At most 200 items per side. Remove 1 from your side."
		);
		expect(offerBlocker(draft({ theirs: { items: ids(203) } }))).toBe(
			"At most 200 items per side. Remove 3 from their side."
		);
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

describe("unlistedItems", () => {
	const listed = [entry("a", "Scattergun"), entry("b", "Bat")];

	test("names an offered item that left the loaded inventory", () => {
		expect(unlistedItems(["a", "gone", "b"], listed)).toEqual(["gone"]);
		expect(unlistedItems(["a"], [])).toEqual(["a"]);
	});

	test("says nothing while the inventory loads, or when all are there", () => {
		expect(unlistedItems(["a"], undefined)).toEqual([]);
		expect(unlistedItems(["a", "b"], listed)).toEqual([]);
	});
});

describe("startOffer", () => {
	test("starts with the items of a post or your own, and nothing else", () => {
		const start = startOffer(["theirs-1"], ["mine-1"]);
		expect(start.theirs.items).toEqual(["theirs-1"]);
		expect(start.mine.items).toEqual(["mine-1"]);
		expect(isOfferEmpty(startOffer())).toBe(true);
	});

	test("a refresh gives back both sides, the amounts and the message", () => {
		const typed = {
			...startOffer(["theirs-1"], ["mine-1", "mine-2"]),
			asGift: true,
			message: "For your hat",
		};
		typed.mine.gems = "40";
		expect(readDraft(JSON.stringify(typed), startOffer(["other"]))).toEqual(
			typed
		);
	});
});
