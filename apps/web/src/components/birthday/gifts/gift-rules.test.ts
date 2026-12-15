import { describe, expect, test } from "bun:test";
import {
	BIRTHDAY_GIFT_MAX_ITEMS,
	BIRTHDAY_GIFT_NOTE_MAX,
} from "@hype/contracts/birthday-gifts";

import { ApiError } from "@/lib/api-client";

import {
	contentsSummary,
	draftProblems,
	type GiftDraft,
	giftErrorText,
	giftInput,
} from "./gift-rules";

const TO = "76561198000000001";

const draft = (change: Partial<GiftDraft> = {}): GiftDraft => ({
	items: [],
	note: "",
	wrap: "party",
	...change,
});

const ids = (n: number) => Array.from({ length: n }, (_, i) => `copy${i}`);

describe("draft checks", () => {
	test("a gift needs 1 to the most items", () => {
		expect(draftProblems(draft()).items).toBeDefined();
		expect(draftProblems(draft({ items: ids(1) }))).toEqual({});
		expect(
			draftProblems(draft({ items: ids(BIRTHDAY_GIFT_MAX_ITEMS) }))
		).toEqual({});
		expect(
			draftProblems(draft({ items: ids(BIRTHDAY_GIFT_MAX_ITEMS + 1) })).items
		).toBeDefined();
	});

	test("the note has a length limit", () => {
		const long = "x".repeat(BIRTHDAY_GIFT_NOTE_MAX + 1);
		expect(
			draftProblems(draft({ items: ids(1), note: long })).note
		).toBeDefined();
		expect(
			draftProblems(
				draft({ items: ids(1), note: "x".repeat(BIRTHDAY_GIFT_NOTE_MAX) })
			)
		).toEqual({});
	});
});

describe("request body", () => {
	test("items, with a trimmed note and the paper", () => {
		expect(
			giftInput(
				TO,
				draft({ items: ["a", "b"], note: "  hb!  ", wrap: "stripes" })
			)
		).toEqual({
			items: ["a", "b"],
			note: "hb!",
			to: TO,
			wrap: "stripes",
		});
	});

	test("no empty note", () => {
		expect(giftInput(TO, draft({ items: ["a"], note: "   " }))).toEqual({
			items: ["a"],
			to: TO,
			wrap: "party",
		});
	});

	test("nothing while the draft has problems", () => {
		expect(giftInput(TO, draft())).toBeNull();
	});
});

describe("wording", () => {
	test("contents in a few words", () => {
		const item = {
			id: "1",
			image: "",
			itemId: "i",
			name: "Hat",
			quality: "Rare",
			type: "Cosmetic",
		};
		expect(contentsSummary({ items: [item] })).toBe("1 item");
		expect(contentsSummary({ items: [item, { ...item, id: "2" }] })).toBe(
			"2 items"
		);
	});

	test("server codes the player can act on get plain words", () => {
		expect(
			giftErrorText(new ApiError(409, "ALREADY_SENT", "Already sent"))
		).toContain("already sent");
		expect(giftErrorText(new ApiError(409, "PARTNER_BANNED", "No"))).toContain(
			"cannot trade"
		);
		expect(
			giftErrorText(new ApiError(500, "SOMETHING_ELSE", "Server said no"))
		).toBe("Server said no");
	});
});
