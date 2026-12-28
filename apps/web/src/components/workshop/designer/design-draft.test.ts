/// <reference types="bun" />

import { describe, expect, test } from "bun:test";

import {
	designDraftKey,
	GUEST_DESIGN_KEY,
	handOverDesign,
	keptDesign,
} from "./design-draft";
import { INITIAL_DESIGN } from "./designer-state";

function storage(start: Record<string, string>) {
	const held = new Map(Object.entries(start));
	return {
		held,
		open: () => ({
			getItem: (key: string) => held.get(key) ?? null,
			removeItem: (key: string) => {
				held.delete(key);
			},
			setItem: (key: string, value: string) => {
				held.set(key, value);
			},
		}),
	};
}

describe("a design made before signing in", () => {
	const mine = designDraftKey("a") as string;

	test("goes to the account that signs in, and to no other after it", () => {
		const { held, open } = storage({ [GUEST_DESIGN_KEY]: "made" });
		handOverDesign(open, mine);
		expect(Object.fromEntries(held)).toEqual({ [mine]: "made" });
		handOverDesign(open, designDraftKey("b"));
		expect(Object.fromEntries(held)).toEqual({ [mine]: "made" });
	});

	test("without one, the account keeps its own", () => {
		const { held, open } = storage({ [mine]: "older" });
		handOverDesign(open, mine);
		expect(held.get(mine)).toBe("older");
	});

	test("blocked storage does not break the page", () => {
		expect(() =>
			handOverDesign(() => {
				throw new Error("blocked");
			}, mine)
		).not.toThrow();
	});
});

describe("keptDesign", () => {
	const kept = {
		...INITIAL_DESIGN,
		kindId: "title" as const,
		tagText: "MEDIC",
	};

	test("shows the design again, on the kind it was made for", () => {
		expect(keptDesign(kept, null)).toEqual(kept);
	});

	test("the kind in the address wins", () => {
		expect(keptDesign(kept, "name-tag")).toEqual({
			...kept,
			kindId: "name-tag",
		});
		expect(keptDesign(kept, "no-such-kind").kindId).toBe("title");
	});
});
