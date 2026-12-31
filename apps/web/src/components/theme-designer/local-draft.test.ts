/// <reference types="bun" />
import { afterAll, beforeEach, describe, expect, test } from "bun:test";

import {
	type LocalDraft,
	readLocalDraft,
	writeLocalDraft,
} from "./local-draft";
import { READY_DESIGNS } from "./ready-designs";

const before = Object.getOwnPropertyDescriptor(globalThis, "window");

beforeEach(() => {
	const kept = new Map<string, string>();
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: {
			localStorage: {
				getItem: (key: string) => kept.get(key) ?? null,
				removeItem: (key: string) => kept.delete(key),
				setItem: (key: string, value: string) => kept.set(key, value),
			},
		},
	});
});

afterAll(() => {
	if (before) {
		Object.defineProperty(globalThis, "window", before);
	} else {
		Reflect.deleteProperty(globalThis, "window");
	}
});

const [ready] = READY_DESIGNS;
if (!ready) {
	throw new Error("There is no ready design to test with");
}
const named = (name: string): LocalDraft => ({
	id: null,
	look: ready.look,
	name,
});

describe("the design kept on the device", () => {
	test("a player's own is not opened for the next player", () => {
		writeLocalDraft("a", named("Mine"));
		expect(readLocalDraft("b")).toBeNull();
		expect(readLocalDraft(null)).toBeNull();
		expect(readLocalDraft("a")).toEqual(named("Mine"));
	});

	test("one made signed out goes to the account that signs in, once", () => {
		writeLocalDraft(null, named("Before"));
		expect(readLocalDraft(null)).toEqual(named("Before"));
		expect(readLocalDraft("a")).toEqual(named("Before"));
		expect(readLocalDraft("b")).toBeNull();
		expect(readLocalDraft("a")).toEqual(named("Before"));
	});

	test("the player's own comes before one made signed out", () => {
		writeLocalDraft("a", named("Mine"));
		writeLocalDraft(null, named("Before"));
		expect(readLocalDraft("a")).toEqual(named("Mine"));
		expect(readLocalDraft(null)).toEqual(named("Before"));
	});
});
