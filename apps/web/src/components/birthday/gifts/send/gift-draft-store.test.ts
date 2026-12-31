/// <reference types="bun" />

import { afterAll, beforeEach, describe, expect, test } from "bun:test";
import { DEFAULT_BIRTHDAY_WRAP } from "@hype/contracts/birthday-gifts";

import { loadDraft, type SavedDraft, saveDraft } from "./gift-draft-store";

const before = Object.getOwnPropertyDescriptor(globalThis, "window");
const kept = new Map<string, string>();

beforeEach(() => {
	kept.clear();
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: {
			sessionStorage: {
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

const FRIEND = "friend";
const draft = (note: string): SavedDraft => ({
	draft: { items: ["1"], note, wrap: DEFAULT_BIRTHDAY_WRAP },
	picked: [],
});

describe("the draft of a birthday gift", () => {
	test("is there again for its sender and friend", () => {
		saveDraft("a", FRIEND, draft("Happy birthday"));
		expect(loadDraft("a", FRIEND)).toEqual(draft("Happy birthday"));
		expect(loadDraft("a", "another")).toBeNull();
		saveDraft("a", FRIEND, null);
		expect(loadDraft("a", FRIEND)).toBeNull();
	});

	test("belongs to one account in a shared browser", () => {
		saveDraft("a", FRIEND, draft("From a"));
		expect(loadDraft("b", FRIEND)).toBeNull();
		saveDraft("b", FRIEND, draft("From b"));
		expect(loadDraft("a", FRIEND)?.draft.note).toBe("From a");
	});

	test("a kept value that cannot be read is no draft", () => {
		saveDraft("a", FRIEND, draft("Hi"));
		for (const key of kept.keys()) {
			kept.set(key, "{");
		}
		expect(loadDraft("a", FRIEND)).toBeNull();
	});
});
