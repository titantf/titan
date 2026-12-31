/// <reference types="bun" />
// A form on which two people work: typed values stay, the others follow.
import { expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";

import { followSaved, seenFields, storedMeanwhile } from "./edit-conflict";

const OPENED = {
	count: "6",
	enabled: true,
	left: ["Rare"],
	rarities: { Epic: { stock: "2" }, Rare: { stock: "4", weight: "10" } },
};

test("a save names what the changed fields said before", () => {
	const opened: { name: string; price: number } = { name: "Set", price: 5 };
	expect(seenFields({ price: 7 }, opened)).toEqual({ price: 5 });
	expect(seenFields({}, opened)).toEqual({});
});

test("only the refusal for changed settings says what is stored now", () => {
	const stored = { count: 9 };
	const refused = (code: string, details?: unknown) =>
		storedMeanwhile<{ count: number }>(
			new ApiError(409, code, "Changed", details)
		);
	expect(refused("CHANGED_MEANWHILE", { stored })).toEqual(stored);
	expect(refused("CHANGED_MEANWHILE")).toEqual({});
	expect(refused("PRICE_CHANGED", { stored })).toBeNull();
	expect(storedMeanwhile(new Error("offline"))).toBeNull();
});

test("a save by somebody else keeps what was typed (#5850)", () => {
	const typed = {
		...OPENED,
		count: "8",
		rarities: { ...OPENED.rarities, Rare: { stock: "5", weight: "10" } },
	};
	const saved = {
		count: "9",
		enabled: false,
		left: ["Epic", "Rare"],
		rarities: { Epic: { stock: "3" }, Rare: { stock: "4", weight: "20" } },
	};
	expect(followSaved(typed, OPENED, saved)).toEqual({
		count: "8",
		enabled: false,
		left: ["Epic", "Rare"],
		rarities: { Epic: { stock: "3" }, Rare: { stock: "5", weight: "20" } },
	});
	// Nothing typed: the form says what is saved.
	expect(followSaved(OPENED, OPENED, saved)).toEqual(saved);
});
