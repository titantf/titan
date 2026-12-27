/// <reference types="bun" />

// The Mission Maker's drafts in two tabs of one browser: neither writes over
// what the other stored.

import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { MISSION_POP_MAX_LENGTH } from "@hype/contracts/tf2-creations/mission";

import { newMission } from "@/lib/mvm/mission";

import { saveProblem } from "./mission-account";
import { type Draft, mergeDrafts, openDraftStore } from "./mission-drafts";

const draft = (id: string, updatedAt = 1): Draft => ({
	id,
	mission: { ...newMission(), name: `${id} at ${updatedAt}` },
	updatedAt,
});
const names = (drafts: readonly Draft[]) =>
	drafts.map((d) => d.mission.name).sort();

let stored: Map<string, string>;
let full = false;
const windowBefore = Object.getOwnPropertyDescriptor(globalThis, "window");

beforeEach(() => {
	stored = new Map();
	full = false;
	Object.defineProperty(globalThis, "window", {
		configurable: true,
		value: {
			localStorage: {
				getItem: (key: string) => stored.get(key) ?? null,
				setItem: (key: string, value: string) => {
					if (full) {
						throw new Error("full");
					}
					stored.set(key, value);
				},
			},
		},
	});
});

afterEach(() => {
	if (windowBefore) {
		Object.defineProperty(globalThis, "window", windowBefore);
	} else {
		Reflect.deleteProperty(globalThis, "window");
	}
});

describe("drafts in two tabs", () => {
	test("a save keeps what the other tab added and changed", () => {
		openDraftStore().save([draft("a"), draft("b")]);
		const one = openDraftStore();
		const two = openDraftStore();
		two.save([draft("new", 5), draft("a"), draft("b", 5)]);

		const { drafts, kept } = one.save([draft("a", 6), draft("b")]);

		expect(kept).toBe(true);
		expect(names(drafts)).toEqual(["a at 6", "b at 5", "new at 5"]);
		expect(names(openDraftStore().stored)).toEqual(names(drafts));
	});

	test("a draft deleted in one tab stays deleted", () => {
		openDraftStore().save([draft("a"), draft("b")]);
		const one = openDraftStore();
		const two = openDraftStore();
		two.save([draft("a")]);

		// By the other tab, and by this one.
		expect(names(one.save([draft("a", 2), draft("b")]).drafts)).toEqual([
			"a at 2",
		]);
		expect(names(two.save([draft("c", 3)]).drafts)).toEqual([
			"a at 2",
			"c at 3",
		]);
	});

	test("reading what another tab stored writes nothing", () => {
		openDraftStore().save([draft("a")]);
		const one = openDraftStore();
		openDraftStore().save([draft("a", 4)]);
		const before = [...stored.values()];
		expect(names(one.read([draft("a")]))).toEqual(["a at 4"]);
		expect([...stored.values()]).toEqual(before);
	});

	test("cleared or full storage loses nothing on the screen", () => {
		openDraftStore().save([draft("a"), draft("b")]);
		const tab = openDraftStore();
		stored.clear();
		expect(names(tab.save([draft("a"), draft("b")]).drafts)).toHaveLength(2);
		full = true;
		const refused = tab.save([draft("a", 9), draft("b")]);
		expect(refused.kept).toBe(false);
		expect(names(refused.drafts)).toEqual(["a at 9", "b at 1"]);
	});

	test("of two changes the later one stays, and a link counts as a change", () => {
		const linked: Draft = {
			...draft("a"),
			remote: {
				owner: { id: "1" } as NonNullable<Draft["remote"]>["owner"],
				savedAt: 3,
				slug: "abc",
				visibility: "private",
			},
		};
		expect(
			names(mergeDrafts([draft("a")], [draft("a", 3)], [draft("a", 2)]))
		).toEqual(["a at 3"]);
		expect(mergeDrafts([draft("a")], [draft("a")], [linked])).toEqual([linked]);
		// Deleted there while it was changed here: the work stays.
		expect(names(mergeDrafts([draft("a")], [draft("a", 2)], []))).toEqual([
			"a at 2",
		]);
	});
});

test("a file longer than the account takes is refused before it is sent", () => {
	const payload = (length: number) => ({
		map: "mvm_decoy",
		needsRafmod: false,
		pop: "x".repeat(length),
		schemaVersion: 1 as const,
		waves: 1,
	});
	expect(saveProblem("Mine", payload(MISSION_POP_MAX_LENGTH))).toBeNull();
	expect(saveProblem("Mine", payload(MISSION_POP_MAX_LENGTH + 1))).toContain(
		"too big"
	);
});
