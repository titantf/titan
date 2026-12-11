import { describe, expect, test } from "bun:test";

import { ApiError } from "@/lib/api-client";

import type { LoadoutLink } from "../loadout-link";
import { loadoutErrorText } from "./loadout-errors";
import {
	loadoutPayload,
	openHref,
	payloadLoadout,
	payloadProblem,
	samePayload,
} from "./loadout-payload";

// The catalog is only read for a class still in its starter kit; every link
// here carries its own kit.
const NO_CATALOG = {} as Parameters<typeof loadoutPayload>[1];

const SOLDIER: LoadoutLink = {
	cls: "soldier",
	effect: "burning-flames",
	held: "melee",
	kit: {
		cosmetic1: { defindex: 30_743 },
		cosmetic2: { defindex: 31_101, paint: 15_185_211 },
		melee: { defindex: 128 },
		primary: { defindex: 18 },
	},
	name: "Pan man",
};

describe("loadout payload", () => {
	test("keeps class, held weapon and items by slot", () => {
		const payload = loadoutPayload(SOLDIER, NO_CATALOG);
		expect(payload.class).toBe("soldier");
		expect(payload.held).toBe("melee");
		expect(payload.schemaVersion).toBe(1);
		expect(payload.items.map((item) => item.slot)).toEqual([
			"primary",
			"melee",
			"cosmetic",
			"cosmetic",
		]);
	});

	test("the unusual effect rides on the first cosmetic only", () => {
		const { items } = loadoutPayload(SOLDIER, NO_CATALOG);
		expect(items.filter((item) => item.unusual !== undefined)).toEqual([
			{ defindex: 30_743, slot: "cosmetic", unusual: 13 },
		]);
	});

	test("comes back to the builder as the same loadout", () => {
		const payload = loadoutPayload(SOLDIER, NO_CATALOG);
		const back = payloadLoadout(payload, "Pan man");
		expect(back).toEqual(SOLDIER);
		expect(samePayload(payload, loadoutPayload(back, NO_CATALOG))).toBe(true);
	});

	test("a saved name longer than the builder takes is cut", () => {
		const payload = loadoutPayload(SOLDIER, NO_CATALOG);
		expect(payloadLoadout(payload, "x".repeat(80)).name).toHaveLength(60);
	});

	test("a valid payload has no problem", () => {
		expect(payloadProblem(loadoutPayload(SOLDIER, NO_CATALOG))).toBeNull();
	});

	test("opens in the builder by its share slug", () => {
		expect(openHref("abc123")).toBe("/loadout?tab=tf2&l=abc123");
	});
});

describe("loadout error text", () => {
	test("every creation code has its own words", () => {
		for (const code of [
			"CREATION_QUOTA_EXCEEDED",
			"NAME_NOT_ALLOWED",
			"OWN_CREATION",
			"SAVED_LIST_FULL",
			"TF2_CATALOG_UNAVAILABLE",
		]) {
			const text = loadoutErrorText(new ApiError(400, code, "server"));
			expect(text).not.toBe("server");
			expect(text).not.toContain("—");
		}
	});

	test("a refused item quotes the server's first issue", () => {
		const error = new ApiError(400, "LOADOUT_ITEMS_INVALID", "server", {
			issues: [{ message: "Soldier can't wear the Pyrovision Goggles" }],
		});
		expect(loadoutErrorText(error)).toBe(
			"Soldier can't wear the Pyrovision Goggles. Change it, then save again."
		);
	});

	test("signed out asks for Steam sign-in", () => {
		expect(loadoutErrorText(new ApiError(401, "UNAUTHORIZED", "x"))).toBe(
			"Sign in with Steam first."
		);
	});
});
